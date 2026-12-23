import { expect, test } from 'claude-code/testing'

import { groupOf, newRecord } from '../lib/record.ts'
import { AUTO, CHAIN, KEY, world } from './memory-world.ts'

const START = { cwd: '/w/项目甲', surface: 'desktop', isInteractive: true } as const
const done = (fields = {}) => ({
  answer: '跑好了', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', ...fields,
}) as const
const written = (now: number, fields = {}) => JSON.stringify({ ...newRecord(KEY, '项目甲', now), ...fields })

test('没写过思维链的会话，跑完一轮也不建记录', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await $.turn.complete(done())
  await w.clock.settle()
  expect(w.files.size).toBe(0)
})

test('写过思维链的会话，记下每轮的结果和最新标题', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  await w.clock.advance(500)
  const result = await $.turn.complete(done())
  await w.clock.settle()
  expect(result.text).toBe('跑好了')
  expect(w.record().lastTurn).toEqual({ answer: '跑好了', reason: 'answer', endedAt: w.clock.now() })
  expect(w.record().title).toBe('题')
  await $.turn.complete(done({ reason: 'aborted', isAborted: true, answer: '' }))
  await w.clock.settle()
  expect(w.record().lastTurn.reason).toBe('aborted')
})

test('子代理结束不算一轮', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  await $.turn.complete(done({ agentId: 'a1' }))
  await w.clock.settle()
  expect(w.record().lastTurn).toBe(undefined)
})

test('运行期间定时报平安，空闲后停止', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  await $.session.state({ status: 'busy' })
  await w.clock.settle()
  expect(w.record().status).toBe('busy')
  await w.clock.advance(60_000)
  expect(w.record().heartbeatAt).toBe(w.clock.now())
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await w.clock.advance(60_000)
  expect(w.record().status).toBe('waiting')
  expect(w.record().heartbeatAt).toBe(w.clock.now())
  await $.session.state({ status: 'idle' })
  await w.clock.settle()
  const last = w.record().heartbeatAt
  await w.clock.advance(180_000)
  expect(w.record().status).toBe('idle')
  expect(w.record().heartbeatAt).toBe(last)
})

test('打开一个中途断掉的会话：算被中断，仍然待跟进', async ($, on) => {
  const w = world(on, { now: 9_000_000 })
  const before = { answer: '更早的结果', reason: 'answer', endedAt: 1000 }
  for (const status of ['busy', 'waiting']) {
    w.put(AUTO, written(5000, { status, lastTurn: before, followedUpAt: 6000 }))
    await $.session.start(START)
    await w.clock.settle()
    expect(w.record().status).toBe('idle')
    expect(w.record().lastTurn.reason).toBe('aborted')
    expect(groupOf(w.record(), w.clock.now())).toBe('followUp')
  }
})

// The plugin is loaded anew when its files change, mostly just as a turn ends:
// what the old copy was about to note is lost, but the conversation has it.
test('一轮刚答完时插件换了新版：从对话里补上结果，不算被中断', async ($, on) => {
  const w = world(on, { now: 9_000_000 })
  await $.session.start(START)
  await w.clock.settle()
  w.put(AUTO, written(8_990_000, { status: 'busy', followedUpAt: 8_000_000 }))
  w.control.rows = [
    { role: 'user', text: '跑一下', toolUses: [] },
    { role: 'assistant', text: '全部跑完了', toolUses: [] },
  ]
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().status).toBe('idle')
  expect(w.record().lastTurn).toEqual({ answer: '全部跑完了', reason: 'answer', endedAt: 8_990_000 })
  expect(groupOf(w.record(), w.clock.now())).toBe('followUp')
})

// Reopening a session cut off half way, Claude Code itself closes the open turn
// with a line of its own, which looks just like an answer.
test('重启后打开被中断的会话：Claude 自己补的那句话不能当成结果', async ($, on) => {
  const w = world(on, { now: 9_000_000 })
  w.put(AUTO, written(8_990_000, { status: 'busy' }))
  w.control.rows = [
    { role: 'user', text: '跑一下', toolUses: [] },
    { role: 'assistant', text: 'No response requested.', toolUses: [] },
  ]
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().lastTurn).toEqual({ answer: '', reason: 'aborted', endedAt: 8_990_000 })
})

