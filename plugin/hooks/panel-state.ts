import type { EngineInterface, RenderSurface } from 'claude-code'

import { appendStep, markDone, markFirst, parseChain, setCurrent, stepPrompt } from '../lib/chain.ts'
import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { sessionKey } from './host.ts'
import { createSaver, keepPrevious, listRecords, loadDocument, updateRecord } from './storage.ts'
import type { Saver } from './storage.ts'
import { noteChainEdited, notePanel } from './tracking.ts'
import { words } from './words.ts'

// This session's panel: the text as last typed, whether it is being edited,
// and the saver that carries it to disk. The file is the record; this only
// runs ahead of it while someone types.

export type Panel = {
  readonly key: string
  readonly doc: ChainDocument
  readonly saver: Saver
  readonly isEditing: boolean
}

const EDIT_NOTED_EVERY_MS = 2_000
const MUCH_TEXT = 20

let panel: Panel | undefined
let revision = 0
// The text and the time the record last heard of an edit.
let noted: ChainDocument | undefined
let notedAt: number | undefined
// What the fields were last drawn with; see fieldValues.
let shown: ChainDocument | undefined
// The step being written below the chain, while its field is open: as typed so
// far, and as the field was last drawn; see fieldValues.
let adding: { readonly typed: string; readonly shown: string } | undefined

export function resetPanel(): void {
  panel = undefined
  revision += 1
  noted = undefined
  notedAt = undefined
  shown = undefined
  adding = undefined
}

function replacePanel(next: Panel): void {
  panel = next
  revision += 1
}

