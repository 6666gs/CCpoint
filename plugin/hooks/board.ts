import type { EngineInterface, Timer } from 'claude-code'

import { buildBoard, parseBoard, parseWindow } from '../lib/board.ts'
import type { Board, Followed } from '../lib/board.ts'
import type { ChainDocument } from '../lib/document.ts'
import { groupOf, sortForOverview } from '../lib/record.ts'
import type { AutoRecord } from '../lib/record.ts'
import { appSessions, askAnew, sessionKey } from './host.ts'
import { listRecords, loadDocument, loadShared, saveBoard, updateRecord } from './storage.ts'

// Keeps the board fresh for the control window. Every session's plugin looks
// every five seconds, and the first to find the board old writes it for all;
// with the window closed, none of them does anything.

const CHECK_MS = 5_000
// A little under CHECK_MS: the sessions' timers do not tick together.
const FRESH_MS = 4_000
const WINDOW_OPEN_MS = 90_000
const STUCK_MS = 30_000

type Run = { readonly startedAt: number }

let check: Timer | undefined
let running: Run | undefined
let hasComplained = false

function isFresh(board: Board | undefined, now: number): boolean {
  return board !== undefined && now >= board.updatedAt && now - board.updatedAt < FRESH_MS
}

async function loadDocs($: EngineInterface, records: readonly AutoRecord[]): Promise<ReadonlyMap<string, ChainDocument>> {
  const load = ({ key }: AutoRecord): Promise<readonly [string, ChainDocument]> =>
    loadDocument($, key).then(
      ({ doc }) => [key, doc] as const,
      () => [key, { why: '（读不出这个会话的思维链文件）', chain: '' }] as const,
    )

  return new Map(await Promise.all(records.map(load)))
}

// A mark made in the window goes into the session's own record, so that its
// panel says the same.
async function takeOverMarks($: EngineInterface, records: readonly AutoRecord[], followed: Followed): Promise<void> {
  const marked = records.filter(({ key, followedUpAt }) => (followed[key] ?? 0) > (followedUpAt ?? 0))
  for (const { key } of marked) {
    const at = followed[key] ?? 0
    await updateRecord($, key, record => ({ ...record, followedUpAt: Math.max(at, record.followedUpAt ?? 0) }))
  }
  if (marked.length > 0) {
    $.ui.invalidate('ui.render')
  }
}

async function publish($: EngineInterface, now: number): Promise<void> {
  const window = parseWindow((await loadShared($, 'window'))?.text ?? '')
  if (window === undefined || now - window.seenAt > WINDOW_OPEN_MS) {
    return
  }
  const standing = await loadShared($, 'board')
  const before = parseBoard(standing?.text ?? '')
  if (isFresh(before, now)) {
    return
  }
  const { records } = await listRecords($)
  const unsettled = sortForOverview(records, now).filter(record => !record.isDraft && groupOf(record, now) !== 'other')
  const sessions = await appSessions($, await sessionKey($), unsettled.map(({ key }) => key))
  if (sessions === undefined) {
    throw new Error('桌面版没有给出会话列表')
  }
  const kept = records.filter(record => !record.isRemoved && sessions.some(session => session.key === record.key))
  await takeOverMarks($, kept, window.followed)
  const docs = await loadDocs($, kept)
  const board = buildBoard({ sessions, records, docs, followed: window.followed, previous: before?.rows ?? [], now })
  await saveBoard($, board, standing?.version ?? 0)
  hasComplained = false
}

// A question the app never answers must not end the board for good, so a run
// that takes too long is given up on; its late write finds a newer version.
async function look($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (running !== undefined && now - running.startedAt < STUCK_MS) {
    return
  }
  const run: Run = { startedAt: now }
  running = run
  try {
    await publish($, now)
  } catch (error) {
    if (!hasComplained) {
      hasComplained = true
      $.ui.log(`CCpoint 没能更新总控看板：${String(error)}`)
    }
  } finally {
    if (running === run) {
      running = undefined
    }
  }
}

export function startBoard($: EngineInterface): void {
  running = undefined
  hasComplained = false
  askAnew()
  check?.cancel()
  check = $.clock.every(CHECK_MS, () => void look($))
}
