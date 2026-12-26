import type { EngineInterface, On, Timer } from 'claude-code'

import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { afterRestart, HEARTBEAT_MS } from '../lib/record.ts'
import type { AutoRecord, LastTurn } from '../lib/record.ts'
import { folderName, sessionKey, sessionMeta } from './host.ts'
import { ensureRecord, loadDocument, updateRecord } from './storage.ts'
import { words } from './words.ts'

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

// One change at a time, in the order things happened. Nothing here draws by
// itself: a redraw is asked for only where there is something new to see.
function inOrder($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  tail = tail
    .then(work)
    .then(() => undefined)
    .catch((error: unknown) => $.ui.log(`${words().log.state}${String(error)}`))

  return tail
}

function note($: EngineInterface, change: Change): Promise<void> {
  return inOrder($, async () => updateRecord($, await sessionKey($), change))
}

async function isUnsent($: EngineInterface): Promise<true | undefined> {
  return live.status === 'idle' && (await $.session.turns()) === 0 ? true : undefined
}

// The time is when the person did it, not when the queue gets to it.
export async function noteFollowUp($: EngineInterface, key: string): Promise<void> {
  const now = await $.clock.now()
  await inOrder($, () => updateRecord($, key, record => ({ ...record, followedUpAt: now })))
}

// For a session with a chain: where its record is missing, it is made first,
// from what is going on now.
async function changeOrMake($: EngineInterface, key: string, change: Change): Promise<void> {
  if ((await updateRecord($, key, change)) === undefined) {
    const isDraft = await isUnsent($)
    await ensureRecord($, key, await folderName($), record => change({ ...record, ...live, isDraft }))
    void noteTitle($)
  }
}

// The person wrote in the chain: that follows up on the last turn, puts a
// session taken out of the overview back in, and makes its record the first
// time there is something to keep.
export async function noteChainEdited($: EngineInterface, key: string, doc: ChainDocument): Promise<void> {
  const now = await $.clock.now()
  const edited: Change = record => ({ ...record, followedUpAt: now, isRemoved: false })
  await inOrder($, () =>
    isEmptyDocument(doc) ? updateRecord($, key, edited) : changeOrMake($, key, edited),
  )
}

export function notePanel($: EngineInterface, key: string, isPaneOpen: boolean): Promise<void> {
  return inOrder($, () => updateRecord($, key, record => ({ ...record, isPaneOpen })))
}

// How the panel is looked at, not what is in it: this follows up on nothing.
export function noteFolded(
  $: EngineInterface,
  key: string,
  change: (folded: readonly string[]) => readonly string[],
): Promise<void> {
  return inOrder($, () => changeOrMake($, key, record => ({ ...record, folded: change(record.folded ?? []) })))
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
    heartbeat?.cancel()
    heartbeat = undefined
  } else {
    heartbeat ??= $.clock.every(HEARTBEAT_MS, () => void beat($))
  }
  await note($, record => ({
    ...record,
    status,
    statusAt: now,
    heartbeatAt: now,
    isDraft: status === 'idle' ? record.isDraft : undefined,
  }))
  $.ui.invalidate('ui.render')
}

// Asked outside the queue: the app may be slow to answer, or never do.
async function noteTitle($: EngineInterface): Promise<void> {
  const { title } = await sessionMeta($, await sessionKey($))
  if (title !== undefined) {
    await note($, record => ({ ...record, title }))
  }
}

// The record can be lost or damaged while the chain is safe: then it is made
// again, so that the session does not drop out of the overview.
async function restoreRecord($: EngineInterface): Promise<void> {
  const key = await sessionKey($)
  if (!isEmptyDocument((await loadDocument($, key)).doc)) {
    const isDraft = await isUnsent($)
    await ensureRecord($, key, await folderName($), record =>
      record.lastTurn === undefined ? { ...record, isDraft } : record,
    )
  }
}

async function statusNow($: EngineInterface): Promise<AutoRecord['status']> {
  return (await $.session.info()).state?.status ?? 'idle'
}

// The engine holds this for as long as its process lives: it is there after a
// reload of the plugin, and gone once the session is opened anew.
const loaded = { plugin: 'ccpoint', key: 'isLoaded' } as const

async function noteLoad($: EngineInterface): Promise<{ readonly isReload: boolean }> {
  const { value } = await $.state.get(loaded)
  await $.state.set(loaded, true)

  return { isReload: value === true }
}

// What the conversation ends on, when that is an answer and not a turn cut off
// half way: a tool still to run, or a word from the person, comes after no
// answer. Only for a reload: opening a conversation cut off half way, Claude
// Code closes it with a line of its own that looks just like an answer.
async function finalAnswer($: EngineInterface): Promise<string | undefined> {
  try {
    const rows = await $.session.messages({ last: 1 })
    const last = 'deny' in rows ? undefined : rows.at(-1)

    return last?.role === 'assistant' && last.toolUses.length === 0 && last.text !== '' ? last.text : undefined
  } catch (error) {
    $.ui.log(`${words().log.lastMessage}${String(error)}`)

    return undefined
  }
}

// A session mostly starts at rest, and then a record still busy or waiting was
// left by a run that was cut off, or by a copy of this plugin replaced just as
// the turn ended. The plugin can also load in the middle of a turn; `live`
// moving on meanwhile says the same.
async function pickUp($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const { isReload } = await noteLoad($)
  if (live.statusAt === 0) {
    live = { ...live, statusAt: now, heartbeatAt: now }
  }
  await inOrder($, () => restoreRecord($))
  const status = await statusNow($)
  if (status === 'idle') {
    const answer = isReload ? await finalAnswer($) : undefined
    await note($, record => (live.status === 'idle' ? afterRestart(record, now, answer) : record))
  } else if (live.status === 'idle') {
    await moveTo($, status)
  }
  $.ui.invalidate('ui.render')
  await noteTitle($)
}

export function startTracking($: EngineInterface): void {
  live = { status: 'idle', statusAt: 0, heartbeatAt: 0 }
  heartbeat?.cancel()
  heartbeat = undefined
  void pickUp($).catch((error: unknown) => $.ui.log(`${words().log.pickUp}${String(error)}`))
}

async function noteTurn($: EngineInterface, lastTurn: LastTurn): Promise<void> {
  live = { ...live, lastTurn }
  await note($, record => ({ ...record, lastTurn, isDraft: undefined }))
  $.ui.invalidate('ui.render')
  await noteTitle($)
}

export function registerTracking(on: On): void {
  on('session.state', async ($, e, next) => {
    void moveTo($, e.status)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) {
      void noteTurn($, { answer: e.answer, reason: e.reason, endedAt: await $.clock.now() })
    }

    return result
  })

  // A slash command is no answer to the last turn: typing /chains to have a
  // look must not clear this session from 待跟进.
  on('prompt.submit', async ($, e, next) => {
    if (HAND_SENT.includes(e.origin.kind) && e.command === undefined) {
      void sessionKey($).then(key => noteFollowUp($, key))
    }

    return next(e)
  })
}
