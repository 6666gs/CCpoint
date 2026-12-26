import type { Elements, EngineInterface, On, RenderSurface } from 'claude-code'

import { currentStep, isFolded, parseChain, toggleFold } from '../lib/chain.ts'
import type { Step, StepMark } from '../lib/chain.ts'
import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { excerpt, firstLine, panelStatus } from '../lib/record.ts'
import type { AutoRecord, LastTurn } from '../lib/record.ts'
import { sessionKey } from './host.ts'
import { refreshLanguage } from './language.ts'
import { drawOthers } from './overview.tsx'
import {
  addingValue, addStep, adoptDraft, closeAdding, currentPanel, fieldValues, fillStep, findDraft, finishStep, flushPanel,
  openAdding, pickStep, rememberClose, resetPanel, setEditing, typeAdding, typeInto,
} from './panel-state.ts'
import type { Draft, Panel } from './panel-state.ts'
import { PANEL_ID } from './panes.ts'
import { loadRecord } from './storage.ts'
import { noteFolded, noteFollowUp, notePanel } from './tracking.ts'
import { words } from './words.ts'

type Seat = { readonly isFocused: boolean; readonly placement: string }
type Kit = Pick<Elements['desktop'], 'Box' | 'Button' | 'Input' | 'Markdown' | 'Text'>

const SIGNS: Readonly<Record<StepMark, string>> = { none: '○', current: '▶', done: '✓' }

// Far more than a step takes: it is there to make the text wrap, not to cut it.
const STEP_MAX_LINES = 1000

let isExpanded = false

export async function openPanel($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANEL_ID, title: words().chain, focus: true })
  void notePanel($, await sessionKey($), true)
  $.ui.invalidate('ui.render')
}

async function followUp($: EngineInterface, key: string): Promise<void> {
  await noteFollowUp($, key)
  $.ui.invalidate('ui.render')
}

function drawStatus($: EngineInterface, kit: Kit, record: AutoRecord, now: number) {
  const { Box, Button, Text } = kit
  const { label, detail, needsFollowUp } = panelStatus(record, now, words())

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Text bold>{label}</Text>
        {detail !== '' && <Text dimColor>{detail}</Text>}
      </Box>
      {needsFollowUp && <Button key="followed" onPress={() => followUp($, record.key)}>{words().markFollowedUp}</Button>}
    </Box>
  )
}

function drawDraft($: EngineInterface, kit: Kit, draft: Draft) {
  const { Box, Button, Text } = kit
  const about = firstLine(draft.doc.why) || firstLine(draft.doc.chain)

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Text dimColor wrap="truncate-end">{`${words().unsentDraft}${excerpt(about, 40)}`}</Text>
      <Button key="adopt" onPress={() => adoptDraft($, draft)}>{words().useDraft}</Button>
    </Box>
  )
}

// Moving the cursor is a convenience: where the app will not, nothing is lost.
async function focusField($: EngineInterface, key: 'chain' | 'next'): Promise<void> {
  const { deny } = await $.ui
    .focus({ requestId: PANEL_ID, key })
    .catch((error: unknown) => ({ deny: String(error) }))
  if (deny !== undefined) {
    $.ui.log(`${words().log.focus(key)}${deny}`)
  }
}

function goToChain($: EngineInterface, why: string): void {
  typeInto($, 'why', why)
  void focusField($, 'chain')
}

// The button sits below a chain that can be much taller than the fields taking
// its place: the cursor brings them into view.
function startEditing($: EngineInterface): void {
  setEditing($, true)
  void focusField($, 'chain')
}

function startAdding($: EngineInterface): void {
  openAdding($)
  void focusField($, 'next')
}

function finishEditing($: EngineInterface, chain: string): void {
  typeInto($, 'chain', chain)
  setEditing($, false)
}

// A submitLabel is what makes Enter start a new line in the app: the label is
// drawn as a button, and that button is what submits.
function drawEditor($: EngineInterface, kit: Kit, values: ChainDocument) {
  const { Box, Input, Text } = kit

  return (
    <Box flexDirection="column" gap="sm">
      <Text bold>{words().why}</Text>
      <Input
        key="why"
        rows={3}
        value={values.why}
        placeholder={words().whyHint}
        submitLabel={words().nextField}
        onInput={value => typeInto($, 'why', value)}
        onSubmit={value => goToChain($, value)}
      />
      <Text bold>{words().steps}</Text>
      <Input
        key="chain"
        rows={12}
        value={values.chain}
        placeholder={words().stepsHint}
        submitLabel={words().finishEditing}
        onInput={value => typeInto($, 'chain', value)}
        onSubmit={value => finishEditing($, value)}
      />
      <Text dimColor size="footnote">{words().editingHelp}</Text>
    </Box>
  )
}

