import type { Elements, EngineInterface, On, RenderSurface } from 'claude-code'

import { parseChain } from '../lib/chain.ts'
import type { Step, StepMark } from '../lib/chain.ts'
import { excerpt, TURN_WORDS } from '../lib/record.ts'
import type { LastTurn } from '../lib/record.ts'
import { sessionKey } from './host.ts'
import { openOverview } from './overview.tsx'
import {
  currentPanel, fillStep, finishStep, pickStep, rememberClose, resetPanel, setEditing, typeInto,
} from './panel-state.ts'
import type { Panel } from './panel-state.ts'
import { loadRecord } from './storage.ts'
import { notePanel } from './tracking.ts'

export const PANEL_ID = 'ccpoint-chain'
const TITLE = '思维链'

type Kit = Pick<Elements['desktop'], 'Box' | 'Button' | 'Input' | 'Markdown' | 'Text'>

const SIGNS: Readonly<Record<StepMark, string>> = { none: '', current: '▶', done: '✓' }

let isExpanded = false

export async function openPanel($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANEL_ID, title: TITLE, focus: true })
  await notePanel($, await sessionKey($), true)
  $.ui.invalidate('ui.render')
}

function clockTime(at: number): string {
  const date = new Date(at)

  return [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':')
}

function drawEditor($: EngineInterface, kit: Kit, { doc }: Panel) {
  const { Box, Button, Input, Text } = kit

  return (
    <Box flexDirection="column" gap="sm">
      <Text bold>为什么做</Text>
      <Input
        key="why"
        rows={2}
        value={doc.why}
        placeholder="为什么开这个会话？想要什么结果？"
        onInput={value => typeInto($, 'why', value)}
        onSubmit={value => typeInto($, 'why', value)}
      />
      <Text bold>思维链</Text>
      <Input
        key="chain"
        rows={10}
        value={doc.chain}
        placeholder={'第一步做什么\n拿到结果后\n  如果……就……\n  否则……'}
        onInput={value => typeInto($, 'chain', value)}
        onSubmit={value => typeInto($, 'chain', value)}
      />
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
        <Text dimColor size="footnote">Shift+Enter 换行，自动保存</Text>
        <Button key="finish" variant="primary" onPress={() => setEditing($, false)}>完成编辑</Button>
      </Box>
    </Box>
  )
}

function drawStep($: EngineInterface, kit: Kit, surface: RenderSurface, step: Step) {
  const { Box, Button, Text } = kit
  const isCurrent = step.mark === 'current'

  return (
    <Box key={`row-${step.index}`} flexDirection="row" gap="sm">
      <Box width={2} flexShrink={0}>
        <Text bold={isCurrent} dimColor={!isCurrent}>{SIGNS[step.mark]}</Text>
      </Box>
      <Box flexDirection="column" flexGrow={1} gap="xs">
        <Button key={`step-${step.index}`} plain dimColor={step.mark === 'done'} onPress={() => pickStep($, step.index)}>
          {step.text === '' ? '（空）' : step.text}
        </Button>
        {step.notes.map(note => <Text dimColor>{note}</Text>)}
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

function drawChain($: EngineInterface, kit: Kit, surface: RenderSurface, { doc }: Panel) {
  const { Box, Button, Text } = kit
  const steps = parseChain(doc.chain)

  return (
    <Box flexDirection="column" gap="sm">
      <Text bold>为什么做</Text>
      <Text dimColor={doc.why.trim() === ''}>{doc.why.trim() === '' ? '（还没写）' : doc.why}</Text>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text bold>思维链</Text>
        <Button key="edit" onPress={() => setEditing($, true)}>编辑</Button>
      </Box>
      {steps.length === 0 ? <Text dimColor>（还没写）</Text> : steps.map(step => drawStep($, kit, surface, step))}
    </Box>
  )
}

function drawResult($: EngineInterface, kit: Kit, turn: LastTurn) {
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
        <Text bold>{`本轮结果 · ${clockTime(turn.endedAt)} · ${TURN_WORDS[turn.reason]}`}</Text>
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

async function drawPanel($: EngineInterface, kit: Kit, surface: RenderSurface) {
  const { Box, Button, Text } = kit
  const panel = await currentPanel($).catch((error: unknown) => {
    $.ui.log(`CCpoint 读不出思维链：${String(error)}`)

    return undefined
  })
  if (panel === undefined) {
    return <Text color="error">读不出这个会话的思维链文件。文件没有被改动，请检查 ~/.claude/ccpoint 的权限。</Text>
  }
  const record = await loadRecord($, panel.key).catch(() => undefined)

  return (
    <Box flexDirection="column" gap="md">
      {panel.saver.state() === 'failed' && drawSaveFailure(kit, panel)}
      {panel.isEditing ? drawEditor($, kit, panel) : drawChain($, kit, surface, panel)}
      {record?.lastTurn !== undefined && drawResult($, kit, record.lastTurn)}
      <Button key="overview" plain dimColor onPress={() => openOverview($)}>总览</Button>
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

    return drawPanel($, $.ui.resolve(e), e.surface)
  })
}
