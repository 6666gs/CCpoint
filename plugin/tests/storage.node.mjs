import assert from 'node:assert/strict'
import test from 'node:test'

import { serializeDocument } from '../lib/document.ts'
import { newRecord } from '../lib/record.ts'
import {
  createSaver, ensureRecord, keepPrevious, listRecords, loadDocument, loadShared, saveBoard, takeTurn, updateRecord,
} from '../hooks/storage.ts'
import { fakeEngine } from './fake-engine.mjs'

const KEY = 'local_a1'
const CHAIN = `/h/.claude/ccpoint/chains/${KEY}.md`
const AUTO = `/h/.claude/ccpoint/auto/${KEY}.json`
const doc = chain => ({ why: '理由', chain })
const conflicts = files => [...files.keys()].filter(path => path.includes('外部修改'))

test('没有文件时读到空内容，版本为 0', async () => {
  const { $ } = fakeEngine()
  assert.deepEqual(await loadDocument($, KEY), { doc: { why: '', chain: '' }, version: 0 })
})

test('读不出来时报错，不当成空内容', async () => {
  const { $ } = fakeEngine()
  $.fs.stat = async () => { throw new Error('fs call failed: EACCES') }
  await assert.rejects(loadDocument($, KEY), /EACCES/)
})

test('连续保存三次：最后写的是第三次，写入不超过两次', async () => {
  const { $, log, text } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  saver.save(doc('一')); saver.save(doc('二')); saver.save(doc('三'))
  await saver.flush()
  assert.equal(text(CHAIN), serializeDocument(doc('三'), 'zh'))
  assert.ok(log.writes.length <= 2, `写了 ${log.writes.length} 次`)
  assert.equal(saver.state(), 'saved')
})

test('写不进去时标为失败，重试后写入最新内容', async () => {
  const { $, control, text } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  control.failWrites = 1
  saver.save(doc('重要'))
  await saver.flush()
  assert.equal(saver.state(), 'failed')
  assert.equal(text(CHAIN), undefined)
  saver.retry()
  await saver.flush()
  assert.equal(saver.state(), 'saved')
  assert.equal(text(CHAIN), serializeDocument(doc('重要'), 'zh'))
})

test('失败后继续打字，也会自动存上最新内容', async () => {
  const { $, control, text } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  control.failWrites = 1
  saver.save(doc('一'))
  await saver.flush()
  saver.save(doc('一二'))
  await saver.flush()
  assert.equal(text(CHAIN), serializeDocument(doc('一二'), 'zh'))
})

test('没有失败时重试什么也不做', async () => {
  const { $, log } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  saver.retry()
  await saver.flush()
  assert.equal(log.writes.length, 0)
})

test('别处改过文件：两份都留下，并提示', async () => {
  const { $, put, files, log, text } = fakeEngine()
  put(CHAIN, serializeDocument(doc('原来'), 'zh'))
  const { version } = await loadDocument($, KEY)
  put(CHAIN, '在别处改的')
  const saver = createSaver($, KEY, version, () => undefined)
  saver.save(doc('面板里的'))
  await saver.flush()
  assert.equal(text(CHAIN), serializeDocument(doc('面板里的'), 'zh'))
  assert.equal(conflicts(files).length, 1)
  assert.match(conflicts(files)[0], /local_a1\.外部修改-\d{8}-\d{6}\.md$/)
  assert.equal(text(conflicts(files)[0]), '在别处改的')
  assert.deepEqual(log.toasts, ['这个文件在别处被改过，那一份已另存'])
})

test('同一秒里冲突两次，两份都留下', async () => {
  const { $, put, files, text } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  put(CHAIN, '外部一')
  saver.save(doc('甲')); await saver.flush()
  put(CHAIN, '外部二')
  saver.save(doc('乙')); await saver.flush()
  assert.deepEqual(conflicts(files).map(text).sort(), ['外部一', '外部二'])
})

