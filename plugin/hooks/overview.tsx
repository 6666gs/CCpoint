import type { Elements, EngineInterface, On, Timer } from 'claude-code'

import { currentStep } from '../lib/chain.ts'
import {
  describeState, displayName, excerpt, firstLine, GROUPS, groupOf, sortForOverview,
} from '../lib/record.ts'
import type { AutoRecord, Group } from '../lib/record.ts'
import { openSession, sessionKey } from './host.ts'
import { OVERVIEW_ID, PANEL_ID } from './panes.ts'
import { listRecords, loadDocument, updateRecord } from './storage.ts'
import { noteFollowUp } from './tracking.ts'

const REFRESH_MS = 10_000
// The rest is one press away in the overview.
const OTHERS_SHOWN = 6
const LINE_LENGTH = 80

const GROUP_TITLES: Readonly<Record<Group, string>> = {
  waiting: '等你处理',
  followUp: '待跟进',
  busy: '运行中',
  other: '其他',
}

type Kit = Pick<Elements['desktop'], 'Box' | 'Button' | 'Text'>
type Row = {
  readonly key: string
  readonly group: Group
  readonly name: string
  readonly why: string
  readonly step: string
  readonly state: string
  readonly isHere: boolean
  readonly isDraft: boolean
}
type Overview = { readonly rows: readonly Row[]; readonly unreadable: number }

let refresh: Timer | undefined

// Other sessions write their own records, so what is drawn of them goes stale
// by itself: while either pane is open, it is drawn again every ten seconds.
async function refreshIfOpen($: EngineInterface): Promise<void> {
  if ((await $.ui.panes()).some(pane => pane.id === OVERVIEW_ID || pane.id === PANEL_ID)) {
    $.ui.invalidate('ui.render')
  }
}

export async function openOverview($: EngineInterface): Promise<void> {
  await $.ui.open({ id: OVERVIEW_ID, title: '总览', placement: 'full', focus: true, closeOnEscape: true })
}

async function rowOf($: EngineInterface, record: AutoRecord, here: string, now: number): Promise<Row> {
  const { why, chain } = await loadDocument($, record.key).then(
    loaded => loaded.doc,
    () => ({ why: '（读不出这个会话的思维链文件）', chain: '' }),
  )
  const step = currentStep(chain)

  return {
    key: record.key,
    group: groupOf(record, now),
    name: displayName(record, why),
    why: excerpt(firstLine(why), LINE_LENGTH),
    step: step === undefined ? '' : `▶ ${excerpt(step.text, LINE_LENGTH)}`,
    state: describeState(record, now),
    isHere: record.key === here,
    isDraft: record.isDraft === true,
  }
}

async function loadOverview($: EngineInterface): Promise<Overview> {
  const [here, now, { records, unreadable }] = await Promise.all([
    sessionKey($),
    $.clock.now(),
    listRecords($),
  ])
  const rows = await Promise.all(sortForOverview(records, now).map(record => rowOf($, record, here, now)))

  return { rows, unreadable }
}

async function followRow($: EngineInterface, key: string): Promise<void> {
  await noteFollowUp($, key)
  $.ui.invalidate('ui.render')
}

async function removeRow($: EngineInterface, key: string): Promise<void> {
  await updateRecord($, key, record => ({ ...record, isRemoved: true }))
  $.ui.invalidate('ui.render')
}

// The overview covers the whole window, so it steps aside with the jump:
// coming back here later should show the conversation.
async function jumpTo($: EngineInterface, key: string): Promise<void> {
  await openSession($, key)
  await $.ui.close({ id: OVERVIEW_ID })
}

