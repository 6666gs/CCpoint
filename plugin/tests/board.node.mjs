import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'

import { buildBoard, parseSessions, parseWindow } from '../lib/board.ts'
import { newRecord } from '../lib/record.ts'

const NOW = Date.UTC(2026, 11, 22, 12)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const session = (key, fields = {}) => ({
  key, title: `题${key}`, folder: '夹', state: 'idle', isRunning: false, lastActivityAt: NOW - MINUTE, isChild: false, ...fields,
})
const record = (key, fields = {}) => ({ ...newRecord(key, '记录夹', NOW - DAY), ...fields })
const turn = (endedAt, fields = {}) => ({ answer: '跑好了', reason: 'answer', endedAt, ...fields })
const board = ({ sessions, records = [], docs = [], followed = {} }) =>
  buildBoard({ sessions, records, docs: new Map(docs), followed, now: NOW })
const only = input => {
  const { rows } = board(input)
  assert.equal(rows.length, 1)
  return rows[0]
}

test('桌面版的会话列表：读出需要的字段', () => {
  const text = JSON.stringify([
    { sessionId: 'local_1', title: 'A', cwd: '/w/甲/', isArchived: false, isRunning: true, state: 'working', lastActivityAt: '2026-12-22T11:00:00.000Z' },
    { sessionId: 'local_2', title: 'B', cwd: '/w/乙', isRunning: false, state: 'idle', nestedUnder: 'local_1', startedBy: 'local_1', lastActivityAt: '2026-12-22T10:00:00.000Z' },
    { sessionId: 'local_3', title: 'C', cwd: '/w/丙', isArchived: true, lastActivityAt: '2026-12-22T10:00:00.000Z' },
  ])
  assert.deepEqual(parseSessions(text), [
    { key: 'local_1', title: 'A', folder: '甲', state: 'working', isRunning: true, lastActivityAt: Date.UTC(2026, 11, 22, 11), isChild: false },
    { key: 'local_2', title: 'B', folder: '乙', state: 'idle', isRunning: false, lastActivityAt: Date.UTC(2026, 11, 22, 10), isChild: true },
  ])
})

test('单个会话也能读；没见过的状态当作没有状态', () => {
  const one = { sessionId: 'local_1', state: 'dreaming', lastActivityAt: '2026-12-22T11:00:00.000Z' }
  assert.deepEqual(parseSessions(JSON.stringify(one)), [
    { key: 'local_1', title: '', folder: '', state: undefined, isRunning: false, lastActivityAt: Date.UTC(2026, 11, 22, 11), isChild: false },
  ])
})

test('子会话：移到顶层的不算；没有缩进信息时看是谁启动的；侧边对话也算', () => {
  const at = '2026-12-22T11:00:00.000Z'
  const isChild = fields => parseSessions(JSON.stringify({ sessionId: 'local_1', lastActivityAt: at, ...fields }))[0].isChild
  assert.equal(isChild({ state: 'idle', startedBy: 'local_9' }), false)
  assert.equal(isChild({ startedBy: 'local_9' }), true)
  assert.equal(isChild({ parentSessionId: 'local_9' }), true)
  assert.equal(isChild({ parentSessionId: 'local_9', detached: true }), false)
  assert.equal(isChild({ state: 'idle', sideChat: true }), true)
})

test('看不懂的内容：整份不要；其中一条坏了只丢那一条', () => {
  for (const text of ['', '没有权限', '"x"', 'null', '3']) assert.equal(parseSessions(text), undefined)
  assert.deepEqual(parseSessions('[{"sessionId":"../x"},{"title":"没编号"},{"sessionId":"local_1","lastActivityAt":"乱"},null]'), [])
})

test('窗口的文件：读出还开着的时间和已跟进的会话', () => {
  assert.deepEqual(parseWindow('{"seenAt":5,"followed":{"local_1":7,"local_2":"坏"}}'), { seenAt: 5, followed: { local_1: 7 } })
  assert.deepEqual(parseWindow('{"seenAt":5}'), { seenAt: 5, followed: {} })
  for (const text of ['', '{"seenAt":', '[]', '{"seenAt":"x"}']) assert.equal(parseWindow(text), undefined)
})

