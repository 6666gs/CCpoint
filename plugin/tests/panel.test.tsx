import { expect, test } from 'claude-code/testing'

import { newRecord } from '../lib/record.ts'
import { AUTO, CHAIN, KEY, world } from './memory-world.ts'

const START = { cwd: '/w/项目甲', surface: 'desktop', isInteractive: true } as const
const PANE = {
  plugin: 'ccpoint', component: 'Pane', requestId: 'ccpoint-chain', surface: 'desktop',
  props: {
    title: '思维链', isFocused: false, bodyColumns: 40, placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 }, view: {},
  },
} as const
const RAW = '✓ 先扫参数\n▶ 看效率\n  高于预期 → 做公差分析\n整理成图'
const fileOf = (why: string, chain: string) => `# 为什么做\n\n${why}\n\n# 思维链\n\n${chain}\n`
const written = (fields = {}) => JSON.stringify({ ...newRecord(KEY, '项目甲', 1), ...fields })
const chainIn = (raw: string | undefined) => raw?.split('# 思维链\n\n')[1]?.trimEnd()

test('空白会话打开就能写，写下就建记录', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Input', key: 'why' })).toBeDefined()
  await ui.input({ key: 'chain', text: '第一步\n第二步', kind: 'change' })
  await w.clock.settle()
  expect(w.text(CHAIN)).toBe(fileOf('', '第一步\n第二步'))
  expect(w.record().folder).toBe('项目甲')
  expect(w.record().followedUpAt).toBe(w.clock.now())
  await ui.input({ key: 'why', text: '确认方案', kind: 'change' })
  await w.clock.settle()
  expect(w.text(CHAIN)).toBe(fileOf('确认方案', '第一步\n第二步'))
  await ui.unmount()
})

test('只打空白不建记录', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'chain', text: '  \n', kind: 'change' })
  await w.clock.settle()
  expect(w.files.has(AUTO)).toBe(false)
  await ui.unmount()
})

test('在 Claude 运行时写下的，记录从“运行中”开始', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await $.session.state({ status: 'busy' })
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'chain', text: '一', kind: 'change' })
  await w.clock.settle()
  expect(w.record().status).toBe('busy')
  await ui.unmount()
})

test('打字过程中不重画，免得打断拼音', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written())
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await w.clock.settle()
  const before = w.asked.invalidations
  expect(before).toBeGreaterThan(0)
  await ui.input({ key: 'chain', text: '一', kind: 'change' })
  await ui.input({ key: 'chain', text: '一二', kind: 'change' })
  await w.clock.settle()
  expect(w.asked.invalidations).toBe(before)
  await ui.unmount()
})

test('写完后点一步设为当前，点完成不会自动跳到下一步', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'chain', text: '第一步\n第二步', kind: 'change' })
  await ui.press({ key: 'finish' })
  expect(await ui.find({ type: 'Input' })).toBe(undefined)
  await ui.press({ key: 'step-1' })
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('第一步\n▶ 第二步')
  await ui.press({ key: 'done' })
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('第一步\n✓ 第二步')
  expect(await ui.find({ key: 'done' })).toBe(undefined)
  await ui.unmount()
})

test('填进输入框：只追加，不发送；填不进去就复制', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'fill' })
  expect(w.asked.fills.map(f => [f.text, f.mode])).toEqual([['看效率\n高于预期 → 做公差分析', 'append']])
  expect(w.asked.submits).toBe(0)
  w.control.isFilled = false
  await ui.press({ key: 'fill' })
  expect(w.asked.copies).toEqual(['看效率\n高于预期 → 做公差分析'])
  expect(w.asked.toasts).toEqual(['已复制，请粘贴到输入框'])
  w.control.isCopied = false
  await ui.press({ key: 'fill' })
  expect(w.asked.toasts.length).toBe(2)
  await ui.unmount()
})

test('显示本轮结果，可以展开看全文', async ($, on) => {
  const w = world(on)
  const answer = '长'.repeat(400)
  w.put(CHAIN, fileOf('理由', RAW))
  w.put(AUTO, written({ lastTurn: { answer, reason: 'answer', endedAt: 1000 } }))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /^本轮结果 · \d\d:\d\d · 本轮已结束$/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^长+…$/ }))?.text.length).toBe(301)
  await ui.press({ key: 'expand' })
  expect(await ui.find({ type: 'Text', text: /^长+…$/ })).toBe(undefined)
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  await ui.unmount()
})

test('被中断和出错时如实说明', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  for (const [reason, word] of [['aborted', /被中断/], ['error', /出错/], ['refusal', /出错/]] as const) {
    w.put(AUTO, written({ lastTurn: { answer: '', reason, endedAt: 1000 } }))
    const ui = await $.ui.mount(PANE)
    expect(await ui.find({ type: 'Text', text: word })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /本轮已结束/ })).toBe(undefined)
    await ui.unmount()
  }
})

test('没存上时说明白，文字还在，可以重试', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  w.control.isWriteBroken = true
  await ui.input({ key: 'chain', text: '重要', kind: 'change' })
  await w.clock.settle(); await ui.redraw()
  expect(await ui.find({ type: 'Text', text: /没有保存成功/ })).toBeDefined()
  expect((await ui.find({ key: 'chain' }))?.props['value']).toBe('重要')
  await ui.press({ key: 'finish' })
  expect(await ui.find({ key: 'step-0' })).toBeDefined()
  w.control.isWriteBroken = false
  await ui.press({ key: 'retry' })
  await w.clock.settle(); await ui.redraw()
  expect(chainIn(w.text(CHAIN))).toBe('重要')
  expect(await ui.find({ type: 'Text', text: /没有保存成功/ })).toBe(undefined)
  await ui.unmount()
})

test('不在编辑时，别处改了文件会显示新内容', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', '旧的'))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  w.put(CHAIN, fileOf('理由', '新的'))
  await ui.redraw()
  expect((await ui.find({ key: 'step-0' }))?.text).toBe('新的')
  await ui.unmount()
})

test('读不出文件时说明白，不让人从空白开始覆盖', async ($, on) => {
  const w = world(on)
  w.control.isReadBroken = true
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /读不出/ })).toBeDefined()
  expect(await ui.find({ type: 'Input' })).toBe(undefined)
  await ui.unmount()
})

test('/chain 打开面板；写过的会话回来时自动打开', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await w.clock.settle()
  expect(w.asked.opened).toEqual([])
  await $.command.run({ command: 'chain', args: '' } as never)
  expect(w.asked.opened).toEqual(['ccpoint-chain'])
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  await w.clock.settle()
  expect(w.asked.opened).toEqual(['ccpoint-chain', 'ccpoint-chain'])
})

test('上次手动关掉的，回来时不自动打开', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written({ isPaneOpen: false })); w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  await w.clock.settle()
  expect(w.asked.opened).toEqual([])
  await $.command.run({ command: 'chain', args: '' } as never)
  await w.clock.settle()
  expect(w.record().isPaneOpen).toBe(true)
})

test('手机上不显示内容', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written()); w.put(CHAIN, fileOf('私密', RAW))
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
  expect(await ui.find({ type: 'Text', text: /私密/ })).toBe(undefined)
  await ui.unmount()
})
