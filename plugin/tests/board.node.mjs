import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'

import { buildBoard, lagOf, parseBoard, parseSessions, parseWindow, serializeBoard } from '../lib/board.ts'
import { newRecord } from '../lib/record.ts'
import { WORDS } from '../lib/words.ts'

const NOW = Date.UTC(2026, 11, 22, 12)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const session = (key, fields = {}) => ({
  key, title: `题${key}`, folder: '夹', state: 'idle', isRunning: false, lastActivityAt: NOW - MINUTE, isChild: false, ...fields,
})
const record = (key, fields = {}) => ({ ...newRecord(key, '记录夹', NOW - DAY), ...fields })
const turn = (endedAt, fields = {}) => ({ answer: '跑好了', reason: 'answer', endedAt, ...fields })
const board = ({ sessions, records = [], docs = [], followed = {}, previous = [], words = WORDS.zh }) =>
  buildBoard({ sessions, records, docs: new Map(docs), followed, previous, now: NOW, words })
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
  assert.equal(isChild({ state: 'idle', parentSessionId: 'local_9' }), false)
  assert.equal(isChild({ state: 'idle', parentSessionId: 'local_9', nestedUnder: 'local_9' }), true)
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
  const running = only({ sessions: unknown({ isRunning: true }) })
  assert.deepEqual([running.group, running.state], ['busy', '在运行或在等你，暂时分不清'])
  const quiet = only({ sessions: unknown() })
  assert.deepEqual([quiet.group, quiet.state], ['recent', '状态未知'])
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

test('列表后面跟着说明文字时，只读列表', () => {
  const text = `${JSON.stringify([{ sessionId: 'local_1', title: 'a]\n]', lastActivityAt: '2026-12-22T11:00:00.000Z' }], null, 2)}\n\nSome sessions [3] are not listed.`
  assert.deepEqual(parseSessions(text).map(({ key }) => key), ['local_1'])
})

test('一轮中途断掉的会话：桌面版说停了，就是待跟进，不能算已跟进', () => {
  const dead = fields => record('local_1', {
    status: 'busy', statusAt: NOW - 15 * MINUTE, heartbeatAt: NOW - 10 * MINUTE,
    followedUpAt: NOW - 15 * MINUTE, lastTurn: turn(NOW - 60 * MINUTE), ...fields,
  })
  const standing = (state, fields, followed) => {
    const row = only({ sessions: [session('local_1', { state })], records: [dead(fields)], followed })
    return [row.group, row.state, row.at]
  }
  assert.deepEqual(standing('idle'), ['followUp', '被中断', NOW - 10 * MINUTE])
  assert.deepEqual(standing('unread', { lastTurn: undefined }), ['followUp', '被中断', NOW - 10 * MINUTE])
  assert.deepEqual(standing('idle', { status: 'waiting', heartbeatAt: NOW - MINUTE }), ['followUp', '被中断', NOW - MINUTE])
  assert.deepEqual(standing(undefined), ['followUp', '状态未知', NOW - 10 * MINUTE])
  assert.deepEqual(standing('idle', { followedUpAt: NOW - 2 * MINUTE }), ['recent', '已跟进', NOW - 2 * MINUTE])
  assert.deepEqual(standing('idle', {}, { local_1: NOW - 9 * MINUTE }), ['recent', '已跟进', NOW - 9 * MINUTE])
})

test('刚开始的一轮，桌面版慢半拍还说空闲，听插件自己的', () => {
  const started = record('local_1', { status: 'busy', statusAt: NOW - 5_000, heartbeatAt: NOW - 5_000, followedUpAt: NOW - 5_000 })
  assert.equal(only({ sessions: [session('local_1')], records: [started] }).group, 'busy')
})

test('桌面版一时说不出状态：刚才知道的先留着', () => {
  const before = (state, fields) => board({ sessions: [session('local_1', { state, ...fields })] }).rows
  const blind = (previous, fields = {}, rest = {}) =>
    only({ sessions: [session('local_1', { state: undefined, ...fields })], previous, ...rest })
  for (const [state, group] of [['needs_input', 'waiting'], ['failed', 'waiting'], ['unread', 'followUp'], ['working', 'busy']]) {
    const [known] = before(state)
    const row = blind([known], { isRunning: state === 'needs_input' })
    assert.deepEqual([row.group, row.state, row.at, row.knownAt], [group, known.state, known.at, NOW])
  }
  const [chained] = board({ sessions: [session('local_1', { state: 'working' })], records: [record('local_1')] }).rows
  assert.equal(blind([chained], {}, { records: [record('local_1')] }).group, 'busy')
})

test('桌面版一直说不出状态：没动静的“等你”和“待跟进”不丢，运行中不再相信', () => {
  const old = (state, fields = {}) => ({ ...board({ sessions: [session('local_1', { state })] }).rows[0], knownAt: NOW - MINUTE, ...fields })
  const blind = (previous, fields = {}, followed = {}) =>
    only({ sessions: [session('local_1', { state: undefined, ...fields })], previous: [previous], followed })
  assert.equal(blind(old('needs_input')).group, 'waiting')
  assert.equal(blind(old('unread')).group, 'followUp')
  assert.equal(blind(old('unread'), {}, { local_1: NOW }).group, 'recent')
  assert.equal(blind(old('needs_input'), { lastActivityAt: NOW }).state, '状态未知')
  assert.deepEqual([blind(old('working')).group, blind(old('working')).state], ['recent', '状态未知'])
  assert.equal(blind(old('needs_input')).knownAt, NOW - MINUTE)
})

test('读回自己写的看板；别的内容不认', () => {
  const written = board({ sessions: [session('local_1')] })
  assert.deepEqual(parseBoard(serializeBoard(written)), written)
  for (const text of ['', '{"upda', '[]', '{"version":2,"updatedAt":1,"rows":[]}', '{"version":1,"rows":[]}', '{"version":1,"updatedAt":1}']) {
    assert.equal(parseBoard(text), undefined)
  }
  assert.deepEqual(parseBoard('{"version":1,"updatedAt":1,"rows":[null,{"key":5}]}').rows, [])
})

test('被截断的半个表情换掉，不让窗口整份读不了', () => {
  const text = serializeBoard(board({ sessions: [session('local_1', { title: '题\ud83d' }), session('local_2', { title: '好🚀' })] }))
  assert.deepEqual(JSON.parse(text).rows.map(row => row.name), ['题\ufffd', '好🚀'])
  assert.doesNotMatch(text, /\\ud83d/u)
})

test('各会话错开检查：同一个会话每次一样，都在一秒以内，不会挤在一起', () => {
  const keys = Array.from({ length: 200 }, (_, index) => `local_${(index * 7_919).toString(16).padStart(8, '0')}`)
  const lags = keys.map(lagOf)
  assert.deepEqual(keys.map(lagOf), lags)
  assert.ok(lags.every(lag => Number.isInteger(lag) && lag >= 0 && lag < 1_000))
  assert.ok(new Set(lags).size > 150)
})

test('英文界面：状态用英文；桌面版这次没说、沿用上次的，也换成英文', () => {
  const words = WORDS.en
  assert.equal(only({ sessions: [session('local_1', { state: 'needs_input' })], words }).state, 'Waiting for your approval or answer')
  assert.equal(only({ sessions: [session('local_1', { state: 'unread' })], words }).state, 'New result, not seen yet')
  const waiting = only({ sessions: [session('local_1', { state: 'needs_input' })] })
  const carried = only({ sessions: [session('local_1', { state: undefined })], previous: [waiting], words })
  assert.equal(carried.state, 'Waiting for your approval or answer')
})