function drawGlance(kit: Kit, { doc }: Panel) {
  const { Text } = kit
  const step = currentStep(doc.chain)
  const glance = step === undefined ? firstLine(doc.why) : `▶ ${step.text}`

  return <Text wrap="truncate-end">{glance === '' ? words().chain : glance}</Text>
}

async function toggleNotes($: EngineInterface, { key, doc }: Panel, step: Step): Promise<void> {
  await noteFolded($, key, folded => toggleFold(parseChain(doc.chain), folded, step))
  $.ui.invalidate('ui.render')
}

function drawNotes($: EngineInterface, kit: Kit, panel: Panel, step: Step, folded: readonly string[]) {
  const { Box, Button, Text } = kit
  const isAway = isFolded(step, folded)

  return (
    <Box flexDirection="column" gap="xs">
      <Box flexDirection="row">
        <Button key={`fold-${step.index}`} plain dimColor onPress={() => toggleNotes($, panel, step)}>
          {isAway ? words().subItemsHidden(step.notes.length) : words().hideSubItems}
        </Button>
      </Box>
      {!isAway && step.notes.map(note => <Text dimColor maxLines={STEP_MAX_LINES}>{note}</Text>)}
    </Box>
  )
}

// The app keeps two things on one line however narrow the panel: a Button's bare
// label, unless a Box inside makes it a card, and a Text of up to 24 characters
// with no space in it, unless it has a maxLines.
function drawStep($: EngineInterface, kit: Kit, surface: RenderSurface, panel: Panel, step: Step, folded: readonly string[]) {
  const { Box, Button, Text } = kit
  const isCurrent = step.mark === 'current'
  const frame = isCurrent ? ({ borderStyle: 'round', borderColor: 'claude', padding: 'sm' } as const) : {}

  return (
    <Box key={`row-${step.index}`} flexDirection="row" gap="sm" {...frame}>
      <Box width={2} flexShrink={0} alignSelf="flex-start">
        <Text bold={isCurrent} dimColor={!isCurrent}>{SIGNS[step.mark]}</Text>
      </Box>
      <Box flexDirection="column" flexGrow={1} gap="xs">
        <Button key={`step-${step.index}`} plain dimColor={step.mark === 'done'} onPress={() => pickStep($, step.index)}>
          <Box><Text maxLines={STEP_MAX_LINES}>{step.text === '' ? words().emptyStep : step.text}</Text></Box>
        </Button>
        {step.notes.length > 0 && drawNotes($, kit, panel, step, folded)}
        {isCurrent && (
          <Box flexDirection="row" gap="sm">
            <Button key="done" onPress={() => finishStep($, step.index)}>{words().done}</Button>
            <Button key="fill" onPress={() => fillStep($, step.index, surface)}>{words().fillPrompt}</Button>
          </Box>
        )}
      </Box>
    </Box>
  )
}

// At the foot of the chain, where writing goes on. With no submitLabel, Enter
// submits in the app too, and Shift+Enter starts a new line.
function drawFoot($: EngineInterface, kit: Kit, next: string | undefined) {
  const { Box, Button, Input } = kit
  if (next === undefined) {
    return (
      <Box flexDirection="row" gap="sm">
        <Button key="add" onPress={() => startAdding($)}>{words().addStep}</Button>
        <Button key="edit" onPress={() => startEditing($)}>{words().edit}</Button>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap="xs">
      <Input
        key="next"
        rows={2}
        value={next}
        placeholder={words().nextStepHint}
        onInput={typeAdding}
        onSubmit={value => addStep($, value)}
      />
      <Box flexDirection="row">
        <Button key="cancel-add" plain dimColor onPress={() => closeAdding($)}>{words().cancel}</Button>
      </Box>
    </Box>
  )
}

function drawChain($: EngineInterface, kit: Kit, surface: RenderSurface, panel: Panel, folded: readonly string[], next: string | undefined) {
  const { Box, Text } = kit
  const { doc } = panel
  const steps = parseChain(doc.chain)
  const current = steps.find(step => step.mark === 'current')

  return (
    <Box flexDirection="column" gap="sm">
      <Text bold>{words().why}</Text>
      <Text dimColor={doc.why.trim() === ''}>{doc.why.trim() === '' ? words().notWritten : doc.why}</Text>
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Text bold>{words().steps}</Text>
        {current !== undefined && <Text dimColor>{words().stepOf(current.index + 1, steps.length)}</Text>}
      </Box>
      {steps.length === 0 ? <Text dimColor>{words().notWritten}</Text> : steps.map(step => drawStep($, kit, surface, panel, step, folded))}
      {steps.length > 0 && current === undefined && <Text dimColor>{words().pickCurrent}</Text>}
      {drawFoot($, kit, next)}
    </Box>
  )
}

function drawResult($: EngineInterface, kit: Kit, turn: LastTurn, title: string) {
  const { Box, Button, Markdown, Text } = kit
  const short = excerpt(turn.answer)
  const hasMore = short !== turn.answer.trim()
  const toggle = (): void => {
    isExpanded = !isExpanded
    $.ui.invalidate('ui.render')
  }

  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text bold>{title}</Text>
        {hasMore && <Button key="expand" onPress={toggle}>{isExpanded ? words().showLess : words().showAll}</Button>}
      </Box>
      {isExpanded && hasMore ? <Markdown text={turn.answer} /> : <Text>{short}</Text>}
    </Box>
  )
}

