import type { EngineInterface, On, Timer } from 'claude-code'

import { isEmptyDocument } from '../lib/document.ts'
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

let live: LiveFields = { status: 'idle', statusAt: 0, heartbeatAt: 0 }
let heartbeat: Timer | undefined
let tail: Promise<void> = Promise.resolve()

// What a record made in the middle of a turn starts with: a chain is mostly
// written while Claude is already at work.
export function liveFields(): LiveFields {
  return live
}

// One change at a time, in the order things happened.
function inOrder($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  tail = tail
    .then(work)
    .then(() => $.ui.invalidate('ui.render'))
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

async function refreshTitle($: EngineInterface): Promise<void> {
  const { title } = await sessionMeta($, await sessionKey($))
  if (title !== undefined) {
    await note($, record => (record.title === title ? record : { ...record, title }))
  }
}

// The record can be lost or damaged while the chain is safe: then it is made
// again, so that the session does not drop out of the overview.
async function restoreRecord($: EngineInterface): Promise<void> {
  const key = await sessionKey($)
  if (!isEmptyDocument((await loadDocument($, key)).doc)) {
    await ensureRecord($, key, await folderName($), record => record)
  }
}

export function registerTracking(on: On): void {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    live = { status: 'idle', statusAt: 0, heartbeatAt: 0 }
    void inOrder($, () => restoreRecord($))
    void moveTo($, 'idle').then(() => refreshTitle($))

    return started
  })

  on('session.state', async ($, e, next) => {
    void moveTo($, e.status)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) {
      const lastTurn = { answer: e.answer, reason: e.reason, endedAt: await $.clock.now() }
      live = { ...live, lastTurn }
      void note($, record => ({ ...record, lastTurn })).then(() => refreshTitle($))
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
