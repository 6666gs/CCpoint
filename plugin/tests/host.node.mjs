import assert from 'node:assert/strict'
import test from 'node:test'

import { folderName, openSession, sessionKey, sessionMeta } from '../hooks/host.ts'
import { fakeEngine } from './fake-engine.mjs'

const HOST = 'local_733cb01e-c332-4dfe-8493-cd82c886edca'
const reply = value => async () => ({ isError: false, content: [{ type: 'text', text: JSON.stringify(value) }] })

test('用桌面版的会话编号', async () => {
  const { $ } = fakeEngine({ env: { CLAUDE_CODE_HOST_SESSION_ID: HOST } })
  assert.equal(await sessionKey($), HOST)
})

test('编号不像编号时不用它，也不会变成别的路径', async () => {
  for (const bad of ['../../x', 'local_../x', '', undefined]) {
    const { $ } = fakeEngine({ env: { CLAUDE_CODE_HOST_SESSION_ID: bad } })
    assert.equal(await sessionKey($), 'cli-1')
  }
  await assert.rejects(sessionKey(fakeEngine({ sessionId: '../x' }).$))
})

test('文件夹名取最后一段', async () => {
  assert.equal(await folderName(fakeEngine().$), '项目甲')
})

test('跳转：打开对应会话的链接', async () => {
  const { $, log } = fakeEngine()
  await openSession($, HOST)
  assert.deepEqual(log.runs, [['open', `claude://claude.ai/epitaxy/${HOST}`]])
})

test('跳转失败或没有编号时，提示从侧边栏打开', async () => {
  const failed = fakeEngine()
  failed.control.exitCode = 1
  await openSession(failed.$, HOST)
  assert.equal(failed.log.toasts.length, 1)
  const terminal = fakeEngine()
  await openSession(terminal.$, 'cli-1')
  assert.equal(terminal.log.runs.length, 0)
  assert.equal(terminal.log.toasts.length, 1)
})

test('读取标题，并认出由其他会话开出来的子会话', async () => {
  const { $, control, log } = fakeEngine()
  control.mcp = reply({ title: '题', parentSessionId: 'local_b' })
  assert.deepEqual(await sessionMeta($, HOST), { title: '题', isChild: true })
  assert.deepEqual(log.calls[0], ['ccd_session_mgmt', 'get_session', { session_id: HOST }])
  control.mcp = reply({ title: '题', parentSessionId: 'local_b', detached: true })
  assert.equal((await sessionMeta($, HOST)).isChild, false)
})

test('读不到会话信息时，当作普通会话，没有标题', async () => {
  const { $, control } = fakeEngine()
  for (const mcp of [
    async () => { throw new Error('not connected') },
    async () => ({ isError: true, content: [{ type: 'text', text: 'no' }] }),
    async () => ({ isError: false, content: [{ type: 'text', text: '不是 JSON' }] }),
    async () => ({ isError: false, content: [] }),
    reply(null),
    reply({ title: 5 }),
  ]) {
    control.mcp = mcp
    assert.deepEqual(await sessionMeta($, HOST), { isChild: false })
  }
})

test('在会话里另外运行的 claude 不冒用外层会话的编号', async () => {
  const { $ } = fakeEngine({ env: { CLAUDE_CODE_HOST_SESSION_ID: HOST, CLAUDE_CODE_CHILD_SESSION: '1' } })
  assert.equal(await sessionKey($), 'cli-1')
})
