import type { EngineInterface, Timer } from 'claude-code'

import { parseTurn, serializeBoard } from '../lib/board.ts'
import type { Board } from '../lib/board.ts'
import { parseDocument, serializeDocument } from '../lib/document.ts'
import type { ChainDocument } from '../lib/document.ts'
import { newRecord, parseRecord } from '../lib/record.ts'
import type { AutoRecord } from '../lib/record.ts'
import { language, words } from './words.ts'

// Two files per session, so that nothing automatic can ever write over what
// the person typed:
//   ~/.claude/ccpoint/chains/<key>.md   the person's words
//   ~/.claude/ccpoint/auto/<key>.json   what the plugin notes by itself
// And two for the control window outside the app, each written by one side:
//   ~/.claude/ccpoint/board.json        every session at a glance, by the plugin
//   ~/.claude/ccpoint/window.json       that it is open and what it marked, by it
// One that either side writes, whichever the person last picked in:
//   ~/.claude/ccpoint/language.json     the language to speak, once picked
// And one between the sessions themselves:
//   ~/.claude/ccpoint/turn.json         when one last set out to update the board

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
const RETRY_MS = 5_000

async function rootOf($: Pick<Disk, 'env'>): Promise<string> {
  const home = await $.env.get('HOME')
  if (home === undefined || home === '') {
    throw new Error(words().cause.noHome)
  }

  return `${home.replace(/\/+$/u, '')}/.claude/ccpoint`
}

async function folderOf($: Pick<Disk, 'env'>, name: 'chains' | 'auto'): Promise<string> {
  return `${await rootOf($)}/${name}`
}

const isMissing = (error: unknown): boolean => /ENOENT/u.test(String(error))

// The version is taken before the text: a change between the two makes the
// next conditional write miss, which is safe, rather than land.
async function readVersioned($: Disk, path: string): Promise<Versioned | undefined> {
  try {
    const { version } = await $.fs.stat(path)
    if (version === undefined) {
      throw new Error(`${words().cause.noVersion}: ${path}`)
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
  const base = `${await folderOf($, 'chains')}/${key}.${words().outsideCopy}-${stampOf(await $.clock.now())}`
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const path = attempt === 1 ? `${base}.md` : `${base}-${attempt}.md`
    if ((await $.fs.write(path, text, { ifVersion: 0 })).isSet) {
      return
    }
  }
  throw new Error(words().cause.outsideNotKept)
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
      $.ui.toast(words().outsideKept)
    }
    version = outside?.version ?? 0
  }
  throw new Error(words().cause.chainKeepsChanging(MAX_ATTEMPTS))
}

// One rolling copy of the text as it was before much of it went at once.
export async function keepPrevious($: Disk, key: string, doc: ChainDocument): Promise<void> {
  await $.fs.write(`${await folderOf($, 'chains')}/${key}.${words().previousCopy}.md`, serializeDocument(doc, language()))
}

// One write at a time, always of the newest text. A text that did not land is
// kept and tried again until it does; `onChange` hears of the first failure and
// of its end, not of every save in between.
export function createSaver(
  $: Disk,
  key: string,
  version: number,
  onChange: (state: 'failed' | 'saved') => void,
): Saver {
  let standing = version
  let pending: ChainDocument | undefined
  let state: SaveState = 'saved'
  let isFailing = false
  let running: Promise<void> | undefined
  let retryTimer: Timer | undefined

  const fail = (error: unknown): void => {
    state = 'failed'
    $.ui.log(`${words().log.save}${String(error)}`)
    retryTimer ??= $.clock.after(RETRY_MS, () => {
      retryTimer = undefined
      retry()
    })
    if (!isFailing) {
      isFailing = true
      $.ui.toast(words().savingFailed)
      onChange('failed')
    }
  }

  const succeed = (): void => {
    state = 'saved'
    retryTimer?.cancel()
    retryTimer = undefined
    if (isFailing) {
      isFailing = false
      onChange('saved')
    }
  }

  const drain = async (): Promise<void> => {
    while (pending !== undefined) {
      const doc: ChainDocument = pending
      try {
        standing = await writeKeepingBoth($, key, serializeDocument(doc, language()), standing)
      } catch (error) {
        fail(error)

        return
      }
      if (pending === doc) {
        pending = undefined
      }
    }
    succeed()
  }

  const start = (): void => {
    state = 'saving'
    running ??= drain().finally(() => {
      running = undefined
    })
  }

  const retry = (): void => {
    if (pending !== undefined) {
      start()
    }
  }

  return {
    save: doc => {
      pending = doc
      start()
    },
    retry,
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
  throw new Error(`${words().cause.recordKeepsChanging(MAX_ATTEMPTS)}: ${key}`)
}

export function updateRecord($: Disk, key: string, change: Change): Promise<AutoRecord | undefined> {
  return changeRecord($, key, change, undefined)
}

export async function ensureRecord($: Disk, key: string, folder: string, change: Change): Promise<AutoRecord> {
  const create = async (): Promise<AutoRecord> => newRecord(key, folder, await $.clock.now())
  const record = await changeRecord($, key, change, create)
  if (record === undefined) {
    throw new Error(`${words().cause.recordNotMade}: ${key}`)
  }

  return record
}

// A record can be read while another session is half way through writing it, so
// one that does not parse gets a second look before it counts as unreadable.
async function readRecord($: Disk, path: string): Promise<AutoRecord | undefined> {
  const read = async (): Promise<AutoRecord | undefined> =>
    parseRecord(await $.fs.read(path).catch(() => ''))

  return (await read()) ?? read()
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

export async function loadShared($: Disk, name: 'board' | 'window' | 'turn' | 'language'): Promise<Versioned | undefined> {
  return readVersioned($, `${await rootOf($)}/${name}.json`)
}

export async function saveLanguage($: Disk, text: string): Promise<void> {
  await $.fs.write(`${await rootOf($)}/language.json`, text)
}

// True for one session alone, however many ask at the same moment: a write that
// names a version lands for only one of them. The turn runs out by itself, so a
// session that is gone holds nobody up. The clock is read after the file, or a
// turn taken in between would seem to lie ahead.
export async function takeTurn($: Disk, lasts: number): Promise<boolean> {
  const standing = await loadShared($, 'turn')
  const takenAt = parseTurn(standing?.text ?? '')
  const now = await $.clock.now()
  if (takenAt !== undefined && now >= takenAt && now - takenAt < lasts) {
    return false
  }
  const path = `${await rootOf($)}/turn.json`

  return (await $.fs.write(path, JSON.stringify({ at: now }), { ifVersion: standing?.version ?? 0 })).isSet
}

// False where another session got there first: its board is as good as this one.
export async function saveBoard($: Disk, board: Board, version: number): Promise<boolean> {
  return (await $.fs.write(`${await rootOf($)}/board.json`, serializeBoard(board), { ifVersion: version })).isSet
}
