import type { Words } from './words.ts'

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
  readonly isRemoved: boolean
  // Written before the session's first message. The app throws such a session
  // away once the person leaves it, and the chain would go with it.
  readonly isDraft?: boolean
  // The steps whose indented lines are put away in the panel; see isFolded.
  readonly folded?: readonly string[]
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
    isRemoved: false,
  }
}

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isOptional = (value: unknown, type: 'string' | 'number' | 'boolean'): boolean =>
  value === undefined || typeof value === type
const isTexts = (value: unknown): boolean =>
  Array.isArray(value) && value.every(item => typeof item === 'string')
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
    ['isPaneOpen', 'isRemoved'].every(name => typeof value[name] === 'boolean') &&
    isOneOf(value['status'], STATUSES) &&
    isOptional(value['title'], 'string') &&
    isOptional(value['followedUpAt'], 'number') &&
    isOptional(value['isDraft'], 'boolean') &&
    (value['folded'] === undefined || isTexts(value['folded'])) &&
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
    // Writing in the chain while it still ran says nothing about its dying.
    return followedUpAt - record.heartbeatAt > STALE_MS ? 'other' : 'followUp'
  }
  if (record.status !== 'idle') {
    return record.status
  }

  return record.lastTurn !== undefined && record.lastTurn.endedAt > followedUpAt ? 'followUp' : 'other'
}

// Whether the person followed up on a turn since it was cut off, for a record
// left busy or waiting by a run that is known to be over.
export function wasSeenTo(record: AutoRecord, now: number): boolean {
  return groupOf({ ...record, heartbeatAt: Math.min(record.heartbeatAt, now - STALE_MS - 1) }, now) === 'other'
}

// What a session at rest comes back as when its record was left mid-turn. The
// turn was cut off, unless `answer` holds what the conversation ended on; either
// way it waits for the person, if they have not seen to it already.
export function afterRestart(record: AutoRecord, now: number, answer?: string): AutoRecord {
  if (record.status === 'idle') {
    return record
  }
  const endedAt = wasSeenTo(record, now) ? record.heartbeatAt : Math.max(record.heartbeatAt, (record.followedUpAt ?? 0) + 1)

  const lastTurn: LastTurn =
    answer === undefined ? { answer: '', reason: 'aborted', endedAt } : { answer, reason: 'answer', endedAt }

  return { ...record, status: 'idle', statusAt: now, lastTurn }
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

export function turnText(reason: LastTurn['reason'], { state }: Words): string {
  if (reason === 'answer') {
    return state.ended
  }

  return reason === 'aborted' ? state.interrupted : state.error
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

export function agoText(elapsed: number, words: Words): string {
  if (elapsed < MINUTE_MS) {
    return words.justNow
  }
  if (elapsed < HOUR_MS) {
    return words.minutesAgo(Math.floor(elapsed / MINUTE_MS))
  }

  return elapsed < 2 * DAY_MS
    ? words.hoursAgo(Math.floor(elapsed / HOUR_MS))
    : words.daysAgo(Math.floor(elapsed / DAY_MS))
}

// A background command can outlive the turn that started it, so a turn that
// ended is said to have ended, never that the work is finished.
export function describeState(record: AutoRecord, now: number, words: Words): string {
  if (isStale(record, now)) {
    return words.state.unknown
  }
  if (record.status !== 'idle') {
    return record.status === 'waiting' ? words.claudeWaits : words.running
  }
  if (record.isDraft === true) {
    return words.nothingSent
  }
  if (record.lastTurn === undefined) {
    return words.noResult
  }

  return `${turnText(record.lastTurn.reason, words)} · ${agoText(now - record.lastTurn.endedAt, words)}`
}

export type PanelStatus = { readonly label: string; readonly detail: string; readonly needsFollowUp: boolean }

function clockTime(at: number): string {
  const date = new Date(at)

  return [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':')
}

// The session's own panel, which is not drawn again every minute: it gives the
// time of day, where the overview says how long ago.
export function panelStatus(record: AutoRecord, now: number, words: Words): PanelStatus {
  const group = groupOf(record, now)
  if (group === 'waiting') {
    return { label: words.groups.waiting, detail: describeState(record, now, words), needsFollowUp: false }
  }
  if (group === 'busy') {
    return { label: words.groups.busy, detail: '', needsFollowUp: false }
  }
  const needsFollowUp = group === 'followUp'
  const label = needsFollowUp ? words.groups.followUp : words.state.followedUp
  if (isStale(record, now)) {
    return { label, detail: words.state.unknown, needsFollowUp }
  }
  if (record.lastTurn === undefined) {
    return { label: words.noResult, detail: '', needsFollowUp: false }
  }
  const detail = `${turnText(record.lastTurn.reason, words)} ${clockTime(record.lastTurn.endedAt)}`

  return { label, detail, needsFollowUp }
}
