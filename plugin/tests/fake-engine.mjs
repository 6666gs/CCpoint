// The slice of `$` the storage and host modules use, in memory. Files carry a
// version that moves on every write, as `$.fs` keeps one.
export function fakeEngine({ env = { HOME: '/h' }, now = Date.UTC(2026, 11, 22, 4, 5, 6), sessionId = 'cli-1', ...rest } = {}) {
  // What macOS lists as the person's languages; undefined where it cannot say.
  const languages = 'languages' in rest ? rest.languages : '(\n    "zh-Hans-CN"\n)\n'
  const files = new Map()
  const log = { writes: [], toasts: [], logs: [], runs: [], calls: [], timers: [], languageAsks: 0 }
  const control = { failWrites: 0, beforeWrite: undefined, now, mcp: undefined, exitCode: 0 }
  let version = 0
  const put = (path, text) => files.set(path, { text, version: (version += 1) })
  const missing = path => Object.assign(new Error(`fs call on ${path} failed: ENOENT`))

  const $ = {
    env: { get: async name => env[name] },
    clock: {
      now: async () => control.now,
      after: (ms, fn) => {
        const timer = { ms, fn, isCancelled: false, cancel: () => { timer.isCancelled = true } }
        log.timers.push(timer)
        return timer
      },
    },
    session: { id: async () => sessionId, cwd: async () => '/w/项目甲' },
    ui: { toast: text => log.toasts.push(text), log: text => log.logs.push(text), invalidate: () => undefined },
    process: {
      run: async argv => {
        if (argv[0] === 'defaults') {
          log.languageAsks += 1
          return { exitCode: languages === undefined ? 1 : 0, stdout: languages ?? '', stderr: '' }
        }
        log.runs.push(argv)
        return { exitCode: control.exitCode, stdout: '', stderr: '' }
      },
    },
    mcp: {
      call: async (...args) => {
        log.calls.push(args)
        return control.mcp(...args)
      },
    },
    fs: {
      stat: async path => {
        if (!files.has(path)) throw missing(path)
        return { kind: 'file', version: files.get(path).version }
      },
      read: async path => {
        if (!files.has(path)) throw missing(path)
        return files.get(path).text
      },
      list: async path => {
        const inside = [...files.keys()].filter(name => name.startsWith(`${path}/`))
        if (inside.length === 0) throw missing(path)
        return inside.map(name => ({ name: name.slice(path.length + 1), kind: 'file' }))
      },
      write: async (path, text, options) => {
        await Promise.resolve()
        await control.beforeWrite?.(path, text)
        if (control.failWrites > 0) {
          control.failWrites -= 1
          throw new Error('fs call failed: ENOSPC')
        }
        const standing = files.get(path)?.version ?? 0
        if (options?.ifVersion !== undefined && options.ifVersion !== standing) {
          return { isSet: false, version: standing }
        }
        put(path, text)
        log.writes.push({ path, text })
        return options === undefined ? undefined : { isSet: true, version: files.get(path).version }
      },
    },
  }

  return { $, files, put, log, control, text: path => files.get(path)?.text }
}
