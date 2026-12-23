import { expect, test } from 'claude-code/testing'

import { newRecord } from '../lib/record.ts'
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

test('重新打开会话时，遗留的“运行中”变成空闲', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1, { status: 'busy' }))
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().status).toBe('idle')
})

test('记录丢了但思维链还在，重新建记录', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, '# 为什么做\n\n甲\n\n# 思维链\n\n一\n')
  await $.session.start(START)
  await w.clock.settle()
  expect(w.record().key).toBe(KEY)
  expect(w.record().folder).toBe('项目甲')
})

test('亲手发消息算跟进，自动触发的不算', async ($, on) => {
  const w = world(on)
  w.put(AUTO, written(1))
  await $.session.start(START)
  for (const kind of ['task-notification', 'peer', 'scheduled-trigger'] as const) {
    await $.prompt.submit({ text: 'x', wait: true, origin: { kind } as never })
    await w.clock.settle()
    expect(w.record().followedUpAt).toBe(undefined)
  }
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