test('在等你或运行失败的，归到等你处理', () => {
  const waiting = only({ sessions: [session('local_1', { state: 'needs_input', isRunning: true })] })
  assert.deepEqual([waiting.group, waiting.state], ['waiting', '在等你批准或回答'])
  const failed = only({ sessions: [session('local_1', { state: 'failed' })] })
  assert.deepEqual([failed.group, failed.state], ['waiting', '运行失败'])
})

test('在工作的归到运行中，答完但后台没停的要说明', () => {
  const answering = only({ sessions: [session('local_1', { state: 'working', isRunning: true })] })
  assert.deepEqual([answering.group, answering.state], ['busy', '正在回答'])
  const background = only({
    sessions: [session('local_1', { state: 'working' })],
    records: [record('local_1', { lastTurn: turn(NOW - MINUTE) })],
  })
  assert.deepEqual([background.group, background.state], ['busy', '已答完，后台任务还在跑'])
})

test('写过思维链的：一轮结束后没跟进就是待跟进，时间是结束的时间', () => {
  const words = { answer: '本轮已结束', aborted: '被中断', error: '出错', refusal: '出错' }
  for (const [reason, state] of Object.entries(words)) {
    const row = only({
      sessions: [session('local_1')],
      records: [record('local_1', { lastTurn: turn(NOW - 12 * MINUTE, { reason }), followedUpAt: NOW - 13 * MINUTE })],
    })
    assert.deepEqual([row.group, row.state, row.at], ['followUp', state, NOW - 12 * MINUTE])
  }
})

test('跟进过就到最近；在窗口里标的也算，但挡不住新的一轮', () => {
  const sessions = [session('local_1')]
  const records = [record('local_1', { lastTurn: turn(NOW - 12 * MINUTE) })]
  const followedAt = at => only({ sessions, records, followed: { local_1: at } })
  assert.deepEqual([followedAt(NOW - 5 * MINUTE).group, followedAt(NOW - 5 * MINUTE).state], ['recent', '已跟进'])
  assert.equal(followedAt(NOW - 5 * MINUTE).at, NOW - 5 * MINUTE)
  assert.equal(followedAt(NOW - 20 * MINUTE).group, 'followUp')
})

test('没写过思维链的：未读算待跟进，标过已跟进或看过就到最近', () => {
  const unread = [session('local_1', { state: 'unread', lastActivityAt: NOW - 9 * MINUTE })]
  const row = only({ sessions: unread })
  assert.deepEqual([row.group, row.state, row.hasChain, row.at], ['followUp', '有新结果，还没看', false, NOW - 9 * MINUTE])
  assert.deepEqual(only({ sessions: unread, followed: { local_1: NOW } }).group, 'recent')
  assert.deepEqual(only({ sessions: unread, followed: { local_1: NOW - 10 * MINUTE } }).group, 'followUp')
  const idle = only({ sessions: [session('local_1')] })
  assert.deepEqual([idle.group, idle.state], ['recent', '空闲'])
})

test('桌面版说不出状态时，用插件自己的记录，再不行看有没有在回答', () => {
  const unknown = fields => [session('local_1', { state: undefined, ...fields })]
  const live = { heartbeatAt: NOW, statusAt: NOW }
  assert.equal(only({ sessions: unknown(), records: [record('local_1', { ...live, status: 'waiting' })] }).group, 'waiting')
  assert.equal(only({ sessions: unknown(), records: [record('local_1', { ...live, status: 'busy' })] }).group, 'busy')
  assert.equal(only({ sessions: unknown(), records: [record('local_1', { lastTurn: turn(NOW - MINUTE) })] }).group, 'followUp')
  assert.equal(only({ sessions: unknown({ isRunning: true }) }).group, 'busy')
  assert.equal(only({ sessions: unknown() }).group, 'recent')
})

