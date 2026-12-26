import type { EngineInterface } from 'claude-code'

import { parseSessions } from '../lib/board.ts'
import type { AppSession } from '../lib/board.ts'
import { words } from './words.ts'

// What only the desktop app knows about a session: its own id for it, its
// title, whether another session started it, and how to bring it to the front.

export type SessionMeta = { readonly title?: string; readonly isChild: boolean }

const HOST_KEY = /^local_[0-9a-f-]+$/u
const PLAIN_KEY = /^[\w-]+$/u
const SESSIONS_ASKED = 50
const FEWEST_ASKED = 10
const EXTRA_ASKED = 20
const NO_OTHERS = /^No other sessions found/u
// In place of an answer over its size limit, Claude Code gives this and saves
// the whole answer as a file in the session's folder, every single time.
const TOO_LONG = /^Error: result .* exceeds maximum allowed/u
const SESSION_LINK = 'claude://claude.ai/epitaxy/'

// The app's id for this session, missing where the app does not run it. A
// `claude` run from a command of this session inherits the id, and must not
// write in this session's name.
export async function hostKey($: Pick<EngineInterface, 'env'>): Promise<string | undefined> {
  const host = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  const isNested = (await $.env.get('CLAUDE_CODE_CHILD_SESSION')) !== undefined

  return !isNested && host !== undefined && HOST_KEY.test(host) ? host : undefined
}

// The key names files, so nothing that could be a path gets through.
export async function sessionKey($: Pick<EngineInterface, 'env' | 'session'>): Promise<string> {
  const host = await hostKey($)
  if (host !== undefined) {
    return host
  }
  const id = await $.session.id()
  if (!PLAIN_KEY.test(id)) {
    throw new Error(words().cause.noKey)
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
    $.ui.toast(words().notJumped)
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

// How many sessions to ask for: fewer once an answer was too long, and none once
// even the fewest were.
let sessionsAsked = SESSIONS_ASKED

export function askAnew(): void {
  sessionsAsked = SESSIONS_ASKED
}

type Asker = Pick<EngineInterface, 'mcp'>

async function askOne($: Asker, key: string): Promise<readonly AppSession[] | undefined> {
  const result = await $.mcp.call('ccd_session_mgmt', 'get_session', { session_id: key })

  return result.isError ? undefined : parseSessions(result.content[0]?.text ?? '')
}

async function askList($: Asker): Promise<readonly AppSession[] | undefined> {
  while (sessionsAsked >= FEWEST_ASKED) {
    const limit = sessionsAsked
    const result = await $.mcp.call('ccd_session_mgmt', 'list_sessions', { limit })
    const text = result.content[0]?.text ?? ''
    if (!TOO_LONG.test(text)) {
      return result.isError ? undefined : NO_OTHERS.test(text) ? [] : parseSessions(text)
    }
    sessionsAsked = Math.min(sessionsAsked, Math.floor(limit / 2))
  }

  return undefined
}

// The app's list leaves out the session that asks, and all but the latest; the
// ones `wanted` beyond it are asked for by themselves. Undefined unless the app
// answered, so that a session is never missing without a word.
export async function appSessions(
  $: Asker,
  here: string,
  wanted: readonly string[],
): Promise<readonly AppSession[] | undefined> {
  try {
    const [own, others] = await Promise.all([askOne($, here), askList($)])
    if (own === undefined || others === undefined) {
      return undefined
    }
    const latest = [...own, ...others]
    const beyond = wanted.filter(key => key !== here && !latest.some(session => session.key === key))
    const extra = await Promise.all(beyond.slice(0, EXTRA_ASKED).map(key => askOne($, key)))

    return [...latest, ...extra.flatMap(found => found ?? [])]
  } catch {
    return undefined
  }
}
