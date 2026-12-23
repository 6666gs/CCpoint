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
const TYPING = { ...PANE, props: { ...PANE.props, isFocused: true } } as const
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

test('光标在面板里时，刷新不改文本框的内容，免得冲掉刚选定的词', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(TYPING)
  const drawn = async () => (await ui.find({ key: 'chain' }))?.props['value']
  await ui.input({ key: 'chain', text: '先扫参数', kind: 'change' })
  await $.turn.complete({ answer: '好了', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
  await w.clock.settle(); await ui.redraw()
  expect(await drawn()).toBe('')
  await ui.input({ key: 'chain', text: '先扫参数，看效率', kind: 'change' })
  await ui.redraw()
  expect(await drawn()).toBe('')
  expect(chainIn(w.text(CHAIN))).toBe('先扫参数，看效率')
  await ui.redraw({ ...PANE.props, isFocused: false })
  expect(await drawn()).toBe('先扫参数，看效率')
  await ui.unmount()
})

test('打字和报平安都不刷新画面', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written())
  await $.session.start(START)
  const ui = await $.ui.mount(TYPING)
  await $.session.state({ status: 'busy' })
  await w.clock.settle()
  const before = w.asked.invalidations
  await ui.input({ key: 'chain', text: '一', kind: 'change' })
  await ui.input({ key: 'chain', text: '一二', kind: 'change' })
  await w.clock.advance(120_000)
  expect(w.asked.invalidations).toBe(before)
  await ui.unmount()
})

test('一下子少了很多字：留下上一版', async ($, on) => {
  const w = world(on)
  const long = '这是一段写了很久的思维链，不能因为一次误操作就没了'
  await $.session.start(START)
  const ui = await $.ui.mount(TYPING)
  await ui.input({ key: 'chain', text: long, kind: 'change' })
  await ui.input({ key: 'chain', text: long.slice(0, -1), kind: 'change' })
  await w.clock.settle()
  const previous = `/h/.claude/ccpoint/chains/${KEY}.上一版.md`
  expect(w.files.has(previous)).toBe(false)
  await ui.input({ key: 'chain', text: '再', kind: 'change' })
  await w.clock.settle()
  expect(chainIn(w.text(previous))).toBe(long.slice(0, -1))
  expect(chainIn(w.text(CHAIN))).toBe('再')
  await ui.unmount()
})

test('没改内容就点“完成编辑”，不算跟进；改了才算', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'edit' })
  await ui.input({ key: 'chain', text: RAW, kind: 'submit' })
  await w.clock.settle()
  expect(w.record().followedUpAt).toBe(undefined)
  await ui.press({ key: 'edit' })
  await ui.input({ key: 'why', text: '新理由', kind: 'change' })
  const first = w.clock.now()
  await w.clock.advance(5000)
  await ui.input({ key: 'chain', text: RAW, kind: 'submit' })
  await w.clock.settle()
  expect(w.record().followedUpAt).toBe(first)
  await ui.unmount()
})

test('查标题一直没回应，“完成编辑”和 /chain 照样能用', async ($, on) => {
  const w = world(on)
  w.control.isMetaStuck = true
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'chain', text: '一', kind: 'change' })
  await ui.input({ key: 'chain', text: '一', kind: 'submit' })
  expect(await ui.find({ key: 'step-0' })).toBeDefined()
  await $.command.run({ command: 'chain', args: '' } as never)
  expect(w.asked.opened).toEqual(['ccpoint-chain'])
  await w.clock.settle()
  expect(w.record().key).toBe(KEY)
  await ui.unmount()
})

test('在思维链里提交就是完成编辑；在“为什么做”里提交还留在编辑界面', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'why', text: '甲', kind: 'submit' })
  await w.clock.settle()
  expect(await ui.find({ key: 'chain' })).toBeDefined()
  await ui.input({ key: 'chain', text: '一', kind: 'submit' })
  expect(await ui.find({ type: 'Input' })).toBe(undefined)
  await w.clock.settle()
  expect(w.text(CHAIN)).toBe(fileOf('甲', '▶ 一'))
  await ui.unmount()
})

test('会话结束前，把还没存上的补存一次', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  w.control.isWriteBroken = true
  await ui.input({ key: 'chain', text: '重要', kind: 'change' })
  await w.clock.settle()
  w.control.isWriteBroken = false
  await $.session.end({ reason: 'other', sessionId: 'cli-1' } as never)
  expect(chainIn(w.text(CHAIN))).toBe('重要')
  await ui.unmount()
})

test('最小化后只显示当前步骤', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', RAW))
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'widget' } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('▶ 看效率')
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
})

test('写完后点一步设为当前，点完成不会自动跳到下一步', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'chain', text: '第一步\n第二步', kind: 'change' })
  await ui.input({ key: 'chain', text: '第一步\n第二步', kind: 'submit' })
  expect(await ui.find({ type: 'Input' })).toBe(undefined)
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('▶ 第一步\n第二步')
  expect(await ui.find({ type: 'Text', text: '第 1 步，共 2 步' })).toBeDefined()
  await ui.press({ key: 'step-1' })
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('第一步\n▶ 第二步')
  expect(await ui.find({ type: 'Text', text: '第 2 步，共 2 步' })).toBeDefined()
  await ui.press({ key: 'done' })
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('第一步\n✓ 第二步')
  expect(await ui.find({ key: 'done' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: '点一步，标记现在走到哪' })).toBeDefined()
  await ui.unmount()
})