test('子会话只在等你处理时才列出来', () => {
  for (const state of ['working', 'unread', 'idle', undefined]) {
    assert.deepEqual(board({ sessions: [session('local_1', { state, isChild: true })] }).rows, [])
  }
  assert.equal(only({ sessions: [session('local_1', { state: 'needs_input', isChild: true })] }).group, 'waiting')
  assert.equal(only({ sessions: [session('local_1', { state: 'failed', isChild: true })] }).group, 'waiting')
})

test('三天没动的不列，除非还没跟进', () => {
  const old = { lastActivityAt: NOW - 4 * DAY }
  assert.deepEqual(board({ sessions: [session('local_1', old)] }).rows, [])
  assert.equal(only({ sessions: [session('local_1', { ...old, state: 'unread' })] }).group, 'followUp')
})

test('没发出去的草稿不列；移出总览的当作没写过思维链', () => {
  const docs = [['local_1', { why: '理由', chain: '▶ 一' }]]
  assert.deepEqual(board({ sessions: [session('local_1')], records: [record('local_1', { isDraft: true })], docs }).rows, [])
  const removed = only({
    sessions: [session('local_1')], docs,
    records: [record('local_1', { isRemoved: true, lastTurn: turn(NOW - MINUTE) })],
  })
  assert.deepEqual([removed.group, removed.hasChain, removed.why, removed.answer], ['recent', false, '', ''])
})

test('带上思维链、当前步骤和这轮结果，太长的结果截短', () => {
  const chain = '✓ 一\n▶ 看效率\n  高于预期就做公差\n三'
  const row = only({
    sessions: [session('local_1')],
    records: [record('local_1', { lastTurn: turn(NOW, { answer: '长'.repeat(700) }) })],
    docs: [['local_1', { why: '值不值得写', chain }]],
  })
  assert.deepEqual([row.hasChain, row.why, row.chain], [true, '值不值得写', chain])
  assert.deepEqual([row.step, row.stepNumber, row.stepCount], ['看效率', 2, 3])
  assert.equal(row.answer, `${'长'.repeat(600)}…`)
  assert.equal(row.folder, '记录夹')
})

test('没标当前步骤时，步骤留空但知道共几步', () => {
  const row = only({
    sessions: [session('local_1')], records: [record('local_1')], docs: [['local_1', { why: '', chain: '一\n二' }]],
  })
  assert.deepEqual([row.step, row.stepNumber, row.stepCount], ['', 0, 2])
})

test('没有标题时，用理由或文件夹名；同一个会话只列一次', () => {
  const { rows, updatedAt, version } = board({
    sessions: [session('local_1', { title: ' ' }), session('local_1', { title: '重复' }), session('local_2', { title: '' })],
    records: [record('local_1')],
    docs: [['local_1', { why: '为了论文\n第二行', chain: '' }]],
  })
  assert.deepEqual(rows.map(row => row.name), ['记录夹 · 为了论文', '夹'])
  assert.deepEqual([updatedAt, version], [NOW, 1])
})

test('写过思维链但插件没见过任何一轮的，按桌面版的未读来算', () => {
  const sessions = [session('local_1', { state: 'unread', lastActivityAt: NOW - MINUTE })]
  assert.equal(only({ sessions, records: [record('local_1')] }).group, 'followUp')
  assert.equal(only({ sessions, records: [record('local_1', { followedUpAt: NOW })] }).group, 'recent')
})

// The Swift side reads this very file in its own tests: a field renamed on one
// side alone fails here or there. UPDATE_FIXTURE=1 writes it anew.
test('写出的格式和窗口程序读的样本一致', () => {
  const path = new URL('../../app/Tests/Fixtures/board.json', import.meta.url)
  const text = `${JSON.stringify(board({
    sessions: [
      session('local_1', { state: 'unread' }), session('local_2', { state: 'needs_input' }),
      session('local_3', { state: 'working', isRunning: true }), session('local_4'),
    ],
    records: [record('local_1', { lastTurn: turn(NOW - 12 * MINUTE) })],
    docs: [['local_1', { why: '值不值得写', chain: '✓ 一\n▶ 看效率\n三' }]],
  }), null, 1)}\n`
  if (process.env.UPDATE_FIXTURE === '1') writeFileSync(path, text)
  assert.equal(readFileSync(path, 'utf8'), text)
})
