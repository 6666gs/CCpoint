import type { EngineInterface } from 'claude-code'

import { parseDocument, serializeDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { newRecord, parseRecord } from '../lib/record.ts'
import type { AutoRecord } from '../lib/record.ts'

// Two files per session, so that nothing automatic can ever write over what
// the person typed:
//   ~/.claude/ccpoint/chains/<key>.md   the person's words
//   ~/.claude/ccpoint/auto/<key>.json   what the plugin notes by itself

export type Disk = Pick<EngineInterface, 'fs' | 'env' | 'clock' | 'ui'>
export type SaveState = 'saved' | 'saving' | 'failed'
export type LoadedDocument = { readonly doc: ChainDocument; readonly version: number }
export type Saver = {
  readonly save: (doc: ChainDocument) => void
  readonly retry: () => void
  readonly state: () => SaveState
  readonly flush: () => Promise<void>
}

type Versioned = { readonly text: string; readonly version: number }

const MAX_ATTEMPTS = 5
const HALF_WRITTEN_WAIT_MS = 50

async function folderOf($: Disk, name: 'chains' | 'auto'): Promise<string> {
  const home = await $.env.get('HOME')
  if (home === undefined || home === '') {
    throw new Error('没有设置 HOME，不知道把思维链存到哪里')
  }

  return `${home.replace(/\/+$/u, '')}/.claude/ccpoint/${name}`
}

const isMissing = (error: unknown): boolean => /ENOENT/u.test(String(error))

// The version is taken before the text: a change between the two makes the
// next conditional write miss, which is safe, rather than land.
async function readVersioned($: Disk, path: string): Promise<Versioned | undefined> {
  try {
    const { version } = await $.fs.stat(path)
    if (version === undefined) {
      throw new Error(`读不到文件版本：${path}`)
    }

    return { version, text: await $.fs.read(path) }
  } catch (error) {
    if (isMissing(error)) {
      return undefined
    }
    throw error
  }
}

export async function loadDocument($: Disk, key: string): Promise<LoadedDocument> {
  const found = await readVersioned($, `${await folderOf($, 'chains')}/${key}.md`)

  return { doc: parseDocument(found?.text ?? ''), version: found?.version ?? 0 }
}

function stampOf(now: number): string {
  const date = new Date(now)
  const two = (part: number): string => String(part).padStart(2, '0')
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(two).join('')

  return `${day}-${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('')}`
}

async function keepOutsideCopy($: Disk, key: string, text: string): Promise<void> {
  const base = `${await folderOf($, 'chains')}/${key}.外部修改-${stampOf(await $.clock.now())}`
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const path = attempt === 1 ? `${base}.md` : `${base}-${attempt}.md`
    if ((await $.fs.write(path, text, { ifVersion: 0 })).isSet) {
      return
    }
  }
  throw new Error('别处修改的那一份没能另存')
}

// Writes `text` over the version last seen. Where the file moved on since, the
// other text is set aside first; only then does this one take its place.
async function writeKeepingBoth($: Disk, key: string, text: string, seen: number): Promise<number> {
  const path = `${await folderOf($, 'chains')}/${key}.md`
  let version = seen
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const result = await $.fs.write(path, text, { ifVersion: version })
    if (result.isSet) {
      return result.version
    }
    const outside = await readVersioned($, path)
    if (outside?.text === text) {
      return outside.version
    }
    if (outside !== undefined) {
      await keepOutsideCopy($, key, outside.text)
      $.ui.toast('这个文件在别处被改过，那一份已另存')
    }
    version = outside?.version ?? 0
  }
  throw new Error(`文件一直在变，试了 ${MAX_ATTEMPTS} 次都没存上`)
}

// One write at a time, always of the newest text. A failed text is kept and
// goes out with the next change or a retry.
export function createSaver(
  $: Disk,
  key: string,
  version: number,
  onChange: (state: SaveState) => void,
): Saver {
  let standing = version
  let pending: ChainDocument | undefined
  let state: SaveState = 'saved'
  let running: Promise<void> | undefined

  const move = (next: SaveState): void => {
    if (next !== state) {
      state = next
      onChange(next)
    }
  }

  const drain = async (): Promise<void> => {
    while (pending !== undefined) {
      const doc: ChainDocument = pending
      try {
        standing = await writeKeepingBoth($, key, serializeDocument(doc), standing)
      } catch (error) {
        $.ui.log(`CCpoint 没有保存成功：${String(error)}`)
        move('failed')

        return
      }
      if (pending === doc) {
        pending = undefined
      }
    }
    move('saved')
  }

  const start = (): void => {
    move('saving')
    running ??= drain().finally(() => {
      running = undefined
    })
  }

  return {
    save: doc => {
      pending = doc
      start()
    },
    retry: () => {
      if (pending !== undefined) {
        start()
      }
    },
    state: () => state,
    flush: async () => {
      await running
    },
  }
}

type Change = (record: AutoRecord) => AutoRecord

// Another session may change the same record at the same moment (the overview
// does), so each write holds only over the version it was worked out from.
async function changeRecord(
  $: Disk,
  key: string,
  change: Change,
  create: (() => Promise<AutoRecord>) | undefined,
): Promise<AutoRecord | undefined> {
  const path = `${await folderOf($, 'auto')}/${key}.json`
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const found = await readVersioned($, path)
    const standing = found === undefined ? undefined : parseRecord(found.text)
    const base = standing ?? (await create?.())
    if (base === undefined) {
      return undefined
    }
    const next = change(base)
    const result = await $.fs.write(path, JSON.stringify(next, null, 1), { ifVersion: found?.version ?? 0 })
    if (result.isSet) {
      return next
    }
  }
  throw new Error(`会话记录一直在变，试了 ${MAX_ATTEMPTS} 次都没写上：${key}`)
}

export function updateRecord($: Disk, key: string, change: Change): Promise<AutoRecord | undefined> {
  return changeRecord($, key, change, undefined)
}

export async function ensureRecord($: Disk, key: string, folder: string, change: Change): Promise<AutoRecord> {
  const create = async (): Promise<AutoRecord> => newRecord(key, folder, await $.clock.now())
  const record = await changeRecord($, key, change, create)
  if (record === undefined) {
    throw new Error(`会话记录没有建成：${key}`)
  }

  return record
}

// A record can be read while another session is half way through writing it, so
// one that does not parse gets a second look before it counts as unreadable.
async function readRecord($: Disk, path: string): Promise<AutoRecord | undefined> {
  const read = async (): Promise<AutoRecord | undefined> =>
    parseRecord(await $.fs.read(path).catch(() => ''))
  const first = await read()
  if (first !== undefined) {
    return first
  }
  await $.clock.sleep(HALF_WRITTEN_WAIT_MS)

  return read()
}

export async function loadRecord($: Disk, key: string): Promise<AutoRecord | undefined> {
  const found = await readVersioned($, `${await folderOf($, 'auto')}/${key}.json`)

  return found === undefined ? undefined : parseRecord(found.text)
}

export async function listRecords(
  $: Disk,
): Promise<{ readonly records: readonly AutoRecord[]; readonly unreadable: number }> {
  const folder = await folderOf($, 'auto')
  const entries = await $.fs.list(folder).catch((error: unknown) => {
    if (isMissing(error)) {
      return []
    }
    throw error
  })
  const names = entries.filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
  const read = await Promise.all(names.map(entry => readRecord($, `${folder}/${entry.name}`)))
  const records = read.filter(record => record !== undefined)

  return { records, unreadable: read.length - records.length }
}