function drawRow($: EngineInterface, kit: Kit, row: Row) {
  const { Box, Button, Text } = kit

  return (
    <Box key={`row-${row.key}`} flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Text weight="medium" wrap="truncate-end">{row.name}</Text>
        {row.step !== '' && <Text wrap="truncate-end">{row.step}</Text>}
        {row.why !== '' && <Text dimColor wrap="truncate-end">{`为什么：${row.why}`}</Text>}
        <Text dimColor size="footnote">{row.state}</Text>
      </Box>
      <Box flexDirection="row" flexShrink={0} alignItems="center" gap="sm">
        {row.group === 'followUp' && (
          <Button key={`followed-${row.key}`} onPress={() => followRow($, row.key)}>已跟进</Button>
        )}
        <Button key={`remove-${row.key}`} plain dimColor onPress={() => removeRow($, row.key)}>移出总览</Button>
        {row.isHere && <Text dimColor>当前会话</Text>}
        {!row.isHere && !row.isDraft && (
          <Button key={`open-${row.key}`} variant="primary" onPress={() => jumpTo($, row.key)}>打开会话</Button>
        )}
      </Box>
    </Box>
  )
}

function drawGroup($: EngineInterface, kit: Kit, group: Group, rows: readonly Row[]) {
  const { Box, Text } = kit

  return (
    <Box key={`group-${group}`} flexDirection="column" gap="sm">
      <Text bold>{GROUP_TITLES[group]}</Text>
      {rows.map(row => drawRow($, kit, row))}
    </Box>
  )
}

function drawOverview($: EngineInterface, kit: Kit, { rows, unreadable }: Overview) {
  const { Box, Text } = kit
  const groups = GROUPS.map(group => ({ group, rows: rows.filter(row => row.group === group) }))

  return (
    <Box flexDirection="column" gap="lg" padding="md">
      {rows.length === 0 && <Text dimColor>还没有写过思维链。在任意会话里输入 /chain 开始。</Text>}
      {groups.map(({ group, rows: own }) => own.length > 0 && drawGroup($, kit, group, own))}
      {unreadable > 0 && <Text dimColor>{`有 ${unreadable} 个会话的记录读不出来`}</Text>}
    </Box>
  )
}

// What each other session is doing, at the foot of a session's own panel.
function othersLine({ group, state }: Row): string {
  if (group === 'followUp') {
    return `${GROUP_TITLES.followUp} · ${state}`
  }

  return group === 'other' ? state : GROUP_TITLES[group]
}

function drawOther($: EngineInterface, kit: Kit, row: Row) {
  const { Box, Button, Text } = kit

  return (
    <Box key={`other-row-${row.key}`} flexDirection="column">
      <Button key={`other-${row.key}`} plain onPress={() => openSession($, row.key)}>{row.name}</Button>
      <Text bold={row.group === 'waiting' || row.group === 'followUp'} dimColor size="footnote">{othersLine(row)}</Text>
      {row.step !== '' && <Text dimColor size="footnote" wrap="truncate-end">{row.step}</Text>}
    </Box>
  )
}

export async function drawOthers($: EngineInterface, kit: Kit) {
  const { Box, Button, Text } = kit
  const { rows } = await loadOverview($)
  const others = rows.filter(row => !row.isHere && !row.isDraft)
  const hidden = others.length - OTHERS_SHOWN

  return (
    <Box flexDirection="column" gap="sm">
      {others.length > 0 && <Text bold>其他会话</Text>}
      {others.slice(0, OTHERS_SHOWN).map(row => drawOther($, kit, row))}
      <Button key="overview" plain dimColor onPress={() => openOverview($)}>
        {hidden > 0 ? `总览（还有 ${hidden} 个）` : '总览'}
      </Button>
    </Box>
  )
}

export async function startOverview($: EngineInterface): Promise<void> {
  refresh?.cancel()
  refresh = $.clock.every(REFRESH_MS, () => void refreshIfOpen($))
  await $.command.register({ name: 'chains', description: '总览所有写过思维链的会话', immediate: true })
}

export function registerOverview(on: On): void {
  on('command.run', { command: 'chains' }, async $ => {
    await openOverview($)

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: OVERVIEW_ID }, async ($, e) => {
    if (e.surface === 'mobile') {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>思维链只在电脑上显示</Text>
    }

    return drawOverview($, $.ui.resolve(e), await loadOverview($))
  })
}
