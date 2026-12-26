import type { Elements, EngineInterface, On, RenderSurface } from 'claude-code'

import { currentStep, isFolded, parseChain, toggleFold } from '../lib/chain.ts'
import type { Step, StepMark } from '../lib/chain.ts'
import { isEmptyDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { excerpt, firstLine, panelStatus } from '../lib/record.ts'
import type { AutoRecord, LastTurn } from '../lib/record.ts'
import { sessionKey } from './host.ts'
import { drawOthers } from './overview.tsx'
import {
  addingValue, addStep, adoptDraft, closeAdding, currentPanel, fieldValues, fillStep, findDraft, finishStep, flushPanel,
  openAdding, pickStep, rememberClose, resetPanel, setEditing, typeAdding, typeInto,
} from './panel-state.ts'
import type { Draft, Panel } from './panel-state.ts'
import { PANEL_ID } from './panes.ts'
import { loadRecord } from './storage.ts'
import { noteFolded, noteFollowUp, notePanel } from './tracking.ts'

const TITLE = '思维链'

type Seat = { readonly isFocused: boolean; readonly placement: string }
type Kit = Pick<Elements['desktop'], 'Box' | 'Button' | 'Input' | 'Markdown' | 'Text'>

const SIGNS: Readonly<Record<StepMark, string>> = { none: '○', current: '▶', done: '✓' }

// Far more than a step takes: it is there to make the text wrap, not to cut it.
const STEP_MAX_LINES = 1000

let isExpanded = false

export async function openPanel($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANEL_ID, title: TITLE, focus: true })
  void notePanel($, await sessionKey($), true)
  $.ui.invalidate('ui.render')
}

async function followUp($: EngineInterface, key: string): Promise<void> {
  await noteFollowUp($, key)
  $.ui.invalidate('ui.render')
}

function drawStatus($: EngineInterface, kit: Kit, record: AutoRecord, now: number) {
  const { Box, Button, Text } = kit
  const { label, detail, needsFollowUp } = panelStatus(record, now)

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Text bold>{label}</Text>
        {detail !== '' && <Text dimColor>{detail}</Text>}
      </Box>
      {needsFollowUp && <Button key="followed" onPress={() => followUp($, record.key)}>标为已跟进</Button>}
    </Box>
  )
}

function drawDraft($: EngineInterface, kit: Kit, draft: Draft) {
  const { Box, Button, Text } = kit
  const about = firstLine(draft.doc.why) || firstLine(draft.doc.chain)

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Text dimColor wrap="truncate-end">{`上次写好没发出去的：${excerpt(about, 40)}`}</Text>
      <Button key="adopt" onPress={() => adoptDraft($, draft)}>拿过来用</Button>
    </Box>
  )
}

// Moving the cursor is a convenience: where the app will not, nothing is lost.
async function focusField($: EngineInterface, key: 'chain' | 'next'): Promise<void> {
  const { deny } = await $.ui
    .focus({ requestId: PANEL_ID, key })
    .catch((error: unknown) => ({ deny: String(error) }))
  if (deny !== undefined) {
    $.ui.log(`CCpoint 没能把光标移到输入框（${key}）：${deny}`)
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
      <Text bold>为什么做</Text>
      <Input
        key="why"
        rows={3}
        value={values.why}
        placeholder="为什么开这个会话？想要什么结果？"
        submitLabel="下一栏"
        onInput={value => typeInto($, 'why', value)}
        onSubmit={value => goToChain($, value)}
      />
      <Text bold>思维链</Text>
      <Input
        key="chain"
        rows={12}
        value={values.chain}
        placeholder={'第一步做什么\n拿到结果后\n  如果……就……\n  否则……'}
        submitLabel="完成编辑"
        onInput={value => typeInto($, 'chain', value)}
        onSubmit={value => finishEditing($, value)}
      />
      <Text dimColor size="footnote">自动保存。一行一步，行首空格表示属于上一步</Text>
    </Box>
  )
}

