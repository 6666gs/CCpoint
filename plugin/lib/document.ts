// The person's own file: plain Markdown with two headings, readable and
// editable anywhere. Whatever it holds, reading it never drops a word.

export type ChainDocument = { readonly why: string; readonly chain: string }

const WHY_HEADING = '# 为什么做'
const CHAIN_HEADING = '# 思维链'

// A line of 为什么做 that reads as the second heading is kept behind a
// backslash, as Markdown itself escapes one.
const ESCAPABLE = /^\\*# 思维链$/u
const ESCAPED = /^\\+# 思维链$/u

const escapeLine = (line: string): string => (ESCAPABLE.test(line) ? `\\${line}` : line)
const unescapeLine = (line: string): string => (ESCAPED.test(line) ? line.slice(1) : line)

// Takes off the one blank line serializeDocument puts on each side, no more:
// further blank lines are the person's.
function withoutPadding(lines: readonly string[]): readonly string[] {
  const start = lines[0] === '' ? 1 : 0
  const end = lines.length > start && lines[lines.length - 1] === '' ? -1 : undefined

  return lines.slice(start, end)
}

export function serializeDocument(doc: ChainDocument): string {
  const why = doc.why.split('\n').map(escapeLine).join('\n')

  return `${WHY_HEADING}\n\n${why}\n\n${CHAIN_HEADING}\n\n${doc.chain}\n`
}

export function parseDocument(raw: string): ChainDocument {
  const lines = raw.replace(/\r\n?/gu, '\n').split('\n')
  if (lines[0] !== WHY_HEADING) {
    return { why: '', chain: lines.join('\n') }
  }
  const at = lines.indexOf(CHAIN_HEADING)
  const why = withoutPadding(lines.slice(1, at === -1 ? undefined : at))
  const chain = at === -1 ? [] : withoutPadding(lines.slice(at + 1))

  return { why: why.map(unescapeLine).join('\n'), chain: chain.join('\n') }
}

export function isEmptyDocument(doc: ChainDocument): boolean {
  return doc.why.trim() === '' && doc.chain.trim() === ''
}
