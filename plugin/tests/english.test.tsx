import { expect, test } from 'claude-code/testing'

import { newRecord } from '../lib/record.ts'
import { AUTO, BOARD, CHAIN, KEY, LANGUAGE, WINDOW, world } from './memory-world.ts'
import type { World } from './memory-world.ts'

const NOW = 100_000_000
const MINUTE = 60_000
const HAN = /\p{Script=Han}/u
const ENGLISH = '(\n    "en-US",\n    "fr-FR"\n)'
const START = { cwd: '/w/site', surface: 'desktop', isInteractive: true } as const
const pane = (requestId: string, placement: 'dock' | 'full') => ({
  plugin: 'ccpoint', component: 'Pane', requestId, surface: 'desktop',
  props: { title: '', isFocused: false, bodyColumns: 80, placement, scroll: { offset: 0, bodyRows: 40 }, view: {} },
}) as const
const PANEL = pane('ccpoint-chain', 'dock')
const OVERVIEW = pane('ccpoint-overview', 'full')
const BAND = {
  plugin: 'ccpoint', component: 'AbovePrompt', surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 80, scroll: { offset: 0, bodyRows: 5 }, view: {} },
} as never
const fileOf = (why: string, chain: string) => `# Why\n\n${why}\n\n# Steps\n\n${chain}\n`
const turn = { answer: 'All good', reason: 'answer', endedAt: NOW - 12 * MINUTE }

function session(w: World, key: string, fields = {}, chain = 'one\n▶ measure\n  if better, go on\nthree') {
  w.put(`/h/.claude/ccpoint/auto/${key}.json`, JSON.stringify({ ...newRecord(key, 'site', NOW), title: key, ...fields }))
  w.put(`/h/.claude/ccpoint/chains/${key}.md`, fileOf(`reason ${key}`, chain))
}

type Query = { readonly type?: 'Input'; readonly text?: RegExp }
type Ui = { readonly findAll: (query: Query) => Promise<readonly { readonly text: string; readonly props: object }[]> }

// Everything drawn, fields and their hints included.
async function shown(ui: Ui): Promise<string> {
  const found = await ui.findAll({ text: /[\s\S]*/u })
  const fields = await ui.findAll({ type: 'Input' })

  return [...found.map(one => one.text), ...fields.map(one => JSON.stringify(one.props))].join('\n')
}

test('英文系统：三处界面、命令说明、标题里都没有中文', async ($, on) => {
  const w = world(on, { now: NOW, languages: ENGLISH, meta: { title: 'mine' } })
  session(w, KEY, { lastTurn: turn })
  session(w, 'local_b', { status: 'waiting' })
  session(w, 'local_c', { status: 'busy' })
  session(w, 'local_d', { lastTurn: { ...turn, reason: 'aborted' }, followedUpAt: NOW })
  await $.session.start(START)
  for (const at of [BAND, PANEL]) {
    const ui = await $.ui.mount(at)
    expect(await shown(ui)).not.toMatch(HAN)
    await ui.unmount()
  }
  const panel = await $.ui.mount(PANEL)
  expect(await shown(panel)).toContain('Step 2 of 3')
  await panel.press({ key: 'add' })
  expect(await shown(panel)).not.toMatch(HAN)
  await panel.press({ key: 'cancel-add' })
  await panel.press({ key: 'edit' })
  expect(await shown(panel)).toContain('Finish editing')
  expect(await shown(panel)).not.toMatch(HAN)
  await panel.unmount()
  const overview = await $.ui.mount(OVERVIEW)
  const headings = await overview.findAll({ type: 'Text', text: /^(Needs you|To follow up|Running|Other)$/ })
  expect(headings.map(found => found.text)).toEqual(['Needs you', 'To follow up', 'Running', 'Other'])
  expect((await shown(overview)).replaceAll('中文', '')).not.toMatch(HAN)
  await overview.unmount()
  await $.command.run({ command: 'chain', args: '' } as never)
  expect([...new Set(w.asked.titles)]).toEqual(['Chain'])
  expect(w.asked.commands).toEqual({
    chain: 'Open this session’s chain', chains: 'See every session that has a chain',
  })
})

