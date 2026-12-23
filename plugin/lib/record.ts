// What the plugin itself notes about a session, apart from the person's file.

const REASONS = ['answer', 'aborted', 'refusal', 'error'] as const
const STATUSES = ['busy', 'waiting', 'idle'] as const

export type LastTurn = {
  readonly answer: string
  readonly reason: (typeof REASONS)[number]
  readonly endedAt: number
}

export type AutoRecord = {
  readonly key: string
  readonly folder: string
  readonly title?: string
  readonly status: (typeof STATUSES)[number]
  readonly statusAt: number
  readonly heartbeatAt: number
  readonly lastTurn?: LastTurn
  readonly followedUpAt?: number
  readonly isPaneOpen: boolean
  readonly isBandDismissed: boolean
  readonly isRemoved: boolean
}

export type Group = 'waiting' | 'followUp' | 'busy' | 'other'

export const GROUPS: readonly Group[] = ['waiting', 'followUp', 'busy', 'other']
export const HEARTBEAT_MS = 60_000
// Three missed heartbeats: the session's Claude Code is gone, not slow.
export const STALE_MS = 180_000
const EXCERPT_LENGTH = 300

export function newRecord(key: string, folder: string, now: number): AutoRecord {
  return {
    key,
    folder,
    status: 'idle',
    statusAt: now,
    heartbeatAt: now,
    isPaneOpen: true,
    isBandDismissed: false,
    isRemoved: false,
  }
}

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isOptional = (value: unknown, type: 'string' | 'number'): boolean =>
  value === undefined || typeof value === type
const isOneOf = (value: unknown, allowed: readonly string[]): boolean =>
  typeof value === 'string' && allowed.includes(value)

function isLastTurn(value: unknown): boolean {
  return (
    isFields(value) &&
    typeof value['answer'] === 'string' &&
    isOneOf(value['reason'], REASONS) &&
    typeof value['endedAt'] === 'number'
  )
}

function isRecord(value: unknown): value is AutoRecord {
  return (
    isFields(value) &&
    ['key', 'folder'].every(name => typeof value[name] === 'string') &&
    ['statusAt', 'heartbeatAt'].every(name => typeof value[name] === 'number') &&
    ['isPaneOpen', 'isBandDismissed', 'isRemoved'].every(name => typeof value[name] === 'boolean') &&
    isOneOf(value['status'], STATUSES) &&
    isOptional(value['title'], 'string') &&
    isOptional(value['followedUpAt'], 'number') &&
    (value['lastTurn'] === undefined || isLastTurn(value['lastTurn']))
  )
}

export function parseRecord(raw: string): AutoRecord | undefined {
  try {
    const value: unknown = JSON.parse(raw)

    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function isStale(record: AutoRecord, now: number): boolean {
  return record.status !== 'idle' && now - record.heartbeatAt > STALE_MS
}

export function groupOf(record: AutoRecord, now: number): Group {
  const followedUpAt = record.followedUpAt ?? 0
  if (isStale(record, now)) {
    return followedUpAt > record.statusAt ? 'other' : 'followUp'
  }
  if (record.status !== 'idle') {
    return record.status
  }

  return record.lastTurn !== undefined && record.lastTurn.endedAt > followedUpAt ? 'followUp' : 'other'
}

// An idle session moves when its turn ends or the person follows up. Coming
// back to it restarts its Claude Code and its statusAt, which is no news.
function lastMoveOf(record: AutoRecord): number {
  if (record.status !== 'idle') {
    return record.statusAt
  }

  return Math.max(record.lastTurn?.endedAt ?? 0, record.followedUpAt ?? 0)
}

export function sortForOverview(records: readonly AutoRecord[], now: number): readonly AutoRecord[] {
  const rank = (record: AutoRecord): number => GROUPS.indexOf(groupOf(record, now))

  return records
    .filter(record => !record.isRemoved)
    .sort((a, b) => rank(a) - rank(b) || lastMoveOf(b) - lastMoveOf(a))
}

export function excerpt(answer: string, max: number = EXCERPT_LENGTH): string {
  const characters = [...answer.trim()]

  return characters.length <= max ? characters.join('') : `${characters.slice(0, max).join('')}…`
}

export function firstLine(text: string): string {
  return text.split('\n').map(line => line.trim()).find(line => line !== '') ?? ''
}

export function displayName(record: AutoRecord, why: string): string {
  if (record.title !== undefined && record.title.trim() !== '') {
    return record.title
  }
  const reason = firstLine(why)

  return reason === '' ? record.folder : `${record.folder} · ${reason}`
}