function redraw($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

// What to draw the two fields with. The app keeps what someone is typing
// through a redraw only while a field is drawn with the value it had before;
// with any other it puts that value in the field, over a word just picked in a
// Chinese input method. So while the person is in the panel the value stands
// still, and catches up once they leave it.
export function fieldValues(isFocused: boolean): ChainDocument | undefined {
  shown = isFocused ? (shown ?? panel?.doc) : panel?.doc

  return shown
}

// What to draw the field for a new step with; undefined while it is closed.
export function addingValue(isFocused: boolean): string | undefined {
  if (adding !== undefined && !isFocused) {
    adding = { ...adding, shown: adding.typed }
  }

  return adding?.shown
}

// The panel as it should be drawn now. While nothing is being edited or waits
// to be saved, the file is read again, so a change made elsewhere shows.
export async function currentPanel($: EngineInterface): Promise<Panel> {
  if (panel !== undefined && (panel.isEditing || panel.saver.state() !== 'saved')) {
    return panel
  }
  const startedAt = revision
  const key = await sessionKey($)
  const { doc, version } = await loadDocument($, key)
  // Someone pressed or typed while the file was read: theirs is newer.
  if (panel !== undefined && revision !== startedAt) {
    return panel
  }
  const isEditing = (panel?.isEditing ?? true) && isEmptyDocument(doc)
  const saver = createSaver($, key, version, () => redraw($))
  const next: Panel = { key, doc, saver, isEditing }
  panel = next
  noted = doc

  return next
}

const isSame = (one: ChainDocument, other: ChainDocument | undefined): boolean =>
  one.why === other?.why && one.chain === other.chain

// Tells the record of an edit, at most every two seconds while someone types,
// and not at all where nothing changed: looking is no follow-up.
async function noteEdit($: EngineInterface, { key, doc }: Panel, isDue: boolean): Promise<void> {
  const now = await $.clock.now()
  if (isSame(doc, noted) || (!isDue && notedAt !== undefined && now - notedAt < EDIT_NOTED_EVERY_MS)) {
    return
  }
  noted = doc
  notedAt = isEmptyDocument(doc) ? undefined : now
  await noteChainEdited($, key, doc)
}

export function typeInto($: EngineInterface, field: keyof ChainDocument, value: string): void {
  if (panel === undefined) {
    return
  }
  const before = panel
  const next: Panel = { ...before, doc: { ...before.doc, [field]: value } }
  if (before.doc[field].length - value.length >= MUCH_TEXT) {
    void keepPrevious($, before.key, before.doc).catch((error: unknown) =>
      $.ui.log(`${words().log.previousCopy}${String(error)}`),
    )
  }
  replacePanel(next)
  next.saver.save(next.doc)
  void noteEdit($, next, false)
}

export function setEditing($: EngineInterface, isEditing: boolean): void {
  if (panel === undefined) {
    return
  }
  const next: Panel = { ...panel, isEditing }
  replacePanel(next)
  shown = undefined
  if (!isEditing) {
    changeChain($, markFirst)
  }
  redraw($)
}

export type Draft = { readonly key: string; readonly doc: ChainDocument }

// A chain written in a session that was left before its first message. The app
// has thrown that session away, so an empty panel offers its chain instead.
export async function findDraft($: EngineInterface): Promise<Draft | undefined> {
  const { records } = await listRecords($)
  const drafts = records
    .filter(record => record.isDraft === true && !record.isRemoved && record.key !== panel?.key)
    .sort((one, other) => (other.followedUpAt ?? 0) - (one.followedUpAt ?? 0))
  for (const { key } of drafts) {
    const { doc } = await loadDocument($, key)
    if (!isEmptyDocument(doc)) {
      return { key, doc }
    }
  }

  return undefined
}

export async function adoptDraft($: EngineInterface, draft: Draft): Promise<void> {
  if (panel !== undefined && isEmptyDocument(panel.doc)) {
    const next: Panel = { ...panel, doc: draft.doc }
    replacePanel(next)
    shown = undefined
    next.saver.save(next.doc)
    await noteEdit($, next, true)
    await updateRecord($, draft.key, record => ({ ...record, isRemoved: true }))
  }
  redraw($)
}

// Last call before the session's Claude Code goes away.
export async function flushPanel(): Promise<void> {
  panel?.saver.retry()
  await panel?.saver.flush()
}

// Only the person's own close is remembered: a session's Claude Code going to
// sleep closes the pane too, and that one should come back.
export async function rememberClose($: EngineInterface, closedBy: string): Promise<void> {
  if (closedBy !== 'person') {
    return
  }
  if (panel?.saver.state() === 'failed') {
    $.ui.toast(words().stillSaving)
  }
  await notePanel($, await sessionKey($), false)
}

function changeChain($: EngineInterface, change: (raw: string) => string): void {
  if (panel === undefined) {
    return
  }
  const next: Panel = { ...panel, doc: { ...panel.doc, chain: change(panel.doc.chain) } }
  if (!isSame(next.doc, panel.doc)) {
    next.saver.save(next.doc)
  }
  replacePanel(next)
  void noteEdit($, next, true)
  redraw($)
}

export function openAdding($: EngineInterface): void {
  adding = { typed: '', shown: '' }
  redraw($)
}

export function typeAdding(typed: string): void {
  adding = adding === undefined ? undefined : { ...adding, typed }
}

export function closeAdding($: EngineInterface): void {
  adding = undefined
  redraw($)
}

export function addStep($: EngineInterface, text: string): void {
  closeAdding($)
  if (text.trim() !== '') {
    changeChain($, raw => markFirst(appendStep(raw, text)))
  }
}

export function pickStep($: EngineInterface, index: number): void {
  changeChain($, raw => setCurrent(raw, index))
}

export function finishStep($: EngineInterface, index: number): void {
  changeChain($, raw => markDone(raw, index))
}

// Puts the step in the prompt box and leaves the sending to the person.
export async function fillStep($: EngineInterface, index: number, surface: RenderSurface): Promise<void> {
  const step = parseChain(panel?.doc.chain ?? '')[index]
  if (step === undefined) {
    return
  }
  const text = stepPrompt(step)
  if ((await $.prompt.fill({ text, mode: 'append' })).isFilled) {
    return
  }
  const { isCopied } = await $.ui.copy({ text, surface })
  $.ui.toast(isCopied ? words().copied : words().notFilled)
}
