import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeEngine } from './fake-engine.mjs'

// Several sessions over the same files. Each has its own copy of the module, as
// it has its own process, so that nothing but the files can hold one back.
const WINDOW = '/h/.claude/ccpoint/window.json'
const BOARD = '/h/.claude/ccpoint/board.json'
const KEYS = ['local_a1', 'local_b2', 'local_c3', 'local_d4']

const listed = sessionId => ({
  sessionId, title: '题', cwd: '/w/甲', state: 'idle', isRunning: false, lastActivityAt: new Date(0).toISOString(),
})
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

let copies = 0

// `broken` ones cannot reach the app; one without a `local_` key is not run by it.
async function openSessions(world, keys, broken = []) {
  const ticks = []
  for (const key of keys) {
    const { startBoard } = await import(`../hooks/board.ts?copy=${(copies += 1)}`)
    startBoard({
      ...world.$,
      env: { get: async name => ({ HOME: '/h', CLAUDE_CODE_HOST_SESSION_ID: key.startsWith('local_') ? key : undefined })[name] },
      mcp: {
        call: async (...args) => {
          const answer = world.$.mcp.call(...args)
          if (broken.includes(key)) throw new Error('not connected')
          return answer
        },
      },
      clock: {
        ...world.$.clock,
        // No delay is waited for: the worst case is all of them at once.
        after: (_, fn) => { fn(); return { cancel: () => undefined } },
        every: (_, fn) => { ticks.push(fn); return { cancel: () => undefined } },
      },
    })
  }

  return ticks
}

// The window says every now and then that it is still open.
function seeWindow(world) {
  world.put(WINDOW, JSON.stringify({ seenAt: world.control.now, followed: {} }))
}

function openWorld() {
  const world = fakeEngine()
  world.control.mcp = async (_, tool, args) => {
    await settle()
    const answer = tool === 'get_session' ? listed(args.session_id) : KEYS.map(listed)
    return { isError: false, content: [{ type: 'text', text: JSON.stringify(answer) }] }
  }
  seeWindow(world)

  return world
}

const listsAsked = world => world.log.calls.filter(([, tool]) => tool === 'list_sessions').length

async function tickTogether(ticks) {
  ticks.forEach(tick => tick())
  await settle()
  await settle()
  await settle()
}

test('四个会话同时检查，只有一个去查', async () => {
  const world = openWorld()
  const ticks = await openSessions(world, KEYS)
  await tickTogether(ticks)
  assert.equal(listsAsked(world), 1)
  assert.equal(JSON.parse(world.text(BOARD)).updatedAt, world.control.now)
})

test('每五秒照样更新一次，每次都只有一个会话去查', async () => {
  const world = openWorld()
  const ticks = await openSessions(world, KEYS)
  for (let round = 1; round <= 4; round += 1) {
    world.control.now += 5_000
    await tickTogether(ticks)
    assert.equal(listsAsked(world), round)
    assert.equal(JSON.parse(world.text(BOARD)).updatedAt, world.control.now)
  }
})

test('去查的那个会话没了，下一次由别的会话接着查', async () => {
  const world = openWorld()
  const answer = world.control.mcp
  world.control.mcp = () => new Promise(() => undefined)
  await tickTogether(await openSessions(world, KEYS.slice(0, 1)))
  assert.equal(listsAsked(world), 1)
  world.control.mcp = answer
  world.control.now += 5_000
  await tickTogether(await openSessions(world, KEYS.slice(1)))
  assert.equal(listsAsked(world), 2)
  assert.equal(JSON.parse(world.text(BOARD)).updatedAt, world.control.now)
})

test('总是先抢到的会话一直查不到：别的会话很快接上，它越试越少', async () => {
  const world = openWorld()
  const ticks = await openSessions(world, KEYS, KEYS.slice(0, 1))
  const updated = []
  for (let round = 1; round <= 24; round += 1) {
    world.control.now += 5_000
    seeWindow(world)
    await tickTogether(ticks)
    updated.push(JSON.parse(world.text(BOARD) ?? '{}').updatedAt === world.control.now)
  }
  assert.equal(updated[1], true)
  assert.ok(updated.filter(Boolean).length >= 19, `24 轮里只更新了 ${updated.filter(Boolean).length} 轮`)
  assert.ok(!updated.some((isUpdated, round) => !isUpdated && updated[round + 1] === false), '连着两轮没更新')
})

test('不在桌面版里的会话不去查，也不占位置', async () => {
  const world = openWorld()
  await tickTogether(await openSessions(world, ['cli-1']))
  assert.equal(world.log.calls.length, 0)
  assert.equal(world.text('/h/.claude/ccpoint/turn.json'), undefined)
})