test('别处的内容和要存的一样，不算冲突', async () => {
  const { $, put, files } = fakeEngine()
  put(CHAIN, serializeDocument(doc('同'), 'zh'))
  const saver = createSaver($, KEY, 0, () => undefined)
  saver.save(doc('同'))
  await saver.flush()
  assert.equal(conflicts(files).length, 0)
  assert.equal(saver.state(), 'saved')
})

test('文件在别处被删掉，重新写出来', async () => {
  const { $, put, files, text } = fakeEngine()
  put(CHAIN, serializeDocument(doc('原来'), 'zh'))
  const { version } = await loadDocument($, KEY)
  files.delete(CHAIN)
  const saver = createSaver($, KEY, version, () => undefined)
  saver.save(doc('还在'))
  await saver.flush()
  assert.equal(text(CHAIN), serializeDocument(doc('还在'), 'zh'))
})

test('备份外部内容失败时，不覆盖原文件', async () => {
  const { $, put, control, text } = fakeEngine()
  put(CHAIN, '在别处改的')
  const saver = createSaver($, KEY, 0, () => undefined)
  control.beforeWrite = path => { if (path.includes('外部修改')) throw new Error('fs call failed: ENOSPC') }
  saver.save(doc('面板里的'))
  await saver.flush()
  assert.equal(saver.state(), 'failed')
  assert.equal(text(CHAIN), '在别处改的')
})

test('没有记录时，更新不会新建文件', async () => {
  const { $, files } = fakeEngine()
  assert.equal(await updateRecord($, KEY, r => r), undefined)
  assert.equal(files.size, 0)
})

test('新建记录，再次调用只更新', async () => {
  const { $, control, text } = fakeEngine()
  await ensureRecord($, KEY, '项目甲', r => r)
  control.now += 5
  await ensureRecord($, KEY, '别的', r => ({ ...r, title: '题' }))
  const record = JSON.parse(text(AUTO))
  assert.equal(record.folder, '项目甲')
  assert.equal(record.title, '题')
  assert.equal(record.statusAt, control.now - 5)
})

test('两边同时改同一条记录，两处修改都在', async () => {
  const { $, text } = fakeEngine()
  await ensureRecord($, KEY, '项目甲', r => r)
  const lastTurn = { answer: '好了', reason: 'answer', endedAt: 9 }
  await Promise.all([
    updateRecord($, KEY, r => ({ ...r, lastTurn })),
    updateRecord($, KEY, r => ({ ...r, followedUpAt: 7 })),
  ])
  const record = JSON.parse(text(AUTO))
  assert.deepEqual(record.lastTurn, lastTurn)
  assert.equal(record.followedUpAt, 7)
})

test('一直抢不到时报错，不会假装成功', async () => {
  const { $, put, control } = fakeEngine()
  await ensureRecord($, KEY, '项目甲', r => r)
  const raw = JSON.stringify(newRecord(KEY, '项目甲', 1))
  control.beforeWrite = path => put(path, raw)
  await assert.rejects(updateRecord($, KEY, r => ({ ...r, title: '题' })), /5/)
})

test('损坏的记录：更新时跳过，新建时重写', async () => {
  const { $, put, text } = fakeEngine()
  put(AUTO, '{坏的')
  assert.equal(await updateRecord($, KEY, r => r), undefined)
  await ensureRecord($, KEY, '项目甲', r => r)
  assert.equal(JSON.parse(text(AUTO)).key, KEY)
})

test('列出记录：坏的只计数，不影响其他', async () => {
  const { $, put } = fakeEngine()
  put('/h/.claude/ccpoint/auto/a.json', JSON.stringify(newRecord('a', '甲', 1)))
  put('/h/.claude/ccpoint/auto/b.json', '{坏的')
  put('/h/.claude/ccpoint/auto/c.json', JSON.stringify(newRecord('c', '丙', 1)))
  put('/h/.claude/ccpoint/auto/.DS_Store', 'x')
  const { records, unreadable } = await listRecords($)
  assert.deepEqual(records.map(r => r.key).sort(), ['a', 'c'])
  assert.equal(unreadable, 1)
})