function drawGlance(kit: Kit, { doc }: Panel) {
  const { Text } = kit
  const step = currentStep(doc.chain)
  const glance = step === undefined ? firstLine(doc.why) : `▶ ${step.text}`

  return <Text wrap="truncate-end">{glance === '' ? '思维链' : glance}</Text>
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
          {isAway ? `▸ 展开 ${step.notes.length} 条子条目` : '▾ 收起子条目'}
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
          <Box><Text maxLines={STEP_MAX_LINES}>{step.text === '' ? '（空）' : step.text}</Text></Box>
        </Button>
        {step.notes.length > 0 && drawNotes($, kit, panel, step, folded)}
        {isCurrent && (
          <Box flexDirection="row" gap="sm">
            <Button key="done" onPress={() => finishStep($, step.index)}>完成</Button>
            <Button key="fill" onPress={() => fillStep($, step.index, surface)}>填进输入框</Button>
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
        <Button key="add" onPress={() => startAdding($)}>＋ 加一步</Button>
        <Button key="edit" onPress={() => startEditing($)}>编辑</Button>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap="xs">
      <Input
        key="next"
        rows={2}
        value={next}
        placeholder="下一步做什么？按 Enter 加上"
        onInput={typeAdding}
        onSubmit={value => addStep($, value)}
      />
      <Box flexDirection="row">
        <Button key="cancel-add" plain dimColor onPress={() => closeAdding($)}>取消</Button>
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
      <Text bold>为什么做</Text>
      <Text dimColor={doc.why.trim() === ''}>{doc.why.trim() === '' ? '（还没写）' : doc.why}</Text>
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Text bold>思维链</Text>
        {current !== undefined && <Text dimColor>{`第 ${current.index + 1} 步，共 ${steps.length} 步`}</Text>}
      </Box>
      {steps.length === 0 ? <Text dimColor>（还没写）</Text> : steps.map(step => drawStep($, kit, surface, panel, step, folded))}
      {steps.length > 0 && current === undefined && <Text dimColor>点一步，标记现在走到哪</Text>}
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
        {hasMore && <Button key="expand" onPress={toggle}>{isExpanded ? '收起' : '展开'}</Button>}
      </Box>
      {isExpanded && hasMore ? <Markdown text={turn.answer} /> : <Text>{short}</Text>}
    </Box>
  )
}

function drawSaveFailure(kit: Kit, { saver }: Panel) {
  const { Box, Button, Text } = kit

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center">
      <Text color="error">没有保存成功，文字还在这里</Text>
      <Button key="retry" onPress={() => saver.retry()}>重试</Button>
    </Box>
  )
}

async function drawPanel($: EngineInterface, kit: Kit, surface: RenderSurface, seat: Seat) {
  const { Box, Text } = kit
  const panel = await currentPanel($).catch((error: unknown) => {
    $.ui.log(`CCpoint 读不出思维链：${String(error)}`)

    return undefined
  })
  if (panel === undefined) {
    return <Text color="error">读不出这个会话的思维链文件。文件没有被改动，请检查 ~/.claude/ccpoint 的权限。</Text>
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
    $.ui.log(`CCpoint 没能列出其他会话：${String(error)}`)

    return null
  })
  const resultTitle = record?.status === 'idle' ? '本轮结果' : '上一轮结果'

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
    await $.ui.open({ id: PANEL_ID, title: TITLE })
  }
}

export async function startPanel($: EngineInterface): Promise<void> {
  resetPanel()
  isExpanded = false
  await $.command.register({ name: 'chain', description: '打开这个会话的思维链', immediate: true })
  void reopen($).catch((error: unknown) => $.ui.log(`CCpoint 没能恢复面板：${String(error)}`))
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
    // A phone reaches the session over the internet; the notes stay here.
    if (e.surface === 'mobile') {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>思维链只在电脑上显示</Text>
    }

    return drawPanel($, $.ui.resolve(e), e.surface, e.props)
  })
}
