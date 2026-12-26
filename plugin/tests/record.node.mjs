import assert from 'node:assert/strict'
import test from 'node:test'

import {
  agoText, describeState, displayName, excerpt, groupOf, isStale, newRecord, panelStatus, parseRecord, sortForOverview, STALE_MS,
} from '../lib/record.ts'
import { WORDS } from '../lib/words.ts'

const NOW = 1_000_000
const make = (fields = {}) => ({ ...newRecord('local_a', '项目甲', NOW), ...fields })
const turn = endedAt => ({ answer: '好了', reason: 'answer', endedAt })

test('新记录从空闲开始', () => {
  assert.deepEqual(newRecord('k', '夹', NOW), {
    key: 'k', folder: '夹', status: 'idle', statusAt: NOW, heartbeatAt: NOW,
    isPaneOpen: true, isRemoved: false,
  })
})

const OLD = NOW - STALE_MS - 1
for (const [name, fields, group] of [
  ['等你批准', { status: 'waiting' }, 'waiting'],
  ['正在跑', { status: 'busy' }, 'busy'],
  ['显示在跑但很久没动静', { status: 'busy', statusAt: OLD, heartbeatAt: OLD }, 'followUp'],
  ['等你批准但很久没动静', { status: 'waiting', statusAt: OLD, heartbeatAt: OLD }, 'followUp'],
  ['没动静，断掉之前你改过思维链', { status: 'busy', statusAt: OLD, heartbeatAt: OLD, followedUpAt: OLD + 1 }, 'followUp'],
  ['没动静，之后你点了已跟进', { status: 'busy', statusAt: OLD, heartbeatAt: OLD, followedUpAt: NOW }, 'other'],
  ['一轮结束后没跟进', { lastTurn: turn(NOW - 5), followedUpAt: NOW - 9 }, 'followUp'],
  ['一轮结束，从没跟进过', { lastTurn: turn(NOW - 5) }, 'followUp'],
  ['一轮结束后跟进了', { lastTurn: turn(NOW - 9), followedUpAt: NOW - 5 }, 'other'],
  ['还没跑过', {}, 'other'],
]) {
  test(`分组：${name} → ${group}`, () => assert.equal(groupOf(make(fields), NOW), group))
}

test('空闲的会话不会过期，刚好到时限也不算', () => {
  assert.equal(isStale(make({ heartbeatAt: 0 }), NOW), false)
  assert.equal(isStale(make({ status: 'busy', heartbeatAt: NOW - STALE_MS }), NOW), false)
  assert.equal(isStale(make({ status: 'busy', heartbeatAt: OLD }), NOW), true)
})

test('排序：先按组，组内最近的在前，移出的不出现，不改原数组', () => {
  const records = [
    make({ key: '其他' }),
    make({ key: '跟进-早', lastTurn: turn(NOW - 90) }),
    make({ key: '在跑', status: 'busy' }),
    make({ key: '移出', status: 'waiting', isRemoved: true }),
    make({ key: '跟进-晚', lastTurn: turn(NOW - 10) }),
    make({ key: '等你', status: 'waiting' }),
  ]
  const before = records.map(r => r.key)
  assert.deepEqual(sortForOverview(records, NOW).map(r => r.key), ['等你', '跟进-晚', '跟进-早', '在跑', '其他'])
  assert.deepEqual(records.map(r => r.key), before)
})

test('记录存盘再读回不变', () => {
  const record = make({ title: '题', lastTurn: turn(3), followedUpAt: 4, folded: ['一\n甲'] })
  assert.deepEqual(parseRecord(JSON.stringify(record)), record)
})

test('损坏或字段不对的记录读不出来', () => {
  for (const raw of [
    '{坏的', '', 'null', '[]', '{"key":1}',
    JSON.stringify(make({ status: 'x' })),
    JSON.stringify(make({ heartbeatAt: '1' })),
    JSON.stringify(make({ isRemoved: 'no' })),
    JSON.stringify(make({ lastTurn: { answer: 1 } })),
    JSON.stringify(make({ lastTurn: { answer: '', reason: 'x', endedAt: 1 } })),
    JSON.stringify(make({ title: 5 })),
    JSON.stringify(make({ followedUpAt: 'x' })),
    JSON.stringify(make({ folded: '一' })),
    JSON.stringify(make({ folded: [1] })),
  ]) {
    assert.equal(parseRecord(raw), undefined, raw)
  }
})

