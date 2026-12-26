import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import { chooseLanguage, refreshLanguage } from '../hooks/language.ts'
import { language, words } from '../hooks/words.ts'
import { languageAmong, otherLanguage, parseLanguage, serializeLanguage } from '../lib/language.ts'
import { inWordsOf, WORDS } from '../lib/words.ts'
import { fakeEngine } from './fake-engine.mjs'

const HAN = /\p{Script=Han}/u
const FILE = '/h/.claude/ccpoint/language.json'
const listed = (...tags) => `(\n${tags.map(tag => `    "${tag}"`).join(',\n')}\n)\n`
const start = async world => { await refreshLanguage(world.$, { isAnew: true }) }

test('系统语言里有中文就用中文，排第几都行；没有就用英文', () => {
  assert.equal(languageAmong(listed('zh-Hans-CN')), 'zh')
  assert.equal(languageAmong(listed('en-US', 'zh-Hans-US')), 'zh')
  assert.equal(languageAmong(listed('en-US', 'yue-Hant-HK')), 'zh')
  assert.equal(languageAmong('(\n    zh\n)'), 'zh')
  assert.equal(languageAmong('zh_CN.UTF-8'), 'zh')
  assert.equal(languageAmong(listed('en-US', 'fr-FR')), 'en')
  assert.equal(languageAmong(''), 'en')
})

test('选过的语言：读回一样；坏的、没见过的当作没选', () => {
  for (const one of ['zh', 'en']) assert.equal(parseLanguage(serializeLanguage(one)), one)
  for (const bad of ['', '{', 'null', '[]', '{"language":"fr"}', '{"language":"toString"}', '{"language":1}']) {
    assert.equal(parseLanguage(bad), undefined, bad)
  }
  assert.equal(otherLanguage('zh'), 'en')
  assert.equal(otherLanguage('en'), 'zh')
})

test('没选过时跟着系统，只问系统一次', async () => {
  const world = fakeEngine({ languages: listed('en-US') })
  await start(world)
  assert.equal(language(), 'en')
  assert.equal(words().overview, 'Overview')
  await refreshLanguage(world.$)
  assert.equal(world.log.languageAsks, 1)
})

test('问到了系统语言就不看 LANG：总控窗口也只看系统的', async () => {
  const world = fakeEngine({ languages: listed('en-US'), env: { HOME: '/h', LANG: 'zh_CN.UTF-8' } })
  await start(world)
  assert.equal(language(), 'en')
})

test('问不到系统语言时看 LANG，再没有就用英文', async () => {
  const chinese = fakeEngine({ languages: undefined, env: { HOME: '/h', LANG: 'zh_CN.UTF-8' } })
  await start(chinese)
  assert.equal(language(), 'zh')
  await start(fakeEngine({ languages: undefined }))
  assert.equal(language(), 'en')
})

test('选过以后不看系统；在总控窗口里改了，这边也跟着变', async () => {
  const world = fakeEngine({ languages: listed('zh-Hans-CN') })
  await start(world)
  await chooseLanguage(world.$, 'en')
  assert.equal(language(), 'en')
  assert.equal(world.text(FILE), serializeLanguage('en'))
  await start(world)
  assert.equal(language(), 'en')
  world.put(FILE, serializeLanguage('zh'))
  await refreshLanguage(world.$)
  assert.equal(language(), 'zh')
})

test('没存上时照实说，语言不变', async () => {
  const world = fakeEngine({ languages: listed('zh-Hans-CN') })
  await start(world)
  world.control.failWrites = 1
  await chooseLanguage(world.$, 'en')
  assert.equal(language(), 'zh')
  assert.deepEqual(world.log.toasts, [WORDS.zh.languageNotSaved])
})

test('读不了数据文件夹时也有语言可用', async () => {
  const world = fakeEngine({ languages: listed('en-US'), env: {} })
  await start(world)
  assert.equal(language(), 'en')
})

// Every text of a table, with the functions called on plain numbers.
const textsOf = table =>
  Object.values(table).flatMap(one => {
    if (typeof one === 'function') return [one(1, 2), one(2, 3)]
    return typeof one === 'object' ? textsOf(one) : [one]
  })

test('英文里没有漏翻的中文，也没有空的', () => {
  const { otherLanguage: leadsToChinese, ...own } = WORDS.en
  assert.equal(leadsToChinese, '中文')
  for (const text of textsOf(own)) {
    assert.doesNotMatch(text, HAN)
    assert.notEqual(text.trim(), '')
  }
})

test('两种语言每一处都有字', () => {
  for (const table of Object.values(WORDS)) {
    assert.ok(textsOf(table).every(text => text.trim() !== ''))
  }
})

test('英文的单数和复数', () => {
  const { minutesAgo, subItemsHidden, unreadable, moreSessions } = WORDS.en
  assert.equal(subItemsHidden(1), '▸ Show 1 sub-item')
  assert.equal(subItemsHidden(3), '▸ Show 3 sub-items')
  assert.equal(unreadable(1), 'The record of 1 session could not be read')
  assert.equal(unreadable(2), 'The records of 2 sessions could not be read')
  assert.equal(minutesAgo(1), '1 min ago')
  assert.equal(moreSessions(4), 'Overview (4 more)')
})

test('看板里上次写下的状态换成现在的语言；认不出的原样留着', () => {
  for (const key of Object.keys(WORDS.zh.state)) {
    const there = inWordsOf(WORDS.en, WORDS.zh.state[key])
    assert.ok(Object.values(WORDS.en.state).includes(there), key)
    assert.equal(inWordsOf(WORDS.en, WORDS.en.state[key]), WORDS.en.state[key])
  }
  assert.equal(inWordsOf(WORDS.en, '别的'), '别的')
})

// Words left in the code would show up in Chinese whatever the language.
// The headings in lib/document.ts are the format of a file, not the interface.
test('界面文字都在 lib/words.ts 里，没有写死在别处的', () => {
  const plugin = new URL('..', import.meta.url)
  const files = ['hooks', 'lib'].flatMap(folder => readdirSync(new URL(folder, plugin)).map(name => `${folder}/${name}`))
  const isWords = name => ['lib/words.ts', 'lib/document.ts'].includes(name)
  const left = files.filter(name => /\.tsx?$/u.test(name) && !isWords(name)).flatMap(name =>
    readFileSync(new URL(name, plugin), 'utf8').split('\n')
      .map((line, index) => ({ at: `${name}:${index + 1}`, code: line.replace(/(^|\s)\/\/.*$/u, '') }))
      .filter(({ code }) => HAN.test(code))
      .map(({ at }) => at),
  )
  assert.deepEqual(left, [])
})
