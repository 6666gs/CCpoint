import { mock } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'

// Stands for the engine beneath the plugin: files with versions, the session's
// ids and the app's answers, and a record of what the plugin asked for.
export const KEY = 'local_a1'
export const CHAIN = `/h/.claude/ccpoint/chains/${KEY}.md`
export const BOARD = '/h/.claude/ccpoint/board.json'
export const WINDOW = '/h/.claude/ccpoint/window.json'
export const TURN = '/h/.claude/ccpoint/turn.json'
export const LANGUAGE = '/h/.claude/ccpoint/language.json'
export const AUTO = `/h/.claude/ccpoint/auto/${KEY}.json`

export type World = ReturnType<typeof world>

export function world(on: On, options: { now?: number; store?: Record<string, unknown>; meta?: unknown; languages?: string } = {}) {
  const files = new Map<string, { text: string; version: number }>()
  const asked = {
    toasts: [] as string[], runs: [] as (readonly string[])[], fills: [] as { text: string; mode?: string }[],
    copies: [] as string[], opened: [] as string[], focused: [] as string[], submits: 0, invalidations: 0, commands: {} as Record<string, string | undefined>, titles: [] as (string | undefined)[], lists: 0, logs: [] as string[],
  }
  const control = { isFilled: true, isWriteBroken: false, isReadBroken: false, isCopied: true, focusDeny: undefined as string | undefined, meta: options.meta ?? { title: '题' }, panes: [] as string[], status: 'idle' as 'idle' | 'busy' | 'waiting', isMetaStuck: false, turns: 1, rows: [] as SessionMessage[] | 'broken', sessions: [] as unknown, isListStuck: false, brokenPath: undefined as string | undefined, single: {} as Record<string, unknown> }
  let version = 0
  const put = (path: string, text: string) => { files.set(path, { text, version: (version += 1) }) }
  const missing = (path: string) => ({ deny: `fs call on ${path} failed: ENOENT` })

  const clock = mock.clock(on, { now: options.now ?? 1_000_000 })
  mock.env(on, { HOME: '/h', CLAUDE_CODE_HOST_SESSION_ID: KEY })
  mock.store(on, options.store)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.turns', () => ({ value: control.turns }))
  on('session.messages', (_, e) => (control.rows === 'broken' ? { deny: 'no session is bound' } : { value: control.rows.slice(-(e.last ?? 4096)) }) as never)
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: control.status } } }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }) as never)
  on('session.id', () => ({ value: 'cli-1' }))
  on('session.cwd', () => ({ value: '/w/项目甲' }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => { asked.submits += 1; return { text: e.text } })
  on('command.register', (_, e) => { asked.commands[e.name] = e.description; return { value: { command: e.name } } })
  on('ui.toast', (_, e) => { asked.toasts.push(String(e.text)); return { value: undefined } })
  on('ui.log', (_, e) => { asked.logs.push(e.text); return { value: undefined } })
  on('ui.open', (_, e) => { asked.opened.push(e.id); asked.titles.push(e.title); return { value: { isPlaced: true } } })
  on('ui.panes', () => ({
    value: control.panes.map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })),
  }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.focus', { plugin: '*' }, (_, e) => { asked.focused.push(String(e.element)); return control.focusDeny === undefined ? {} : { deny: control.focusDeny } })
  on('ui.invalidate', (_, e, next) => { asked.invalidations += 1; return next(e) })
  on('ui.copy', (_, e) => { asked.copies.push(e.text); return { value: control.isCopied ? { isCopied: true } : { isCopied: false, reason: 'refused' } } })
  on('prompt.fill', (_, e) => { asked.fills.push(e); return { isFilled: control.isFilled, text: '', cursor: 0 } })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'defaults') {
      return { value: { exitCode: 0, stdout: options.languages ?? '(\n    "zh-Hans-CN"\n)', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    asked.runs.push(e.argv)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_sessions') {
      asked.lists += 1
      if (control.isListStuck) return new Promise(() => undefined)
      return { value: { isError: control.sessions === 'broken', content: [{ type: 'text', text: JSON.stringify(control.sessions) }] } }
    }
    if (control.isMetaStuck) return new Promise(() => undefined)
    return { value: { isError: false, content: [{ type: 'text', text: JSON.stringify(control.single[String(e.args['session_id'])] ?? control.meta) }] } }
  })
  on('fs.stat', (_, e) => {
    if (control.isReadBroken) return { deny: 'fs call failed: EACCES' }
    const file = files.get(e.path)
    if (file === undefined) return missing(e.path)
    return { value: { kind: 'file', size: 1, mtimeMs: 1, isLink: false, version: file.version } }
  })
  on('fs.read', (_, e) => {
    if (e.path === control.brokenPath) return { deny: 'fs call failed: EACCES' }
    const file = files.get(e.path)
    return file === undefined ? missing(e.path) : { value: file.text }
  })
  on('fs.list', (_, e) => ({
    value: [...files.keys()].filter(path => path.startsWith(`${e.path}/`)).map(path => ({
      name: path.slice(e.path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false,
    })),
  }))
  on('fs.write', (_, e) => {
    if (control.isWriteBroken) return { deny: 'fs call failed: ENOSPC' }
    const standing = files.get(e.path)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== standing) return { value: { isSet: false, version: standing } }
    put(e.path, e.text)
    return { value: { isSet: true, version } }
  })

  return {
    clock, files, put, asked, control,
    text: (path: string) => files.get(path)?.text,
    board: () => JSON.parse(files.get(BOARD)?.text ?? 'null'),
    record: (key = KEY) => JSON.parse(files.get(`/h/.claude/ccpoint/auto/${key}.json`)?.text ?? 'null'),
  }
}
