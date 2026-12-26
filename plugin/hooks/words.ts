import type { Language } from '../lib/language.ts'
import { WORDS } from '../lib/words.ts'
import type { Words } from '../lib/words.ts'

// The language spoken now, for whatever has something to say. language.ts works
// it out; every drawing begins with that, so a change made elsewhere shows.

let current: Language = 'zh'

export const language = (): Language => current
export const words = (): Words => WORDS[current]

export function speak(next: Language): void {
  current = next
}
