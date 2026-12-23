import assert from 'node:assert/strict'
import test from 'node:test'

import { currentPanel, rememberClose, resetPanel, typeInto } from '../hooks/panel-state.ts'
import { ensureRecord } from '../hooks/storage.ts'
import { fakeEngine } from './fake-engine.mjs'

const KEY = 'local_a1'
const engine = () => fakeEngine({ env: { HOME: '/h', CLAUDE_CODE_HOST_SESSION_ID: KEY } })
const isOpen = text => JSON.parse(text(`/h/.claude/ccpoint/auto/${KEY}.json`)).isPaneOpen

test('手动关掉面板会记住', async () => {
  const { $, text } = engine()
  await ensureRecord($, KEY, '甲', r => r)
  await rememberClose($, 'person')
  assert.equal(isOpen(text), false)
})

test('会话休眠或插件自己关掉的，不算手动', async () => {
  for (const kind of ['unload', 'plugin']) {
    const { $, text } = engine()
    await ensureRecord($, KEY, '甲', r => r)
    await rememberClose($, kind)
    assert.equal(isOpen(text), true, kind)
  }
})

test('空白会话同时画两次，仍然打开成编辑界面', async () => {
  const { $ } = engine()
  resetPanel()
  const [first, second] = await Promise.all([currentPanel($), currentPanel($)])
  assert.equal(first.isEditing, true)
  assert.equal(second.isEditing, true)
})

test('关面板时还有没存上的文字，会提醒', async () => {
  const { $, control, log } = engine()
  resetPanel()
  const { saver } = await currentPanel($)
  control.failWrites = 1
  typeInto($, 'chain', '重要')
  await saver.flush()
  log.toasts.length = 0
  await rememberClose($, 'person')
  assert.deepEqual(log.toasts, ['思维链还有内容没存上，正在重试，先别退出 Claude'])
})
