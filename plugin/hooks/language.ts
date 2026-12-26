import type { EngineInterface } from 'claude-code'

import { languageAmong, parseLanguage, serializeLanguage } from '../lib/language.ts'
import type { Language } from '../lib/language.ts'
import { loadShared, saveLanguage } from './storage.ts'
import type { Disk } from './storage.ts'
import { speak, words } from './words.ts'

type Asker = Disk & Pick<EngineInterface, 'process'>

let ofSystem: Promise<Language> | undefined

// macOS keeps the languages a person reads, in their order. LANG is only for
// where it cannot be asked: the control window knows nothing of a shell's LANG,
// and would speak another language.
async function askSystem($: Asker): Promise<Language> {
  const listed = await $.process.run(['defaults', 'read', '-g', 'AppleLanguages']).then(
    ({ stdout }) => stdout,
    () => '',
  )
  if (listed.trim() !== '') {
    return languageAmong(listed)
  }

  return languageAmong((await $.env.get('LANG').catch(() => undefined)) ?? '')
}

// Never in the way: with no file to read there is still a language to speak.
export async function refreshLanguage($: Asker, { isAnew = false } = {}): Promise<void> {
  if (isAnew) {
    ofSystem = undefined
  }
  const picked = await loadShared($, 'language').then(
    found => parseLanguage(found?.text ?? ''),
    () => undefined,
  )
  speak(picked ?? (await (ofSystem ??= askSystem($))))
}

export async function chooseLanguage($: Asker, next: Language): Promise<void> {
  try {
    await saveLanguage($, serializeLanguage(next))
    speak(next)
  } catch {
    $.ui.toast(words().languageNotSaved)
  }
  $.ui.invalidate('ui.render')
}