test('摘录：默认 300 个字符，超出加省略号，不切断 emoji', () => {
  const long = excerpt('长'.repeat(301))
  assert.equal(long.length, 301)
  assert.ok(long.endsWith('…'))
  assert.equal(excerpt('长'.repeat(300)), '长'.repeat(300))
  assert.equal(excerpt(' 短 \n'), '短')
  assert.equal(excerpt('🙂'.repeat(5), 3), '🙂🙂🙂…')
})

test('名称：有标题用标题，否则用文件夹加为什么做的第一行', () => {
  assert.equal(displayName(make({ title: '扫参数' }), '理由'), '扫参数')
  assert.equal(displayName(make(), '\n确认方案\n第二行'), '项目甲 · 确认方案')
  assert.equal(displayName(make(), '  '), '项目甲')
})

test('多久以前', () => {
  const minute = 60_000
  assert.deepEqual(
    [-5, 0, minute - 1, minute, 59 * minute, 60 * minute, 47 * 60 * minute, 48 * 60 * minute].map(elapsed => agoText(elapsed, WORDS.zh)),
    ['刚刚', '刚刚', '刚刚', '1 分钟前', '59 分钟前', '1 小时前', '47 小时前', '2 天前'],
  )
})

test('状态说明：不说“跑完了”，没动静的说状态未知', () => {
  const ago = NOW - 12 * 60_000
  assert.equal(describeState(make({ status: 'waiting' }), NOW, WORDS.zh), 'Claude 在等你批准或回答')
  assert.equal(describeState(make({ status: 'busy' }), NOW, WORDS.zh), '正在运行')
  assert.equal(describeState(make({ status: 'busy', heartbeatAt: OLD }), NOW, WORDS.zh), '状态未知')
  assert.equal(describeState(make({ lastTurn: turn(ago) }), NOW, WORDS.zh), '本轮已结束 · 12 分钟前')
  assert.equal(describeState(make({ lastTurn: { ...turn(ago), reason: 'aborted' } }), NOW, WORDS.zh), '被中断 · 12 分钟前')
  assert.equal(describeState(make({ lastTurn: { ...turn(ago), reason: 'error' } }), NOW, WORDS.zh), '出错 · 12 分钟前')
  assert.equal(describeState(make(), NOW, WORDS.zh), '还没有结果')
})

test('面板上的状态：说明要不要你跟进，时间用几点几分', () => {
  const ended = { lastTurn: turn(NOW - 5) }
  const at = new Date(NOW - 5)
  const time = [at.getHours(), at.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
  const status = fields => panelStatus(make(fields), NOW, WORDS.zh)
  assert.deepEqual(status(ended), { label: '待跟进', detail: `本轮已结束 ${time}`, needsFollowUp: true })
  assert.deepEqual(status({ ...ended, followedUpAt: NOW }), { label: '已跟进', detail: `本轮已结束 ${time}`, needsFollowUp: false })
  assert.deepEqual(status({ status: 'busy' }), { label: '运行中', detail: '', needsFollowUp: false })
  assert.deepEqual(status({ status: 'waiting' }), { label: '等你处理', detail: 'Claude 在等你批准或回答', needsFollowUp: false })
  assert.deepEqual(status({ status: 'busy', statusAt: OLD, heartbeatAt: OLD }), { label: '待跟进', detail: '状态未知', needsFollowUp: true })
  assert.deepEqual(status({}), { label: '还没有结果', detail: '', needsFollowUp: false })
})

test('草稿标记能存能读，写错类型的读不出来', () => {
  assert.equal(parseRecord(JSON.stringify(make({ isDraft: true }))).isDraft, true)
  assert.equal(parseRecord(JSON.stringify(make({ isDraft: 'x' }))), undefined)
  assert.equal(describeState(make({ isDraft: true }), NOW, WORDS.zh), '还没发出第一条消息')
})

test('英文界面里的状态', () => {
  const ago = NOW - 12 * 60_000
  assert.equal(describeState(make({ status: 'waiting' }), NOW, WORDS.en), 'Claude is waiting for your approval or answer')
  assert.equal(describeState(make({ lastTurn: turn(ago) }), NOW, WORDS.en), 'Turn ended · 12 min ago')
  assert.equal(agoText(3 * 24 * 60 * 60_000, WORDS.en), '3 days ago')
  assert.equal(panelStatus(make({ status: 'busy' }), NOW, WORDS.en).label, 'Running')
})