// The app keeps on one line a Button's label with no Box around it, and a Text
// of up to 24 characters with no space in it and no maxLines.
test('步骤和说明再长也会换行，窄面板里的短句也一样', async ($, on) => {
  const w = world(on)
  const long = '如果顶部加盖板，必须用厚包层方案；如果不加盖板，可以用薄包层。'.repeat(4)
  const short = '首先分析文章内容，仿真复现'
  w.put(AUTO, written()); w.put(CHAIN, fileOf('理由', `✓ ${long}\n▶ ${short}\n  ${long}`))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  for (const [key, text] of [['step-0', long], ['step-1', short]] as const) {
    const step = await ui.find({ key })
    expect(step?.text).toBe(text)
    expect(step?.children).toEqual([expect.objectContaining({ type: 'Box' })])
  }
  const drawn = [...await ui.findAll({ type: 'Text', text: long }), ...await ui.findAll({ type: 'Text', text: short })]
  expect(drawn).toHaveLength(3)
  for (const { props } of drawn) {
    expect(props['wrap']).toBe(undefined)
    expect(props['maxLines']).toBeGreaterThan(100)
  }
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
  expect(await ui.find({ type: 'Text', text: '本轮结果' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^本轮已结束 \d\d:\d\d$/ })).toBeDefined()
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
  await ui.input({ key: 'chain', text: '重要', kind: 'submit' })
  expect(await ui.find({ key: 'step-0' })).toBeDefined()
  w.control.isWriteBroken = false
  await ui.press({ key: 'retry' })
  await w.clock.settle(); await ui.redraw()
  expect(chainIn(w.text(CHAIN))).toBe('▶ 重要')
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

test('面板顶部显示状态；待跟进时可以点“已跟进”', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, fileOf('理由', RAW))
  w.put(AUTO, written({ lastTurn: { answer: '好了', reason: 'answer', endedAt: 1000 } }))
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '待跟进' })).toBeDefined()
  await ui.press({ key: 'followed' })
  await w.clock.settle(); await ui.redraw()
  expect(w.record().followedUpAt).toBe(w.clock.now())
  expect(await ui.find({ type: 'Text', text: '已跟进' })).toBeDefined()
  expect(await ui.find({ key: 'followed' })).toBe(undefined)
  await ui.unmount()
})

test('开始运行、等你批准时，面板状态跟着变', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, fileOf('理由', RAW)); w.put(AUTO, written())
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await w.clock.settle()
  for (const [status, word] of [['busy', '运行中'], ['waiting', '等你处理']] as const) {
    const before = w.asked.invalidations
    await $.session.state({ status })
    await w.clock.settle(); await ui.redraw()
    expect(w.asked.invalidations).toBeGreaterThan(before)
    expect(await ui.find({ type: 'Text', text: word })).toBeDefined()
  }
  await ui.unmount()
})

test('上次写好没发出去的思维链，可以拿过来用', async ($, on) => {
  const w = world(on)
  const other = 'local_b2'
  const chainOf = `/h/.claude/ccpoint/chains/${other}.md`
  w.put(chainOf, fileOf('确认方案', '▶ 先扫参数\n看效率'))
  w.put(`/h/.claude/ccpoint/auto/${other}.json`, JSON.stringify({ ...newRecord(other, '项目甲', 1), isDraft: true }))
  await $.session.start(START)
  const ui = await $.ui.mount(TYPING)
  expect(await ui.find({ type: 'Text', text: /确认方案/ })).toBeDefined()
  await ui.press({ key: 'adopt' })
  await w.clock.settle(); await ui.redraw()
  expect(w.text(CHAIN)).toBe(fileOf('确认方案', '▶ 先扫参数\n看效率'))
  expect((await ui.find({ key: 'chain' }))?.props['value']).toBe('▶ 先扫参数\n看效率')
  expect(w.record(other).isRemoved).toBe(true)
  expect(w.text(chainOf)).toBeDefined()
  expect(await ui.find({ key: 'adopt' })).toBe(undefined)
  await ui.unmount()
})

test('已经自己写了，再点“拿过来用”也不会盖掉', async ($, on) => {
  const w = world(on)
  const other = 'local_b2'
  w.put(`/h/.claude/ccpoint/chains/${other}.md`, fileOf('确认方案', '旧的'))
  w.put(`/h/.claude/ccpoint/auto/${other}.json`, JSON.stringify({ ...newRecord(other, '项目甲', 1), isDraft: true }))
  await $.session.start(START)
  const ui = await $.ui.mount(TYPING)
  await ui.input({ key: 'chain', text: '新的', kind: 'change' })
  await ui.press({ key: 'adopt' })
  await w.clock.settle()
  expect(chainIn(w.text(CHAIN))).toBe('新的')
  expect(w.record(other).isRemoved).toBe(false)
  await ui.unmount()
})
