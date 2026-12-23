// The chain is plain text the person owns. A line at the margin is a step, an
// indented line belongs to the step above it, and a step's progress is the
// sign it starts with. Nothing else is kept anywhere, so editing, reordering
// or pasting text can never put the progress out of step with the words.

export type StepMark = 'none' | 'current' | 'done'

export type Step = {
  readonly index: number
  readonly mark: StepMark
  readonly text: string
  readonly notes: readonly string[]
}

type StepLine = {
  readonly line: number
  readonly indent: string
  readonly mark: StepMark
  readonly text: string
}

const SIGN: Readonly<Record<StepMark, string>> = { none: '', current: '▶ ', done: '✓ ' }
// The other forms are what Chinese input methods and the emoji panel type for
// 对 and 三角. A √ before a digit, a letter or a bracket is a square root.
const SIGN_PATTERN = /^(?:([▶►])|[✓✔✅☑]|√(?![\d(（a-z]))[\uFE0E\uFE0F]?\s*/iu
// \s covers the full-width space (U+3000) Chinese input methods type.
const INDENT_PATTERN = /^\s*/u

function readStepLine(raw: string, line: number): StepLine {
  const indent = INDENT_PATTERN.exec(raw)?.[0] ?? ''
  const body = raw.slice(indent.length)
  const sign = SIGN_PATTERN.exec(body)
  if (sign === null) {
    return { line, indent, mark: 'none', text: body.trimEnd() }
  }

  return {
    line,
    indent,
    mark: sign[1] === undefined ? 'done' : 'current',
    text: body.slice(sign[0].length).trimEnd(),
  }
}

function isStepLine(raw: string, isFirst: boolean): boolean {
  return raw.trim() !== '' && (isFirst || !/^\s/u.test(raw))
}

function stepLinesOf(lines: readonly string[]): readonly StepLine[] {
  const first = lines.findIndex(raw => raw.trim() !== '')

  return lines.flatMap((raw, line) =>
    isStepLine(raw, line === first) ? [readStepLine(raw, line)] : [],
  )
}

export function parseChain(raw: string): readonly Step[] {
  const lines = raw.split('\n')
  const stepLines = stepLinesOf(lines)

  return stepLines.map((step, index) => ({
    index,
    mark: step.mark,
    text: step.text,
    notes: lines
      .slice(step.line + 1, stepLines[index + 1]?.line)
      .map(note => note.trim())
      .filter(note => note !== ''),
  }))
}

export function currentStep(raw: string): Step | undefined {
  return parseChain(raw).find(step => step.mark === 'current')
}

function remark(raw: string, index: number, markOf: (step: StepLine, at: number) => StepMark): string {
  const lines = raw.split('\n')
  const stepLines = stepLinesOf(lines)
  if (stepLines[index] === undefined) {
    return raw
  }
  const changed = new Map(
    stepLines.flatMap((step, at) => {
      const mark = markOf(step, at)

      return mark === step.mark ? [] : [[step.line, `${step.indent}${SIGN[mark]}${step.text}`] as const]
    }),
  )

  return lines.map((line, at) => changed.get(at) ?? line).join('\n')
}

export function setCurrent(raw: string, index: number): string {
  return remark(raw, index, (step, at) => {
    if (at === index) {
      return 'current'
    }

    return step.mark === 'current' ? 'none' : step.mark
  })
}

export function markDone(raw: string, index: number): string {
  return remark(raw, index, (step, at) => (at === index ? 'done' : step.mark))
}

// A chain just written starts at its first step, unless the person already
// marked where they are.
export function markFirst(raw: string): string {
  return parseChain(raw).some(step => step.mark !== 'none') ? raw : setCurrent(raw, 0)
}

export function stepPrompt(step: Step): string {
  return [step.text, ...step.notes].join('\n')
}
