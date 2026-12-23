import { expect, test } from 'claude-code/testing'

import { newRecord } from '../lib/record.ts'
import { KEY, world } from './memory-world.ts'
import type { World } from './memory-world.ts'

const NOW = 100_000_000
const MINUTE = 60_000
const START = { cwd: '/w/项目甲', surface: 'desktop', isInteractive: true } as const
const PANE = {
  plugin: 'ccpoint', component: 'Pane', requestId: 'ccpoint-overview', surface: 'desktop',
  props: {
    title: '总览', isFocused: true, bodyColumns: 120, placement: 'full',
    scroll: { offset: 0, bodyRows: 40 }, view: {},
  },
} as const
const chainPath = (key: string) => `/h/.claude/ccpoint/chains/${key}.md`

function session(w: World, key: string, fields = {}, chain = '一\n▶ 看效率\n三') {
  w.put(`/h/.claude/ccpoint/auto/${key}.json`, JSON.stringify({ ...newRecord(key, '夹', NOW), title: `会话${key}`, ...fields }))
  w.put(chainPath(key), `# 为什么做\n\n理由${key}\n第二行\n\n# 思维链\n\n${chain}\n`)
}

const turn = { answer: '好了', reason: 'answer', endedAt: NOW - 12 * MINUTE }

function four(w: World) {
  session(w, 'local_d')
  session(w, 'local_c', { status: 'busy' })
  session(w, 'local_b', { lastTurn: turn })
  session(w, 'local_a', { status: 'waiting' })
}

test('按处理顺序分四组，显示步骤、理由和状态', async ($, on) => {
  const w = world(on, { now: NOW })
  four(w)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  const headings = await ui.findAll({ type: 'Text', text: /^(等你处理|待跟进|运行中|其他)$/ })
  expect(headings.map(found => found.text)).toEqual(['等你处理', '待跟进', '运行中', '其他'])
  const names = await ui.findAll({ type: 'Text', text: /^会话local_/ })
  expect(names.map(found => found.text)).toEqual(['会话local_a', '会话local_b', '会话local_c', '会话local_d'])
  expect(await ui.find({ type: 'Text', text: '▶ 看效率' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '为什么：理由local_b' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '本轮已结束 · 12 分钟前' })).toBeDefined()
  await ui.unmount()
})

test('没有会话的组不显示；没动静的会话写明状态未知', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, 'local_c', { status: 'busy', statusAt: 1, heartbeatAt: 1 })
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '运行中' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: '待跟进' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '状态未知' })).toBeDefined()
  await ui.unmount()
})

test('点“已跟进”移到其他；只有待跟进的有这个按钮', async ($, on) => {
  const w = world(on, { now: NOW })
  four(w)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ key: 'followed-local_c' })).toBe(undefined)
  await ui.press({ key: 'followed-local_b' })
  await w.clock.settle(); await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '待跟进' })).toBe(undefined)
  expect(w.record('local_b').followedUpAt).toBe(NOW)
  await ui.unmount()
})

test('移出总览：不再显示，思维链还在；再改思维链就回来', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: `remove-${KEY}` })
  await w.clock.settle(); await ui.redraw()
  expect(await ui.find({ key: `remove-${KEY}` })).toBe(undefined)
  expect(w.text(chainPath(KEY))).toContain('看效率')
  const panel = await $.ui.mount({ ...PANE, requestId: 'ccpoint-chain' })
  await panel.press({ key: 'step-2' })
  await w.clock.settle(); await ui.redraw()
  expect(await ui.find({ key: `remove-${KEY}` })).toBeDefined()
  await panel.unmount(); await ui.unmount()
})

test('打开会话：跳到对应的那一个', async ($, on) => {
  const w = world(on, { now: NOW })
  four(w)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'open-local_b' })
  expect(w.asked.runs).toEqual([['open', 'claude://claude.ai/epitaxy/local_b']])
  await ui.unmount()
})

test('当前会话写明“当前会话”，不跳转', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '当前会话' })).toBeDefined()
  expect(await ui.find({ key: `open-${KEY}` })).toBe(undefined)
  await ui.unmount()
})

