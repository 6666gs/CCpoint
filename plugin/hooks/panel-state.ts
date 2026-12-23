import type { EngineInterface, RenderSurface } from 'claude-code'

import { markDone, parseChain, setCurrent, stepPrompt } from '../lib/chain.ts'
import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { sessionKey } from './host.ts'
import { createSaver, loadDocument } from './storage.ts'
import type { Saver } from './storage.ts'
import { noteChainEdited, notePanel } from './tracking.ts'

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

let panel: Panel | undefined
let revision = 0
let notedAt: number | undefined

export function resetPanel(): void {
  panel = undefined
  revision += 1
  notedAt = undefined
}

function replacePanel(next: Panel): void {
  panel = next
  revision += 1
}

function redraw($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

function saverFor($: EngineInterface, key: string, version: number): Saver {
  let wasFailed = false

  // Saving goes on under the typing; only a failure, or its end, is news.
  return createSaver($, key, version, state => {
    const isNews = state === 'failed' || (wasFailed && state === 'saved')
    wasFailed = state === 'failed' || (wasFailed && state !== 'saved')
    if (isNews) {
      redraw($)
    }
  })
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
  const isEditing = panel === undefined && isEmptyDocument(doc)
  const next: Panel = { key, doc, saver: saverFor($, key, version), isEditing }
  panel = next

  return next
}

async function noteEdit($: EngineInterface, from: Panel, isDue: boolean): Promise<void> {
  const now = await $.clock.now()
  if (!isDue && notedAt !== undefined && now - notedAt < EDIT_NOTED_EVERY_MS) {
    return
  }
  notedAt = isEmptyDocument(from.doc) ? undefined : now
  await noteChainEdited($, from.key, from.doc)
}

export function typeInto($: EngineInterface, field: keyof ChainDocument, value: string): void {
  if (panel === undefined) {
    return
  }
  const next: Panel = { ...panel, doc: { ...panel.doc, [field]: value } }
  replacePanel(next)
  next.saver.save(next.doc)
  void noteEdit($, next, false)
}

export async function setEditing($: EngineInterface, isEditing: boolean): Promise<void> {
  if (panel === undefined) {
    return
  }
  const next: Panel = { ...panel, isEditing }
  replacePanel(next)
  if (!isEditing) {
    await next.saver.flush()
    await noteEdit($, next, true)
  }
  redraw($)
}

// Only the person's own close is remembered: a session's Claude Code going to
// sleep closes the pane too, and that one should come back.
export async function rememberClose($: EngineInterface, closedBy: string): Promise<void> {
  if (closedBy === 'person') {
    await notePanel($, await sessionKey($), false)
  }
}

async function changeChain($: EngineInterface, change: (raw: string) => string): Promise<void> {
  if (panel === undefined) {
    return
  }
  const next: Panel = { ...panel, doc: { ...panel.doc, chain: change(panel.doc.chain) } }
  replacePanel(next)
  next.saver.save(next.doc)
  await next.saver.flush()
  await noteEdit($, next, true)
  redraw($)
}

export function pickStep($: EngineInterface, index: number): Promise<void> {
  return changeChain($, raw => setCurrent(raw, index))
}

export function finishStep($: EngineInterface, index: number): Promise<void> {
  return changeChain($, raw => markDone(raw, index))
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
  $.ui.toast(isCopied ? '已复制，请粘贴到输入框' : '没能填进输入框，也没能复制')
}
