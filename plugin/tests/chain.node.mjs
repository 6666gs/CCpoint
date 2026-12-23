import assert from 'node:assert/strict'
import test from 'node:test'

import { currentStep, markDone, markFirst, parseChain, setCurrent, stepPrompt } from '../lib/chain.ts'

const RAW = '✓ 先扫参数\n▶ 看效率\n  高于预期 → 做公差分析\n  低于预期 → 换结构\n整理成图'

test('解析出三步，缩进行归上一步', () => {
  const steps = parseChain(RAW)
  assert.deepEqual(steps.map(s => s.mark), ['done', 'current', 'none'])
  assert.deepEqual(steps.map(s => s.index), [0, 1, 2])
  assert.deepEqual(steps.map(s => s.text), ['先扫参数', '看效率', '整理成图'])
  assert.deepEqual(steps[1].notes, ['高于预期 → 做公差分析', '低于预期 → 换结构'])
})

test('全角空格和 Tab 也算缩进', () => {
  const steps = parseChain('一\n\u3000二\n\t三')
  assert.equal(steps.length, 1)
  assert.deepEqual(steps[0].notes, ['二', '三'])
})

test('识别输入法打出的变体符号', () => {
  assert.deepEqual(parseChain('✔ 一\n▶\uFE0F 二\n✓三').map(s => [s.mark, s.text]), [
    ['done', '一'],
    ['current', '二'],
    ['done', '三'],
  ])
})

test('中文输入法常打出的对勾和三角也认', () => {
  assert.deepEqual(parseChain('√ 一\n✅ 二\n☑️ 三\n► 四\n√五\n√2 倍带宽').map(s => [s.mark, s.text]), [
    ['done', '一'], ['done', '二'], ['done', '三'], ['current', '四'], ['done', '五'], ['none', '√2 倍带宽'],
  ])
})

test('第一行就缩进时当作一步，不丢内容', () => {
  assert.equal(parseChain('  孤行')[0].text, '孤行')
})

test('空文本没有步骤，空行不算步骤', () => {
  assert.deepEqual(parseChain(''), [])
  assert.equal(parseChain('一\n\n二').length, 2)
})

test('设为当前：旧的当前变回没有符号，已完成的不变', () => {
  assert.equal(
    setCurrent(RAW, 2),
    '✓ 先扫参数\n看效率\n  高于预期 → 做公差分析\n  低于预期 → 换结构\n▶ 整理成图',
  )
})

test('把已完成的步骤重新设为当前', () => {
  assert.equal(setCurrent('✓ 一\n▶ 二', 0), '▶ 一\n二')
})

test('手打了两个当前步骤：取第一个，再点一步后只剩一个', () => {
  assert.equal(currentStep('▶ 一\n▶ 二').text, '一')
  assert.equal(setCurrent('▶ 一\n▶ 二\n三', 2), '一\n二\n▶ 三')
})

test('标记完成不会移动当前步骤', () => {
  const next = markDone(RAW, 1)
  assert.equal(currentStep(next), undefined)
  assert.ok(next.includes('✓ 看效率'))
  assert.equal(currentStep(markDone(RAW, 2)).text, '看效率')
})

test('修改符号时，空行和缩进原样保留', () => {
  assert.equal(setCurrent('一\n\n  注\n二', 1), '一\n\n  注\n▶ 二')
})

test('序号越界时原样返回', () => {
  assert.equal(setCurrent('一', 9), '一')
  assert.equal(setCurrent('▶ 一', -1), '▶ 一')
  assert.equal(markDone('一', 9), '一')
})

test('填进输入框的文字不含符号', () => {
  assert.equal(stepPrompt(parseChain(RAW)[1]), '看效率\n高于预期 → 做公差分析\n低于预期 → 换结构')
})

test('一个符号都没有时，第一步就是当前步骤', () => {
  assert.equal(markFirst('一\n  注\n二'), '▶ 一\n  注\n二')
})

test('已经有符号，或者没有步骤时，不动文字', () => {
  for (const raw of ['✓ 一\n二', '一\n▶ 二', '', '\n']) {
    assert.equal(markFirst(raw), raw)
  }
})
