import { currentStep, parseChain } from './chain.ts'
import { displayName, excerpt, groupOf, turnText, wasSeenTo } from './record.ts'
import { inWordsOf } from './words.ts'
import type { ChainDocument } from './document.ts'
import type { AutoRecord } from './record.ts'
import type { Words } from './words.ts'

// The board is every session at a glance, for the control window outside the
// app: what the app says of each session, put together with what the person
// wrote and what the plugin noted. The window shows it and judges nothing.

const APP_STATES = ['needs_input', 'failed', 'working', 'unread', 'idle'] as const
const KEY = /^local_[0-9a-f-]+$/u
const RECENT_MS = 3 * 24 * 60 * 60_000
const ANSWER_LENGTH = 600
const VERSION = 1
// The app asks its own window for the states and may not wait for the answer:
// what it said this long ago still holds.
const KNOWN_MS = 20_000
// A turn's start reaches the plugin and the app's list at different moments.
const SETTLING_MS = 15_000
const LAG_MS = 1_000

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
  // When the app last said what state the session is in.
  readonly knownAt: number
}

export type Board = { readonly version: typeof VERSION; readonly updatedAt: number; readonly rows: readonly BoardRow[] }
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

// The app's window knows what a session stands under. The app's two answers name
// the starter in different ways, so that serves only where the window is silent.
function isChildOf(fields: Fields, isStateKnown: boolean): boolean {
  if (fields['sideChat'] !== undefined && fields['sideChat'] !== false) {
    return true
  }
  if (isStateKnown || typeof fields['nestedUnder'] === 'string') {
    return typeof fields['nestedUnder'] === 'string'
  }

  return typeof fields['startedBy'] === 'string' ||
    (typeof fields['parentSessionId'] === 'string' && fields['detached'] !== true)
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

// The app can add a note in words below its list, which it prints with its last
// bracket on a line of its own.
function withoutNote(text: string): string {
  const end = text.startsWith('[') ? text.indexOf('\n]') : -1

  return end === -1 ? text : text.slice(0, end + 2)
}

// Takes the app's list, or its answer about one session. Undefined where it is
// neither, so that a refusal is never taken for "no sessions".
export function parseSessions(text: string): readonly AppSession[] | undefined {
  const value = parseJson(withoutNote(text))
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

// When a session last took its turn to update the board.
export function parseTurn(text: string): number | undefined {
  const value = parseJson(text)

  return isFields(value) && typeof value['at'] === 'number' ? value['at'] : undefined
}

// How long after its timer a session looks at the board: always the same for
// one session, and mostly different between two.
export function lagOf(key: string): number {
  return [...key].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) % LAG_MS, 0)
}

// The board as this plugin wrote it a moment ago, maybe from another session.
export function parseBoard(text: string): Board | undefined {
  const value = parseJson(text)
  if (!isFields(value) || value['version'] !== VERSION || typeof value['updatedAt'] !== 'number') {
    return undefined
  }
  const rows = value['rows']
  if (!Array.isArray(rows)) {
    return undefined
  }

  return {
    version: VERSION,
    updatedAt: value['updatedAt'],
    rows: rows.filter((row): row is BoardRow => isFields(row) && typeof row['key'] === 'string'),
  }
}

// Half of an emoji, left where a title was cut short, is no text to the window's
// reader, which would refuse the whole board for it.
export function serializeBoard(board: Board): string {
  return JSON.stringify(board, (_, value: unknown) =>
    typeof value === 'string' ? value.replace(/\p{Surrogate}/gu, '\uFFFD') : value,
  )
}

type Known = {
  readonly session: AppSession
  readonly record: AutoRecord | undefined
  readonly previous: BoardRow | undefined
  readonly followedAt: number
  // Set by hand in the window, so it holds without the leeway a record needs.
  readonly markedAt: number
  readonly now: number
  readonly words: Words
}

function recordStanding(record: AutoRecord, { now, words: { state } }: Known): Standing | undefined {
  const group = groupOf(record, now)
  if (group === 'waiting') {
    return { group, state: state.needsAnswer, at: record.statusAt }
  }

  return group === 'busy' ? { group, state: state.answering, at: record.statusAt } : undefined
}