test('正好读到写了一半的记录，再读一次就好', async () => {
  const { $, put } = fakeEngine()
  put('/h/.claude/ccpoint/auto/a.json', JSON.stringify(newRecord('a', '甲', 1)))
  const { read } = $.fs
  let isFirst = true
  $.fs.read = async path => {
    const text = await read(path)
    if (!isFirst) return text
    isFirst = false
    return text.slice(0, 8)
  }
  assert.deepEqual(await listRecords($).then(r => [r.records.length, r.unreadable]), [1, 0])
})

test('数据文件夹还不存在时，列表为空', async () => {
  const { $ } = fakeEngine()
  assert.deepEqual(await listRecords($), { records: [], unreadable: 0 })
})

test('没有 HOME 时报错，不乱写', async () => {
  const { $ } = fakeEngine({ env: {} })
  await assert.rejects(loadDocument($, KEY), /HOME/)
})

const PREVIOUS = `/h/.claude/ccpoint/chains/${KEY}.上一版.md`

test('没存上时提示一次，并自动重试到存上为止', async () => {
  const { $, control, log, text } = fakeEngine()
  const saver = createSaver($, KEY, 0, () => undefined)
  control.failWrites = 2
  saver.save(doc('重要'))
  await saver.flush()
  assert.equal(log.timers.length, 1)
  log.timers[0].fn()
  await saver.flush()
  assert.equal(saver.state(), 'failed')
  log.timers[1].fn()
  await saver.flush()
  assert.equal(saver.state(), 'saved')
  assert.equal(text(CHAIN), serializeDocument(doc('重要'), 'zh'))
  assert.deepEqual(log.toasts, ['思维链没有保存成功，会自动重试'])
})

test('一直失败时，状态变化只通知一次', async () => {
  const { $, control } = fakeEngine()
  const seen = []
  const saver = createSaver($, KEY, 0, state => seen.push(state))
  control.failWrites = 3
  for (const chain of ['一', '一二', '一二三']) {
    saver.save(doc(chain))
    await saver.flush()
  }
  saver.save(doc('一二三四'))
  await saver.flush()
  assert.deepEqual(seen, ['failed', 'saved'])
})

test('留下上一版', async () => {
  const { $, text } = fakeEngine()
  await keepPrevious($, KEY, doc('很长的上一版'))
  assert.equal(text(PREVIOUS), serializeDocument(doc('很长的上一版'), 'zh'))
})

test('看板：没有时读不到，写入带版本，别的会话抢先就不写', async () => {
  const { $, text } = fakeEngine()
  assert.equal(await loadShared($, 'board'), undefined)
  const board = updatedAt => ({ version: 1, updatedAt, rows: [] })
  assert.equal(await saveBoard($, board(1), 0), true)
  assert.equal(await saveBoard($, board(2), 0), false)
  const found = await loadShared($, 'board')
  assert.deepEqual(JSON.parse(found.text), board(1))
  assert.equal(await saveBoard($, board(3), found.version), true)
  assert.deepEqual(JSON.parse(text('/h/.claude/ccpoint/board.json')), board(3))
})

test('轮到谁更新看板：同时来抢，只有一个抢到；过了时限才能再抢', async () => {
  const { $, control } = fakeEngine()
  const together = () => Promise.all([1, 2, 3, 4].map(() => takeTurn($, 4_000)))
  assert.equal((await together()).filter(Boolean).length, 1)
  control.now += 3_999
  assert.equal((await together()).filter(Boolean).length, 0)
  control.now += 1
  assert.equal((await together()).filter(Boolean).length, 1)
})

test('轮到谁更新看板：文件坏了，或者时间在将来，照样能抢到', async () => {
  const { $, put, control } = fakeEngine()
  for (const text of ['{"a', '[]', '{"at":"1"}', JSON.stringify({ at: control.now + 9_000_000 })]) {
    put('/h/.claude/ccpoint/turn.json', text)
    assert.equal(await takeTurn($, 4_000), true)
  }
})