function drawSaveFailure(kit: Kit, { saver }: Panel) {
  const { Box, Button, Text } = kit

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center">
      <Text color="error">{words().notSaved}</Text>
      <Button key="retry" onPress={() => saver.retry()}>{words().retry}</Button>
    </Box>
  )
}

async function drawPanel($: EngineInterface, kit: Kit, surface: RenderSurface, seat: Seat) {
  const { Box, Text } = kit
  const panel = await currentPanel($).catch((error: unknown) => {
    $.ui.log(`${words().log.chain}${String(error)}`)

    return undefined
  })
  if (panel === undefined) {
    return <Text color="error">{words().chainUnreadable}</Text>
  }
  if (seat.placement === 'widget') {
    // No field is on screen here: the next one drawn starts from what was typed.
    fieldValues(false)
    addingValue(false)

    return drawGlance(kit, panel)
  }
  const record = await loadRecord($, panel.key).catch(() => undefined)
  const now = await $.clock.now()
  const draft = panel.isEditing && isEmptyDocument(panel.doc) ? await findDraft($).catch(() => undefined) : undefined
  const others = await drawOthers($, kit).catch((error: unknown) => {
    $.ui.log(`${words().log.others}${String(error)}`)

    return null
  })
  const resultTitle = record?.status === 'idle' ? words().latestResult : words().previousResult

  return (
    <Box flexDirection="column" gap="md">
      {record !== undefined && drawStatus($, kit, record, now)}
      {draft !== undefined && drawDraft($, kit, draft)}
      {panel.saver.state() === 'failed' && drawSaveFailure(kit, panel)}
      {panel.isEditing
        ? drawEditor($, kit, fieldValues(seat.isFocused) ?? panel.doc)
        : drawChain($, kit, surface, panel, record?.folded ?? [], addingValue(seat.isFocused))}
      {record?.lastTurn !== undefined && drawResult($, kit, record.lastTurn, resultTitle)}
      {others}
    </Box>
  )
}

async function reopen($: EngineInterface): Promise<void> {
  const record = await loadRecord($, await sessionKey($))
  if (record?.isPaneOpen === true) {
    await $.ui.open({ id: PANEL_ID, title: words().chain })
  }
}

export async function startPanel($: EngineInterface): Promise<void> {
  resetPanel()
  isExpanded = false
  await $.command.register({ name: 'chain', description: words().chainCommand, immediate: true })
  void reopen($).catch((error: unknown) => $.ui.log(`${words().log.reopen}${String(error)}`))
}

export function registerPanel(on: On): void {
  on('command.run', { command: 'chain' }, async $ => {
    await openPanel($)

    return {}
  })

  on('session.end', async ($, e, next) => {
    await flushPanel()

    return next(e)
  })

  on('ui.close', { id: PANEL_ID }, async ($, e, next) => {
    const closed = await next(e)
    void rememberClose($, e.origin.kind)
    $.ui.invalidate('ui.render')

    return closed
  })

  on('ui.render', { component: 'Pane', requestId: PANEL_ID }, async ($, e) => {
    await refreshLanguage($)
    // A phone reaches the session over the internet; the notes stay here.
    if (e.surface === 'mobile') {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>{words().onlyOnComputer}</Text>
    }

    return drawPanel($, $.ui.resolve(e), e.surface, e.props)
  })
}