test('英文界面写下的文件用英文标题', async ($, on) => {
  const w = world(on, { languages: ENGLISH })
  await $.session.start(START)
  const ui = await $.ui.mount(PANEL)
  await ui.input({ key: 'chain', text: 'first\nsecond', kind: 'change' })
  await w.clock.settle()
  expect(w.text(CHAIN)).toBe(fileOf('', 'first\nsecond'))
  await ui.unmount()
})

test('在总览里切换语言：立刻变，记得住，已有的思维链照样读得出', async ($, on) => {
  const w = world(on, { now: NOW })
  w.put(AUTO, JSON.stringify({ ...newRecord(KEY, '夹', NOW), title: '题' }))
  w.put(CHAIN, '# 为什么做\n\n理由\n\n# 思维链\n\n▶ 看效率\n')
  await $.session.start(START)
  const ui = await $.ui.mount(OVERVIEW)
  expect((await ui.find({ key: 'language' }))?.text).toBe('English')
  await ui.press({ key: 'language' })
  expect((await ui.find({ key: 'language' }))?.text).toBe('中文')
  expect(await ui.find({ type: 'Text', text: 'Why: 理由' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '▶ 看效率' })).toBeDefined()
  expect(w.text(LANGUAGE)).toBe('{"language":"en"}')
  await ui.unmount()
  await $.session.start(START)
  const again = await $.ui.mount(OVERVIEW)
  expect((await again.find({ key: 'language' }))?.text).toBe('中文')
  await again.unmount()
})

// Each alone, with nothing else drawn: one place that looks would hide another
// that does not.
for (const [name, at, text] of [
  ['面板', PANEL, 'Latest result'], ['总览', OVERVIEW, 'To follow up'], ['输入框上方', BAND, '+ Write a chain'],
] as const) {
  test(`在别处改了语言，${name}自己跟着变`, async ($, on) => {
    const w = world(on, { now: NOW })
    if (at !== BAND) session(w, KEY, { lastTurn: turn })
    await $.session.start(START)
    w.put(LANGUAGE, '{"language":"en"}')
    const ui = await $.ui.mount(at)
    expect((await ui.findAll({ text: /[\s\S]*/u })).map(found => found.text)).toContain(text)
    await ui.unmount()
  })
}

test('在总控窗口里改了语言，什么都没画，看板也跟着变', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY, { lastTurn: turn })
  w.control.meta = { sessionId: KEY, title: 'mine', cwd: '/w/site', state: 'idle', isRunning: false, lastActivityAt: new Date(NOW).toISOString() }
  w.control.sessions = []
  await $.session.start(START)
  w.put(LANGUAGE, '{"language":"en"}')
  w.put(WINDOW, JSON.stringify({ seenAt: NOW, followed: {} }))
  await w.clock.advance(7_000)
  await w.clock.settle()
  expect(w.board().rows.map((row: { state: string }) => row.state)).toEqual(['Turn ended'])
  expect(w.text(BOARD)).not.toMatch(HAN)
})

test('换语言时，开着的面板标题一起换；没开的不会被打开', async ($, on) => {
  const w = world(on, { now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(OVERVIEW)
  w.control.panes = ['ccpoint-overview']
  await ui.press({ key: 'language' })
  expect(w.asked.titles).toEqual(['Overview'])
  w.control.panes = ['ccpoint-chain', 'ccpoint-overview', 'someone-elses']
  await ui.press({ key: 'language' })
  expect(w.asked.titles).toEqual(['Overview', '思维链', '总览'])
  await ui.unmount()
})

test('在别的会话里换了语言，这边开着的面板标题十秒内也换，只换一次', async ($, on) => {
  const w = world(on, { now: NOW })
  await $.session.start(START)
  w.control.panes = ['ccpoint-chain']
  await w.clock.advance(10_000)
  expect(w.asked.titles).toEqual([])
  w.put(LANGUAGE, '{"language":"en"}')
  await w.clock.advance(30_000)
  await w.clock.settle()
  expect(w.asked.titles).toEqual(['Chain'])
})
