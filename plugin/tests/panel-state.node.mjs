import assert from 'node:assert/strict'
import test from 'node:test'

import { rememberClose } from '../hooks/panel-state.ts'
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
