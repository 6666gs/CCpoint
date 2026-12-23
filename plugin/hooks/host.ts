import type { EngineInterface } from 'claude-code'

import { parseSessions } from '../lib/board.ts'
import type { AppSession } from '../lib/board.ts'

// What only the desktop app knows about a session: its own id for it, its
// title, whether another session started it, and how to bring it to the front.

export type SessionMeta = { readonly title?: string; readonly isChild: boolean }

const HOST_KEY = /^local_[0-9a-f-]+$/u
const PLAIN_KEY = /^[\w-]+$/u
// As many as the app has states for: a session waits however old it is.
const SESSIONS_ASKED = 500
const NO_OTHERS = /^No other sessions found/u
const SESSION_LINK = 'claude://claude.ai/epitaxy/'

// The key names files, so nothing that could be a path gets through. A `claude`
// run from a command of this session inherits the app's id for it, and must not
// write in this session's name.
export async function sessionKey($: Pick<EngineInterface, 'env' | 'session'>): Promise<string> {
  const host = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  const isNested = (await $.env.get('CLAUDE_CODE_CHILD_SESSION')) !== undefined
  if (!isNested && host !== undefined && HOST_KEY.test(host)) {
    return host
  }
  const id = await $.session.id()
  if (!PLAIN_KEY.test(id)) {
    throw new Error('这个会话没有可用的编号')
  }

  return id
}

export async function folderName($: Pick<EngineInterface, 'session'>): Promise<string> {
  const cwd = await $.session.cwd()

  return cwd.split('/').filter(Boolean).pop() ?? cwd
}

export async function openSession($: Pick<EngineInterface, 'process' | 'ui'>, key: string): Promise<void> {
  const isOpened =
    HOST_KEY.test(key) &&
    (await $.process.run(['open', `${SESSION_LINK}${key}`]).then(
      result => result.exitCode === 0,
      () => false,
    ))
  if (!isOpened) {
    $.ui.toast('没能跳转过去，请从侧边栏打开这个会话')
  }
}

function readMeta(text: string): SessionMeta {
  const value: unknown = JSON.parse(text)
  if (typeof value !== 'object' || value === null) {
    return { isChild: false }
  }
  const fields = value as Readonly<Record<string, unknown>>
  const isChild = typeof fields['parentSessionId'] === 'string' && fields['detached'] !== true

  return typeof fields['title'] === 'string' ? { title: fields['title'], isChild } : { isChild }
}

// Best effort: a version of the app that no longer answers costs the title,
// nothing else.
export async function sessionMeta($: Pick<EngineInterface, 'mcp'>, key: string): Promise<SessionMeta> {
  try {
    const result = await $.mcp.call('ccd_session_mgmt', 'get_session', { session_id: key })

    return result.isError ? { isChild: false } : readMeta(result.content[0]?.text ?? '')
  } catch {
    return { isChild: false }
  }
}

type Question = { readonly tool: string; readonly args: Readonly<Record<string, unknown>> }

async function askSessions(
  $: Pick<EngineInterface, 'mcp'>,
  { tool, args }: Question,
): Promise<readonly AppSession[] | undefined> {
  const result = await $.mcp.call('ccd_session_mgmt', tool, args)

  const text = result.content[0]?.text ?? ''
  if (result.isError) {
    return undefined
  }

  return NO_OTHERS.test(text) ? [] : parseSessions(text)
}

// The app's list leaves out the session that asks. Undefined unless both
// answers came, so that a session is never missing without a word.
export async function appSessions(
  $: Pick<EngineInterface, 'mcp'>,
  here: string,
): Promise<readonly AppSession[] | undefined> {
  try {
    const [own, others] = await Promise.all([
      askSessions($, { tool: 'get_session', args: { session_id: here } }),
      askSessions($, { tool: 'list_sessions', args: { limit: SESSIONS_ASKED } }),
    ])

    return own === undefined || others === undefined ? undefined : [...own, ...others]
  } catch {
    return undefined
  }
}
