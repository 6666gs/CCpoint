import { expect, test } from 'claude-code/testing'

import { newRecord } from '../lib/record.ts'
import { AUTO, CHAIN, KEY, world } from './memory-world.ts'

const START = { cwd: '/w/项目甲', surface: 'desktop', isInteractive: true } as const
const PROPS = {
  hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 5 }, view: {},
}
const BAND = { plugin: 'ccpoint', component: 'AbovePrompt', surface: 'desktop', props: PROPS } as never
const fileOf = (chain: string) => `# 为什么做\n\n理由\n\n# 思维链\n\n${chain}\n`

test('没写过：显示“＋ 写思路”，点一下打开面板', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ key: 'write' }))?.text).toBe('＋ 写思路')
  await ui.press({ key: 'write' })
  expect(w.asked.opened).toEqual(['ccpoint-chain'])
  await ui.unmount()
})

test('点“不再显示”后，重启会话也不再出现', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'dismiss' })
  await ui.redraw()
  expect(await ui.find({ key: 'write' })).toBe(undefined)
  await ui.unmount()
  await $.session.start(START)
  const again = await $.ui.mount(BAND)
  expect(await again.find({ key: 'write' })).toBe(undefined)
  expect(w.files.size).toBe(0)
  await again.unmount()
})

test('写过、面板关着：显示当前步骤，点一下打开', async ($, on) => {
  const w = world(on)
  w.put(CHAIN, fileOf('✓ 一\n▶ 看效率\n三'))
  w.put(AUTO, JSON.stringify({ ...newRecord(KEY, '项目甲', 1), isPaneOpen: false }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ key: 'show' }))?.text).toBe('▶ 看效率')
  await ui.press({ key: 'show' })
  expect(w.asked.opened).toEqual(['ccpoint-chain'])
  w.put(CHAIN, fileOf('一\n二'))
  await ui.redraw()
  expect((await ui.find({ key: 'show' }))?.text).toBe('思维链')
  await ui.unmount()
})

test('面板开着、正在做问卷、子会话、读不出文件时都不显示', async ($, on) => {
  const w = world(on)
  const isDrawn = async (props = {}) => {
    const ui = await $.ui.mount({ ...(BAND as object), props: { ...PROPS, ...props } } as never)
    const found = (await ui.find({ key: 'write' })) ?? (await ui.find({ key: 'show' }))
    await ui.unmount()
    return found !== undefined
  }
  await $.session.start(START)
  expect(await isDrawn()).toBe(true)
  expect(await isDrawn({ hasSurvey: true })).toBe(false)
  w.control.panes = ['ccpoint-chain']
  expect(await isDrawn()).toBe(false)
  w.control.panes = []
  w.control.isReadBroken = true
  expect(await isDrawn()).toBe(false)
  w.control.isReadBroken = false
  w.control.meta = { title: '题', parentSessionId: 'local_b' }
  await $.session.start(START)
  expect(await isDrawn()).toBe(false)
})
