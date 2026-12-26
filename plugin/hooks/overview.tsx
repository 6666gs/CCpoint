import type { Elements, EngineInterface, On, Timer } from 'claude-code'

import { currentStep } from '../lib/chain.ts'
import {
  describeState, displayName, excerpt, firstLine, GROUPS, groupOf, sortForOverview,
} from '../lib/record.ts'
import type { AutoRecord, Group } from '../lib/record.ts'
import { otherLanguage } from '../lib/language.ts'
import type { Language } from '../lib/language.ts'
import { openSession, sessionKey } from './host.ts'
import { chooseLanguage, refreshLanguage } from './language.ts'
import { OVERVIEW_ID, PANEL_ID } from './panes.ts'
import { listRecords, loadDocument, updateRecord } from './storage.ts'
import { noteFollowUp } from './tracking.ts'
import { language, words } from './words.ts'

const REFRESH_MS = 10_000
// The rest is one press away in the overview.
const OTHERS_SHOWN = 6
const LINE_LENGTH = 80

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
// The language the open panes were last given their titles in.
let titledIn: Language | undefined

// Other sessions write their own records, so what is drawn of them goes stale
// by itself: while either pane is open, it is drawn again every ten seconds.
async function refreshIfOpen($: EngineInterface): Promise<void> {
  if ((await $.ui.panes()).some(pane => pane.id === OVERVIEW_ID || pane.id === PANEL_ID)) {
    await refreshLanguage($)
    await retitle($)
    $.ui.invalidate('ui.render')
  }
}

// The app draws a pane's title, not the plugin: opening a pane that is open
// hands it a new one, and does nothing else.
async function retitle($: EngineInterface): Promise<void> {
  if (titledIn === language()) {
    return
  }
  titledIn = language()
  const titles: Readonly<Record<string, string | undefined>> = { [PANEL_ID]: words().chain, [OVERVIEW_ID]: words().overview }
  for (const { id } of await $.ui.panes()) {
    const title = titles[id]
    if (title !== undefined) {
      await $.ui.open({ id, title })
    }
  }
}

export async function openOverview($: EngineInterface): Promise<void> {
  await $.ui.open({ id: OVERVIEW_ID, title: words().overview, placement: 'full', focus: true, closeOnEscape: true })
}

async function rowOf($: EngineInterface, record: AutoRecord, here: string, now: number): Promise<Row> {
  const { why, chain } = await loadDocument($, record.key).then(
    loaded => loaded.doc,
    () => ({ why: words().thisChainUnreadable, chain: '' }),
  )
  const step = currentStep(chain)

  return {
    key: record.key,
    group: groupOf(record, now),
    name: displayName(record, why),
    why: excerpt(firstLine(why), LINE_LENGTH),
    step: step === undefined ? '' : `▶ ${excerpt(step.text, LINE_LENGTH)}`,
    state: describeState(record, now, words()),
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

async function switchLanguage($: EngineInterface): Promise<void> {
  await chooseLanguage($, otherLanguage(language()))
  await retitle($)
}

function drawRow($: EngineInterface, kit: Kit, row: Row) {
  const { Box, Button, Text } = kit

  return (
    <Box key={`row-${row.key}`} flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Text weight="medium" wrap="truncate-end">{row.name}</Text>
        {row.step !== '' && <Text wrap="truncate-end">{row.step}</Text>}
        {row.why !== '' && <Text dimColor wrap="truncate-end">{`${words().whyIs}${row.why}`}</Text>}
        <Text dimColor size="footnote">{row.state}</Text>
      </Box>
      <Box flexDirection="row" flexShrink={0} alignItems="center" gap="sm">
        {row.group === 'followUp' && (
          <Button key={`followed-${row.key}`} onPress={() => followRow($, row.key)}>{words().followedUp}</Button>
        )}
        <Button key={`remove-${row.key}`} plain dimColor onPress={() => removeRow($, row.key)}>{words().remove}</Button>
        {row.isHere && <Text dimColor>{words().thisSession}</Text>}
        {!row.isHere && !row.isDraft && (
          <Button key={`open-${row.key}`} variant="primary" onPress={() => jumpTo($, row.key)}>{words().openSession}</Button>
        )}
      </Box>
    </Box>
  )
}

function drawGroup($: EngineInterface, kit: Kit, group: Group, rows: readonly Row[]) {
  const { Box, Text } = kit

  return (
    <Box key={`group-${group}`} flexDirection="column" gap="sm">
      <Text bold>{words().groups[group]}</Text>
      {rows.map(row => drawRow($, kit, row))}
    </Box>
  )
}

function drawOverview($: EngineInterface, kit: Kit, { rows, unreadable }: Overview) {
  const { Box, Button, Text } = kit
  const groups = GROUPS.map(group => ({ group, rows: rows.filter(row => row.group === group) }))

  return (
    <Box flexDirection="column" gap="lg" padding="md">
      {rows.length === 0 && <Text dimColor>{words().nothingYet}</Text>}
      {groups.map(({ group, rows: own }) => own.length > 0 && drawGroup($, kit, group, own))}
      {unreadable > 0 && <Text dimColor>{words().unreadable(unreadable)}</Text>}
      <Box flexDirection="row">
        <Button key="language" plain dimColor onPress={() => switchLanguage($)}>{words().otherLanguage}</Button>
      </Box>
    </Box>
  )
}

// What each other session is doing, at the foot of a session's own panel.
function othersLine({ group, state }: Row): string {
  if (group === 'followUp') {
    return `${words().groups.followUp} · ${state}`
  }

  return group === 'other' ? state : words().groups[group]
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
      {others.length > 0 && <Text bold>{words().otherSessions}</Text>}
      {others.slice(0, OTHERS_SHOWN).map(row => drawOther($, kit, row))}
      <Button key="overview" plain dimColor onPress={() => openOverview($)}>
        {hidden > 0 ? words().moreSessions(hidden) : words().overview}
      </Button>
    </Box>
  )
}

export async function startOverview($: EngineInterface): Promise<void> {
  titledIn = language()
  refresh?.cancel()
  refresh = $.clock.every(REFRESH_MS, () => void refreshIfOpen($))
  await $.command.register({ name: 'chains', description: words().chainsCommand, immediate: true })
}

export function registerOverview(on: On): void {
  on('command.run', { command: 'chains' }, async $ => {
    await openOverview($)

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: OVERVIEW_ID }, async ($, e) => {
    await refreshLanguage($)
    if (e.surface === 'mobile') {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>{words().onlyOnComputer}</Text>
    }

    return drawOverview($, $.ui.resolve(e), await loadOverview($))
  })
}
