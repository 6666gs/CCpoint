import type { EngineInterface, On, Timer } from 'claude-code'

import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { HEARTBEAT_MS } from '../lib/record.ts'
import type { AutoRecord } from '../lib/record.ts'
import { folderName, sessionKey, sessionMeta } from './host.ts'
import { ensureRecord, loadDocument, updateRecord } from './storage.ts'

// Notes what this session is doing in its own record. A session nobody wrote a
// chain for has no record, and nothing here makes one. None of it may hold up
// or change the conversation: every hook answers with the engine's own result.

type LiveFields = Pick<AutoRecord, 'status' | 'statusAt' | 'heartbeatAt' | 'lastTurn'>
type Change = (record: AutoRecord) => AutoRecord

// The kinds of prompt the person sends by hand: typed here, or from a phone.
const HAND_SENT: readonly string[] = ['composer', 'bridge']

// Kept even without a record: a chain is mostly written while Claude is already
// at work, and the record made then has to start from what is going on.
let live: LiveFields = { status: 'idle', statusAt: 0, heartbeatAt: 0 }
let heartbeat: Timer | undefined
let tail: Promise<void> = Promise.resolve()

// One change at a time, in the order things happened.
function inOrder($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  return quietly($, async () => {
    await work()
    $.ui.invalidate('ui.render')
  })
}

// The same, with nothing drawn again: for what happens while someone types.
function quietly($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  tail = tail
    .then(work)
    .then(() => undefined)
    .catch((error: unknown) => $.ui.log(`CCpoint 没记上会话状态：${String(error)}`))

  return tail
}

function note($: EngineInterface, change: Change): Promise<void> {
  return inOrder($, async () => updateRecord($, await sessionKey($), change))
}

export function noteFollowUp($: EngineInterface, key: string): Promise<void> {
  return inOrder($, async () => {
    const now = await $.clock.now()
    await updateRecord($, key, record => ({ ...record, followedUpAt: now }))
  })
}

// The person wrote in the chain: that follows up on the last turn, puts a
// session taken out of the overview back in, and makes its record the first
// time there is something to keep.
export function noteChainEdited($: EngineInterface, key: string, doc: ChainDocument): Promise<void> {
  return quietly($, async () => {
    const now = await $.clock.now()
    const edited: Change = record => ({ ...record, followedUpAt: now, isRemoved: false })
    if ((await updateRecord($, key, edited)) === undefined && !isEmptyDocument(doc)) {
      await ensureRecord($, key, await folderName($), record => edited({ ...record, ...live }))
      await refreshTitle($, key)
    }
  })
}

export function notePanel($: EngineInterface, key: string, isPaneOpen: boolean): Promise<void> {
  return quietly($, () => updateRecord($, key, record => ({ ...record, isPaneOpen })))
}

function stopHeartbeat(): void {
  heartbeat?.cancel()
  heartbeat = undefined
}

async function beat($: EngineInterface): Promise<void> {
  const heartbeatAt = await $.clock.now()
  live = { ...live, heartbeatAt }
  await note($, record => ({ ...record, heartbeatAt }))
}

async function moveTo($: EngineInterface, status: AutoRecord['status']): Promise<void> {
  const now = await $.clock.now()
  live = { ...live, status, statusAt: now, heartbeatAt: now }
  if (status === 'idle') {
    stopHeartbeat()
  } else {
    heartbeat ??= $.clock.every(HEARTBEAT_MS, () => void beat($))
  }
  await note($, record => ({ ...record, status, statusAt: now, heartbeatAt: now }))
}

async function refreshTitle($: EngineInterface, key: string): Promise<void> {
  const { title } = await sessionMeta($, key)
  if (title !== undefined) {
    await updateRecord($, key, record => ({ ...record, title }))
  }
}

function noteTitle($: EngineInterface): Promise<void> {
  return inOrder($, async () => refreshTitle($, await sessionKey($)))
}

// The record can be lost or damaged while the chain is safe: then it is made
// again, so that the session does not drop out of the overview.
async function restoreRecord($: EngineInterface): Promise<void> {
  const key = await sessionKey($)
  if (!isEmptyDocument((await loadDocument($, key)).doc)) {
    await ensureRecord($, key, await folderName($), record => record)
  }
}

export function startTracking($: EngineInterface): void {
  live = { status: 'idle', statusAt: 0, heartbeatAt: 0 }
  void inOrder($, () => restoreRecord($))
  void moveTo($, 'idle').then(() => noteTitle($))
}

export function registerTracking(on: On): void {
  on('session.state', async ($, e, next) => {
    void moveTo($, e.status)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) {
      const lastTurn = { answer: e.answer, reason: e.reason, endedAt: await $.clock.now() }
      live = { ...live, lastTurn }
      void note($, record => ({ ...record, lastTurn }))
      void noteTitle($)
    }

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    if (HAND_SENT.includes(e.origin.kind)) {
      void sessionKey($).then(key => noteFollowUp($, key))
    }

    return next(e)
  })
}
