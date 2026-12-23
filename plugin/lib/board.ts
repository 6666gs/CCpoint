import { currentStep, parseChain } from './chain.ts'
import { displayName, excerpt, groupOf, TURN_WORDS } from './record.ts'
import type { ChainDocument } from './document.ts'
import type { AutoRecord } from './record.ts'

// The board is every session at a glance, for the control window outside the
// app: what the app says of each session, put together with what the person
// wrote and what the plugin noted. The window shows it and judges nothing.

const APP_STATES = ['needs_input', 'failed', 'working', 'unread', 'idle'] as const
const KEY = /^local_[0-9a-f-]+$/u
const RECENT_MS = 3 * 24 * 60 * 60_000
const ANSWER_LENGTH = 600

export type AppSession = {
  readonly key: string
  readonly title: string
  readonly folder: string
  // Missing while the app's own window cannot say.
  readonly state?: (typeof APP_STATES)[number]
  readonly isRunning: boolean
  readonly lastActivityAt: number
  readonly isChild: boolean
}

export type BoardGroup = 'waiting' | 'followUp' | 'busy' | 'recent'

export type BoardRow = {
  readonly key: string
  readonly name: string
  readonly folder: string
  readonly group: BoardGroup
  readonly state: string
  readonly at: number
  readonly hasChain: boolean
  readonly why: string
  readonly chain: string
  readonly step: string
  readonly stepNumber: number
  readonly stepCount: number
  readonly answer: string
}

export type Board = { readonly version: 1; readonly updatedAt: number; readonly rows: readonly BoardRow[] }
export type Followed = Readonly<Record<string, number>>
export type WindowFile = { readonly seenAt: number; readonly followed: Followed }

type Fields = Readonly<Record<string, unknown>>
type Standing = Pick<BoardRow, 'group' | 'state' | 'at'>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// A session moved to the top level is no longer anyone's child, though it still
// says who started it. Without the app's window, that is all there is to go by.
function isChildOf(fields: Fields, isStateKnown: boolean): boolean {
  if (fields['sideChat'] !== undefined && fields['sideChat'] !== false) {
    return true
  }
  if (typeof fields['parentSessionId'] === 'string') {
    return fields['detached'] !== true
  }

  return typeof fields['nestedUnder'] === 'string' || (!isStateKnown && typeof fields['startedBy'] === 'string')
}

function readSession(value: unknown): readonly AppSession[] {
  if (!isFields(value) || value['isArchived'] === true) {
    return []
  }
  const key = textOf(value['sessionId'])
  const lastActivityAt = Date.parse(textOf(value['lastActivityAt']))
  if (!KEY.test(key) || Number.isNaN(lastActivityAt)) {
    return []
  }
  const state = APP_STATES.find(known => known === value['state'])

  return [{
    key,
    title: textOf(value['title']),
    folder: textOf(value['cwd']).split('/').filter(Boolean).pop() ?? '',
    state,
    isRunning: value['isRunning'] === true,
    lastActivityAt,
    isChild: isChildOf(value, state !== undefined),
  }]
}

// Takes the app's list, or its answer about one session. Undefined where it is
// neither, so that a refusal is never taken for "no sessions".
export function parseSessions(text: string): readonly AppSession[] | undefined {
  const value = parseJson(text)
  if (Array.isArray(value)) {
    return value.flatMap(readSession)
  }

  return isFields(value) ? readSession(value) : undefined
}

export function parseWindow(text: string): WindowFile | undefined {
  const value = parseJson(text)
  if (!isFields(value) || typeof value['seenAt'] !== 'number') {
    return undefined
  }
  const marks = isFields(value['followed']) ? Object.entries(value['followed']) : []
  const followed = marks.filter((mark): mark is [string, number] => typeof mark[1] === 'number')

  return { seenAt: value['seenAt'], followed: Object.fromEntries(followed) }
}

function recordStanding(record: AutoRecord, now: number): Standing | undefined {
  const group = groupOf(record, now)
  if (group === 'waiting') {
    return { group, state: '在等你批准或回答', at: record.statusAt }
  }

  return group === 'busy' ? { group, state: '正在回答', at: record.statusAt } : undefined
}

// What is going on right now, by the app's word; by the plugin's own where the
// app's window cannot say. Undefined for a session at rest.
function liveStanding(session: AppSession, record: AutoRecord | undefined, now: number): Standing | undefined {
  const at = session.lastActivityAt
  switch (session.state) {
    case 'needs_input':
      return { group: 'waiting', state: '在等你批准或回答', at }
    case 'failed':
      return { group: 'waiting', state: '运行失败', at }
    case 'working':
      return { group: 'busy', state: session.isRunning ? '正在回答' : '已答完，后台任务还在跑', at }
    case undefined:
      break
    default:
      return undefined
  }
  if (record !== undefined) {
    return recordStanding(record, now)
  }

  return session.isRunning ? { group: 'busy', state: '正在回答', at } : undefined
}

function restStanding(session: AppSession, record: AutoRecord | undefined, followedAt: number): Standing {
  const turn = record?.lastTurn
  if (turn !== undefined) {
    return turn.endedAt > followedAt
      ? { group: 'followUp', state: TURN_WORDS[turn.reason], at: turn.endedAt }
      : { group: 'recent', state: '已跟进', at: Math.max(turn.endedAt, followedAt) }
  }
  const at = session.lastActivityAt
  if (session.state === 'unread' && at > followedAt) {
    return { group: 'followUp', state: '有新结果，还没看', at }
  }

  return followedAt > at ? { group: 'recent', state: '已跟进', at: followedAt } : { group: 'recent', state: '空闲', at }
}

type BoardInput = {
  readonly sessions: readonly AppSession[]
  readonly records: readonly AutoRecord[]
  readonly docs: ReadonlyMap<string, ChainDocument>
  readonly followed: Followed
  readonly now: number
}

function rowOf(session: AppSession, input: BoardInput): BoardRow {
  const record = input.records.find(own => own.key === session.key && !own.isRemoved)
  const { why, chain } = (record && input.docs.get(session.key)) ?? { why: '', chain: '' }
  const followedAt = Math.max(record?.followedUpAt ?? 0, input.followed[session.key] ?? 0)
  const step = currentStep(chain)
  const fallback = record === undefined ? session.folder : displayName({ ...record, title: undefined }, why)

  return {
    key: session.key,
    name: session.title.trim() === '' ? fallback : session.title,
    folder: record?.folder ?? session.folder,
    ...(liveStanding(session, record, input.now) ?? restStanding(session, record, followedAt)),
    hasChain: record !== undefined,
    why,
    chain,
    step: step?.text ?? '',
    stepNumber: step === undefined ? 0 : step.index + 1,
    stepCount: parseChain(chain).length,
    answer: excerpt(record?.lastTurn?.answer ?? '', ANSWER_LENGTH),
  }
}

// A child session answers to the one that started it, and shows only where
// nobody but the person can move it on.
function isListed(session: AppSession, row: BoardRow, input: BoardInput): boolean {
  if (session.isChild) {
    return row.group === 'waiting'
  }
  if (input.records.some(record => record.key === session.key && record.isDraft === true)) {
    return false
  }

  return row.group !== 'recent' || input.now - row.at <= RECENT_MS
}

export function buildBoard(input: BoardInput): Board {
  const sessions = input.sessions.filter(
    (session, index, all) => all.findIndex(other => other.key === session.key) === index,
  )
  const rows = sessions
    .map(session => ({ session, row: rowOf(session, input) }))
    .filter(({ session, row }) => isListed(session, row, input))
    .map(({ row }) => row)

  return { version: 1, updatedAt: input.now, rows }
}