test('对话停在半路，或者读不到对话：还是算被中断', async ($, on) => {
  const w = world(on, { now: 9_000_000 })
  const halfway = [
    [{ role: 'assistant', text: '我先查一下', toolUses: [{ id: 't1', name: 'Bash', input: {} }] }],
    [{ role: 'assistant', text: '答到一半', toolUses: [] }, { role: 'user', text: '[Request interrupted by user]', toolUses: [] }],
    [],
    'broken',
  ]
  await $.session.start(START)
  await w.clock.settle()
  for (const rows of halfway) {
    w.put(AUTO, written(8_990_000, { status: 'busy' }))
    w.control.rows = rows as typeof w.control.rows
    await $.session.start(START)
    await w.clock.settle()
    expect(w.record().lastTurn.reason).toBe('aborted')
  }
})

test('断掉之后你已经点过“已跟进”，再打开时不重新提醒', async ($, on) => {
  const w = world(on, { now: 9_000_000 })
  w.put(AUTO, written(5000, { status: 'busy', followedUpAt: 8_000_000 }))
  await $.session.start(START)
  await w.clock.settle()
  expect(groupOf(w.record(), w.clock.now())).toBe('other')
})

test('插件在一轮中途加载：保持运行中，不当成断掉', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(w.clock.now(), { status: 'busy' }))
  w.control.status = 'busy'
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().status).toBe('busy')
  expect(w.record().lastTurn).toBe(undefined)
})

test('查标题一直没回应，也不耽误记结果', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  w.control.isMetaStuck = true
  await $.session.start(START)
  await $.prompt.submit({ text: 'x', wait: true, origin: { kind: 'composer' } })
  await w.clock.advance(1000)
  await $.turn.complete(done())
  await w.clock.settle()
  expect(w.record().lastTurn.answer).toBe('跑好了')
  expect(groupOf(w.record(), w.clock.now())).toBe('followUp')
})

test('记录丢了但思维链还在，重新建记录', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, '# 为什么做\n\n甲\n\n# 思维链\n\n一\n')
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().key).toBe(KEY)
  expect(w.record().folder).toBe('项目甲')
})

test('亲手发消息算跟进，自动触发的和斜杠命令不算', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  for (const kind of ['task-notification', 'peer', 'scheduled-trigger'] as const) {
    await $.prompt.submit({ text: 'x', wait: true, origin: { kind } as never })
    await w.clock.settle()
    expect(w.record().followedUpAt).toBe(undefined)
  }
  await $.prompt.submit({ text: '/chains', wait: true, origin: { kind: 'composer' }, command: { name: 'chains', args: '' } } as never)
  await w.clock.settle()
  expect(w.record().followedUpAt).toBe(undefined)
  await $.prompt.submit({ text: 'x', wait: true, origin: { kind: 'composer' } })
  await w.clock.settle()
  expect(w.record().followedUpAt).toBe(w.clock.now())
})

test('记录写不进去时，对话照常进行', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  await w.clock.settle()
  w.control.isWriteBroken = true
  expect((await $.turn.complete(done())).text).toBe('跑好了')
  expect((await $.session.state({ status: 'busy' })).status).toBe('busy')
  await w.clock.settle()
  expect(w.asked.logs.length).toBeGreaterThan(0)
})

test('发第一条消息之前写的是草稿，开始运行后就不是了', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, '# 为什么做\n\n甲\n\n# 思维链\n\n一\n')
  w.control.turns = 0
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().isDraft).toBe(true)
  expect(w.record().statusAt).toBe(w.clock.now())
  await $.session.state({ status: 'busy' })
  await w.clock.settle()
  expect(w.record().isDraft).toBe(undefined)
})
