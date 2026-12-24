import { expect, test } from 'claude-code/testing'

import { lagOf } from '../lib/board.ts'
import { newRecord } from '../lib/record.ts'
import { AUTO, BOARD, CHAIN, KEY, TURN, WINDOW, world } from './memory-world.ts'
import type { World } from './memory-world.ts'

const START = { cwd: '/w/项目甲', surface: 'desktop', isInteractive: true } as const
const NOW = Date.UTC(2026, 11, 22, 12)
// This session looks this long after its timer.
const LAG = lagOf(KEY)
const listed = (sessionId: string, fields = {}) => ({
  sessionId, title: `题${sessionId}`, cwd: '/w/甲', state: 'idle', isRunning: false,
  lastActivityAt: new Date(NOW - 60_000).toISOString(), ...fields,
})

function open(w: World, seenAt = NOW, followed = {}) {
  w.put(WINDOW, JSON.stringify({ seenAt, followed }))
}

function app(w: World) {
  w.control.meta = listed(KEY, { state: 'working', isRunning: true })
  w.control.sessions = [listed('local_b', { state: 'needs_input' })]
}

test('总控窗口没开时，什么都不查', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(20_000)
  expect(w.asked.lists).toBe(0)
  open(w, NOW - 100_000)
  await w.clock.advance(20_000)
  expect(w.asked.lists).toBe(0)
  expect(w.board()).toBe(null)
})

test('窗口开着时，几秒内写出看板，自己也在里面', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  w.put(AUTO, JSON.stringify(newRecord(KEY, '项目甲', NOW)))
  w.put(CHAIN, '# 为什么做\n\n理由\n\n# 思维链\n\n一\n▶ 二\n')
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(5_000)
  const board = w.board()
  expect(board.updatedAt).toBe(NOW + LAG + 5_000)
  expect(board.rows.map((row: { key: string; group: string }) => [row.key, row.group])).toEqual([
    [KEY, 'busy'], ['local_b', 'waiting'],
  ])
  expect(board.rows[0].why).toBe('理由')
  expect(board.rows[0].stepNumber).toBe(2)
})

test('别的会话刚更新过看板，就不重复更新', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  await $.session.start(START)
  await w.clock.advance(LAG)
  w.put(BOARD, JSON.stringify({ version: 1, updatedAt: NOW + 3_000, rows: [] }))
  await w.clock.advance(5_000)
  expect(w.asked.lists).toBe(0)
  await w.clock.advance(5_000)
  expect(w.asked.lists).toBe(1)
  expect(w.board().rows.length).toBe(2)
})

test('别的会话正在更新看板，就不去查；它没写出来，下一次自己来', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  await $.session.start(START)
  await w.clock.advance(LAG)
  w.put(TURN, JSON.stringify({ at: NOW + 5_000 }))
  await w.clock.advance(5_000)
  expect(w.asked.lists).toBe(0)
  expect(w.board()).toBe(null)
  await w.clock.advance(5_000)
  expect(w.asked.lists).toBe(1)
  expect(w.board().rows.length).toBe(2)
})

test('每个会话比定时器晚一点再检查，晚多少是固定的', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  await $.session.start(START)
  await w.clock.advance(5_000 + LAG - 1)
  expect(w.asked.lists).toBe(0)
  await w.clock.advance(1)
  expect(w.asked.lists).toBe(1)
})

test('看板文件坏了，或者时间在将来，照样更新', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  for (const text of ['{"upda', JSON.stringify({ version: 1, updatedAt: NOW + 9_000_000, rows: [] })]) {
    w.put(BOARD, text)
    await $.session.start(START)
    await w.clock.advance(LAG)
    await w.clock.advance(5_000)
    expect(w.board().rows.length).toBe(2)
  }
})

test('查不到会话时，旧看板原样留着，也不刷屏记日志', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  w.control.sessions = 'broken'
  open(w)
  const old = JSON.stringify({ version: 1, updatedAt: NOW - 60_000, rows: [] })
  w.put(BOARD, old)
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(20_000)
  expect(w.asked.lists).toBe(2)
  expect(w.text(BOARD)).toBe(old)
  expect(w.asked.logs.filter(line => line.includes('看板')).length).toBe(1)
})

test('窗口里标的“已跟进”并入会话记录，只往后不往前', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  w.put(AUTO, JSON.stringify({ ...newRecord(KEY, '项目甲', NOW), followedUpAt: 500 }))
  open(w, NOW, { [KEY]: 900, local_b: 900, local_none: 900 })
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(5_000)
  expect(w.record().followedUpAt).toBe(900)
  open(w, NOW, { [KEY]: 700 })
  await w.clock.advance(5_000)
  expect(w.record().followedUpAt).toBe(900)
  expect(w.record('local_b')).toBe(null)
})

test('读不出某个会话的思维链，不影响其他会话', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  w.put(AUTO, JSON.stringify(newRecord(KEY, '项目甲', NOW)))
  w.put(CHAIN, '# 思维链\n\n一\n')
  await $.session.start(START)
  await w.clock.advance(LAG)
  w.control.brokenPath = CHAIN
  await w.clock.advance(5_000)
  expect(w.board().rows.length).toBe(2)
  expect(w.board().rows[0].why).toBe('（读不出这个会话的思维链文件）')
})

test('一次查询卡住了，三十秒后重新来过', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  w.control.isListStuck = true
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(25_000)
  expect(w.asked.lists).toBe(1)
  w.control.isListStuck = false
  await w.clock.advance(10_000)
  expect(w.asked.lists).toBe(2)
  expect(w.board().rows.length).toBe(2)
})

test('桌面版突然说不出状态，刚才在等你的会话还在“等你处理”', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(5_000)
  w.control.sessions = [listed('local_b', { state: undefined, isRunning: true })]
  await w.clock.advance(40_000)
  expect(w.board().updatedAt).toBe(NOW + LAG + 45_000)
  const row = w.board().rows.find((own: { key: string }) => own.key === 'local_b')
  expect(row.group).toBe('waiting')
})

test('很久以前没跟进的会话，桌面版列表里没有，也照样列出来', async ($, on) => {
  const w = world(on, { now: NOW })
  app(w)
  open(w)
  const old = (key: string, fields = {}) => {
    const record = { ...newRecord(key, '夹', 1), lastTurn: { answer: '好', reason: 'answer', endedAt: NOW - 9 * 86_400_000 }, ...fields }
    w.put(`/h/.claude/ccpoint/auto/${key}.json`, JSON.stringify(record))
    w.control.single[key] = listed(key)
  }
  old('local_c')
  old('local_d', { followedUpAt: NOW })
  old('local_e', { isRemoved: true })
  await $.session.start(START)
  await w.clock.advance(LAG)
  await w.clock.advance(5_000)
  const keys = w.board().rows.map((row: { key: string }) => row.key)
  expect(keys).toEqual([KEY, 'local_b', 'local_c'])
})
