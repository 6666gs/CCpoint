import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'

import { appSessions, askAnew, folderName, openSession, sessionKey, sessionMeta } from '../hooks/host.ts'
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

const listed = (sessionId, fields = {}) => ({
  sessionId, title: '题', cwd: '/w/甲', state: 'idle', isRunning: false, lastActivityAt: '2026-12-22T11:00:00.000Z', ...fields,
})
beforeEach(() => askAnew())

const answering = answers => async (_, tool) => {
  const answer = answers[tool]
  if (answer instanceof Error) throw answer
  return { isError: answer === 'refused', content: [{ type: 'text', text: JSON.stringify(answer) }] }
}

test('全部会话：列表里没有自己，要另外查一次补上', async () => {
  const { $, control, log } = fakeEngine()
  control.mcp = answering({ list_sessions: [listed('local_b')], get_session: listed(HOST, { state: 'working' }) })
  const sessions = await appSessions($, HOST, [])
  assert.deepEqual(sessions.map(({ key, state }) => [key, state]), [[HOST, 'working'], ['local_b', 'idle']])
  assert.deepEqual(log.calls.map(([server, tool, args]) => [server, tool, args]).sort(), [
    ['ccd_session_mgmt', 'get_session', { session_id: HOST }],
    ['ccd_session_mgmt', 'list_sessions', { limit: 50 }],
  ])
})

test('全部会话：有一样没查到就整份不要，不能当作没有会话', async () => {
  const { $, control } = fakeEngine()
  const good = { list_sessions: [listed('local_b')], get_session: listed(HOST) }
  for (const bad of [
    { list_sessions: new Error('not connected') }, { get_session: new Error('not connected') },
    { list_sessions: 'refused' }, { get_session: 'refused' }, { list_sessions: 5 },
  ]) {
    control.mcp = answering({ ...good, ...bad })
    assert.equal(await appSessions($, HOST, []), undefined)
  }
  control.mcp = async () => ({ isError: false, content: [] })
  assert.equal(await appSessions($, HOST, []), undefined)
})

test('只有自己一个会话时，桌面版答的是一句话，不算查询失败', async () => {
  const { $, control } = fakeEngine()
  control.mcp = async (_, tool) => ({
    isError: false,
    content: [{ type: 'text', text: tool === 'get_session' ? JSON.stringify(listed(HOST)) : 'No other sessions found.\n\nNote.' }],
  })
  assert.deepEqual((await appSessions($, HOST, [])).map(({ key }) => key), [HOST])
})

// What Claude Code gives a plugin in place of an answer over its size limit. It
// also saves the whole of it as a file, each time, so asking on is no option.
const TOO_LONG = 'Error: result (239,163 characters across 5,634 lines) exceeds maximum allowed tokens. Output has been saved to /x.txt.'

test('回答太长被拒时，减半再问，并且记住，不再问那么多', async () => {
  const { $, control, log } = fakeEngine()
  control.mcp = async (_, tool, args) => ({
    isError: false,
    content: [{ type: 'text', text: tool === 'get_session' ? JSON.stringify(listed(HOST)) : args.limit > 20 ? TOO_LONG : JSON.stringify([listed('local_b')]) }],
  })
  assert.deepEqual((await appSessions($, HOST, [])).map(({ key }) => key), [HOST, 'local_b'])
  await appSessions($, HOST, [])
  const limits = log.calls.filter(([, tool]) => tool === 'list_sessions').map(([, , { limit }]) => limit)
  assert.deepEqual(limits, [50, 25, 12, 12])
})

test('怎么减都太长，就算没查到，也不会没完没了地问', async () => {
  const { $, control, log } = fakeEngine()
  control.mcp = async (_, tool) => ({ isError: false, content: [{ type: 'text', text: tool === 'get_session' ? JSON.stringify(listed(HOST)) : TOO_LONG }] })
  assert.equal(await appSessions($, HOST, []), undefined)
  const asked = log.calls.length
  assert.ok(asked <= 6)
  assert.equal(await appSessions($, HOST, []), undefined)
  assert.equal(log.calls.filter(([, tool]) => tool === 'list_sessions').length, asked - 1)
})

test('列表之外的会话单独补查；已经不在的跳过', async () => {
  const { $, control, log } = fakeEngine()
  control.mcp = async (_, tool, args) => {
    if (tool === 'list_sessions') return { isError: false, content: [{ type: 'text', text: JSON.stringify([listed('local_b')]) }] }
    return args.session_id === 'local_dead'
      ? { isError: true, content: [{ type: 'text', text: 'Session local_dead not found.' }] }
      : { isError: false, content: [{ type: 'text', text: JSON.stringify(listed(args.session_id)) }] }
  }
  const sessions = await appSessions($, HOST, [HOST, 'local_b', 'local_c', 'local_dead'])
  assert.deepEqual(sessions.map(({ key }) => key), [HOST, 'local_b', 'local_c'])
  assert.equal(log.calls.length, 4)
})
