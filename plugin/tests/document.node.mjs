import assert from 'node:assert/strict'
import test from 'node:test'

import { isEmptyDocument, parseDocument, serializeDocument } from '../lib/document.ts'

const roundTrip = doc => parseDocument(serializeDocument(doc))

test('存盘再读回，两栏不变', () => {
  const doc = { why: '两行\n理由', chain: '▶ 一\n  注' }
  assert.deepEqual(roundTrip(doc), doc)
})

test('两栏都空也能往返', () => {
  assert.deepEqual(roundTrip({ why: '', chain: '' }), { why: '', chain: '' })
})

test('文件就是普通 Markdown', () => {
  assert.equal(serializeDocument({ why: '甲', chain: '乙' }), '# 为什么做\n\n甲\n\n# 思维链\n\n乙\n')
})

test('在“为什么做”里写了一行 # 思维链，两栏不串', () => {
  const doc = { why: '前\n# 思维链\n后', chain: '一' }
  assert.deepEqual(roundTrip(doc), doc)
  const escaped = { why: '\\# 思维链', chain: '# 思维链\n二' }
  assert.deepEqual(roundTrip(escaped), escaped)
})

test('正在打字时留下的首尾空行和缩进不丢', () => {
  const doc = { why: '', chain: '\n一\n  \n' }
  assert.deepEqual(roundTrip(doc), doc)
})

test('没有标题的文本整段当作思维链', () => {
  assert.deepEqual(parseDocument('随手写的\n第二行'), { why: '', chain: '随手写的\n第二行' })
})

test('Windows 换行读入后变成普通换行', () => {
  assert.deepEqual(parseDocument('# 为什么做\r\n\r\n甲\r\n\r\n# 思维链\r\n\r\n乙\r\n'), { why: '甲', chain: '乙' })
})

test('在别处改过、少了空行或第二个标题，也不丢字', () => {
  assert.deepEqual(parseDocument('# 为什么做\n甲\n# 思维链\n乙'), { why: '甲', chain: '乙' })
  assert.deepEqual(parseDocument('# 为什么做\n甲\n乙'), { why: '甲\n乙', chain: '' })
  assert.deepEqual(parseDocument('# 为什么做\n# 思维链'), { why: '', chain: '' })
})

test('只有空白也算空', () => {
  assert.equal(isEmptyDocument({ why: ' \n', chain: '\u3000' }), true)
  assert.equal(isEmptyDocument({ why: '', chain: '一' }), false)
})