test('有一个记录坏了：其他照常显示，并说明', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, 'local_b')
  w.put('/h/.claude/ccpoint/auto/local_x.json', '{坏的')
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '会话local_b' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '有 1 个会话的记录读不出来' })).toBeDefined()
  await ui.unmount()
})

test('还没有任何会话时，告诉你怎么开始', async ($, on) => {
  world(on, { now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '还没有写过思维链。在任意会话里输入 /chain 开始。' })).toBeDefined()
  await ui.unmount()
})

test('/chains 打开总览，开着时每 10 秒刷新，关掉后停止', async ($, on) => {
  const w = world(on, { now: NOW })
  await $.session.start(START)
  await w.clock.settle()
  await $.command.run({ command: 'chains', args: '' } as never)
  expect(w.asked.opened).toEqual(['ccpoint-overview'])
  w.control.panes = ['ccpoint-overview']
  const before = w.asked.invalidations
  await w.clock.advance(10_000)
  expect(w.asked.invalidations).toBe(before + 1)
  w.control.panes = []
  await w.clock.advance(60_000)
  expect(w.asked.invalidations).toBe(before + 1)
})

test('从面板也能打开总览', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  await $.session.start(START)
  await w.clock.settle()
  const ui = await $.ui.mount({ ...PANE, requestId: 'ccpoint-chain' })
  await ui.press({ key: 'overview' })
  expect(w.asked.opened).toContain('ccpoint-overview')
  await ui.unmount()
})

test('没发出去的草稿：写明情况，不给会跳空的按钮', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, 'local_b', { isDraft: true, title: undefined })
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '还没发出第一条消息' })).toBeDefined()
  expect(await ui.find({ key: 'open-local_b' })).toBe(undefined)
  expect(await ui.find({ key: 'remove-local_b' })).toBeDefined()
  await ui.unmount()
})

const PANEL = { ...PANE, requestId: 'ccpoint-chain', props: { ...PANE.props, title: '思维链', placement: 'dock' } } as const

test('面板下方列出其他会话，按处理顺序，点一下就跳过去', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  four(w)
  await $.session.start(START)
  const ui = await $.ui.mount(PANEL)
  const names = await ui.findAll({ type: 'Button', text: /^会话local_/ })
  expect(names.map(found => found.text)).toEqual(['会话local_a', '会话local_b', '会话local_c', '会话local_d'])
  expect(await ui.find({ type: 'Text', text: '待跟进 · 本轮已结束 · 12 分钟前' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '运行中' })).toBeDefined()
  await ui.press({ key: 'other-local_b' })
  expect(w.asked.runs).toEqual([['open', 'claude://claude.ai/epitaxy/local_b']])
  await ui.unmount()
})

test('面板下方最多列 6 个，其余的到总览里看；没发出去的草稿不列', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) session(w, `local_c${n}`)
  session(w, 'local_e', { isDraft: true, status: 'idle' })
  await $.session.start(START)
  const ui = await $.ui.mount(PANEL)
  expect((await ui.findAll({ type: 'Button', text: /^会话local_/ })).length).toBe(6)
  expect(await ui.find({ key: 'other-local_e' })).toBe(undefined)
  expect((await ui.find({ key: 'overview' }))?.text).toBe('总览（还有 2 个）')
  await ui.unmount()
})

test('没有其他会话时，只留总览按钮', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  await $.session.start(START)
  const ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Text', text: '其他会话' })).toBe(undefined)
  expect((await ui.find({ key: 'overview' }))?.text).toBe('总览')
  await ui.unmount()
})

test('面板开着时，其他会话的情况每 10 秒更新一次', async ($, on) => {
  const w = world(on, { now: NOW })
  session(w, KEY)
  await $.session.start(START)
  await w.clock.settle()
  w.control.panes = ['ccpoint-chain']
  const before = w.asked.invalidations
  await w.clock.advance(20_000)
  expect(w.asked.invalidations).toBe(before + 2)
})