// What the last board said, where the app cannot say now: all of it for a short
// while, then only what cannot have changed without the session stirring.
function carriedStanding({ session, record, previous, followedAt, now, words }: Known): Standing | undefined {
  if (previous === undefined) {
    return undefined
  }
  const { group, at } = previous
  const state = inWordsOf(words, previous.state)
  if (group === 'followUp' && followedAt >= at) {
    return undefined
  }
  const isJustNow = now - previous.knownAt <= KNOWN_MS
  if (record !== undefined) {
    return isJustNow && group === 'busy' ? { group, state, at } : undefined
  }
  const isUntouched = at === session.lastActivityAt && (group === 'waiting' || group === 'followUp')

  return isJustNow || isUntouched ? { group, state, at } : undefined
}

function unsaidStanding(known: Known): Standing | undefined {
  const { session, record, words } = known
  const standing = (record && recordStanding(record, known)) ?? carriedStanding(known)
  if (standing !== undefined || record !== undefined || !session.isRunning) {
    return standing
  }

  return { group: 'busy', state: words.state.unclear, at: session.lastActivityAt }
}

// What is going on right now, by the app's word; by the plugin's own where the
// app's window cannot say. Undefined for a session at rest.
function liveStanding(known: Known): Standing | undefined {
  const { session, record, now, words: { state } } = known
  const at = session.lastActivityAt
  switch (session.state) {
    case 'needs_input':
      return { group: 'waiting', state: state.needsAnswer, at }
    case 'failed':
      return { group: 'waiting', state: state.failed, at }
    case 'working':
      return { group: 'busy', state: session.isRunning ? state.answering : state.background, at }
    case undefined:
      return unsaidStanding(known)
    default:
      return record !== undefined && now - record.statusAt < SETTLING_MS ? recordStanding(record, known) : undefined
  }
}

// A record still busy or waiting for a session at rest: its turn was cut off,
// and nobody has noted it, as no plugin runs there now.
function cutOffStanding(record: AutoRecord, { session, followedAt, markedAt, now, words: { state } }: Known): Standing {
  const at = record.heartbeatAt
  if (markedAt >= at || wasSeenTo({ ...record, followedUpAt: followedAt }, now)) {
    return { group: 'recent', state: state.followedUp, at: Math.max(at, followedAt) }
  }

  return { group: 'followUp', state: session.state === undefined ? state.unknown : state.interrupted, at }
}

function restStanding(known: Known): Standing {
  const { session, record, followedAt, words } = known
  if (record !== undefined && record.status !== 'idle') {
    return cutOffStanding(record, known)
  }
  const turn = record?.lastTurn
  if (turn !== undefined) {
    return turn.endedAt > followedAt
      ? { group: 'followUp', state: turnText(turn.reason, words), at: turn.endedAt }
      : { group: 'recent', state: words.state.followedUp, at: Math.max(turn.endedAt, followedAt) }
  }
  const at = session.lastActivityAt
  if (session.state === 'unread' && at > followedAt) {
    return { group: 'followUp', state: words.state.unseen, at }
  }
  if (followedAt > at) {
    return { group: 'recent', state: words.state.followedUp, at: followedAt }
  }

  return { group: 'recent', state: session.state === undefined ? words.state.unknown : words.state.idle, at }
}

type BoardInput = {
  readonly sessions: readonly AppSession[]
  readonly records: readonly AutoRecord[]
  readonly docs: ReadonlyMap<string, ChainDocument>
  readonly followed: Followed
  // The rows of the board this one takes the place of.
  readonly previous: readonly BoardRow[]
  readonly now: number
  readonly words: Words
}

function rowOf(session: AppSession, input: BoardInput): BoardRow {
  const record = input.records.find(own => own.key === session.key && !own.isRemoved)
  const { why, chain } = (record && input.docs.get(session.key)) ?? { why: '', chain: '' }
  const previous = input.previous.find(own => own.key === session.key)
  const markedAt = input.followed[session.key] ?? 0
  const followedAt = Math.max(record?.followedUpAt ?? 0, markedAt)
  const known: Known = { session, record, previous, followedAt, markedAt, now: input.now, words: input.words }
  const step = currentStep(chain)
  const fallback = record === undefined ? session.folder : displayName({ ...record, title: undefined }, why)

  return {
    key: session.key,
    name: session.title.trim() === '' ? fallback : session.title,
    folder: record?.folder ?? session.folder,
    ...(liveStanding(known) ?? restStanding(known)),
    hasChain: record !== undefined,
    why,
    chain,
    step: step?.text ?? '',
    stepNumber: step === undefined ? 0 : step.index + 1,
    stepCount: parseChain(chain).length,
    answer: excerpt(record?.lastTurn?.answer ?? '', ANSWER_LENGTH),
    knownAt: session.state === undefined ? (previous?.knownAt ?? 0) : input.now,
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

  return { version: VERSION, updatedAt: input.now, rows }
}
