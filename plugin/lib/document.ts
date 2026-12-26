// The person's own file: plain Markdown with two headings, readable and
// editable anywhere. Whatever it holds, reading it never drops a word.

import type { Language } from './language.ts'

export type ChainDocument = { readonly why: string; readonly chain: string }

// A file is written with the headings of the language spoken then, and read
// with whichever it begins with: only that pair counts in it, so that a line
// which happens to read like another language's heading stays the person's.
// These are the file's format, not words of the interface: files already
// written hold them, so none may ever change.
type Headings = { readonly why: string; readonly chain: string }

const HEADINGS: Readonly<Record<Language, Headings>> = {
  zh: { why: '# 为什么做', chain: '# 思维链' },
  en: { why: '# Why', chain: '# Steps' },
}

// A line of the first part that reads as the second heading is kept behind a
// backslash, as Markdown itself escapes one.
const withoutBackslashes = (line: string): string => line.replace(/^\\+/u, '')
const escapeLine = (line: string, { chain }: Headings): string =>
  withoutBackslashes(line) === chain ? `\\${line}` : line
const unescapeLine = (line: string, { chain }: Headings): string =>
  line.startsWith('\\') && withoutBackslashes(line) === chain ? line.slice(1) : line

// Takes off the one blank line serializeDocument puts on each side, no more:
// further blank lines are the person's.
function withoutPadding(lines: readonly string[]): readonly string[] {
  const start = lines[0] === '' ? 1 : 0
  const end = lines.length > start && lines[lines.length - 1] === '' ? -1 : undefined

  return lines.slice(start, end)
}

export function serializeDocument(doc: ChainDocument, language: Language): string {
  const headings = HEADINGS[language]
  const why = doc.why.split('\n').map(line => escapeLine(line, headings)).join('\n')

  return `${headings.why}\n\n${why}\n\n${headings.chain}\n\n${doc.chain}\n`
}

export function parseDocument(raw: string): ChainDocument {
  const lines = raw.replace(/\r\n?/gu, '\n').split('\n')
  const headings = Object.values(HEADINGS).find(({ why }) => why === lines[0])
  if (headings === undefined) {
    return { why: '', chain: lines.join('\n') }
  }
  const at = lines.indexOf(headings.chain)
  const why = withoutPadding(lines.slice(1, at === -1 ? undefined : at))
  const chain = at === -1 ? [] : withoutPadding(lines.slice(at + 1))

  return { why: why.map(line => unescapeLine(line, headings)).join('\n'), chain: chain.join('\n') }
}

export function isEmptyDocument(doc: ChainDocument): boolean {
  return doc.why.trim() === '' && doc.chain.trim() === ''
}
