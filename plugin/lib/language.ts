// Which language the plugin speaks: the one the person picked, or else one
// they read. The control window goes by the same rule and the same file, so
// that the two always agree; see app/Sources/ControlCore/Language.swift.

export type Language = 'zh' | 'en'

const CHINESE = /\b(?:zh|yue)(?![a-z])/iu

// Anywhere among the languages the person reads, not only at the head: many who
// read Chinese keep their computer in English.
export function languageAmong(listed: string): Language {
  return CHINESE.test(listed) ? 'zh' : 'en'
}

export function otherLanguage(language: Language): Language {
  return language === 'zh' ? 'en' : 'zh'
}

export function serializeLanguage(language: Language): string {
  return JSON.stringify({ language })
}

// Undefined where nothing was picked, or nothing this version knows.
export function parseLanguage(text: string): Language | undefined {
  try {
    const value: unknown = JSON.parse(text)
    const picked = typeof value === 'object' && value !== null && 'language' in value ? value.language : undefined

    return picked === 'zh' || picked === 'en' ? picked : undefined
  } catch {
    return undefined
  }
}
