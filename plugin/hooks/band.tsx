import type { EngineInterface, On } from 'claude-code'

import { currentStep } from '../lib/chain.ts'
import { isEmptyDocument } from '../lib/document.ts'
import { excerpt } from '../lib/record.ts'
import { sessionKey, sessionMeta } from './host.ts'
import { openPanel } from './panel.tsx'
import { PANEL_ID } from './panes.ts'
import { loadDocument } from './storage.ts'

// One line above the prompt box: the way in while a task has just been sent,
// and afterwards where the chain stands while its panel is closed.

type Band = 'none' | 'invite' | { readonly label: string }

const LABEL_LENGTH = 60
const DISMISSED = 'band:'

let isChild: Promise<boolean> | undefined

export function startBand(): void {
  isChild = undefined
}

async function askIsChild($: EngineInterface, key: string): Promise<boolean> {
  return (await sessionMeta($, key)).isChild
}

async function bandOf($: EngineInterface): Promise<Band> {
  const key = await sessionKey($)
  isChild ??= askIsChild($, key)
  if ((await isChild) || (await $.ui.panes()).some(pane => pane.id === PANEL_ID)) {
    return 'none'
  }
  const { doc } = await loadDocument($, key)
  if (isEmptyDocument(doc)) {
    return (await $.store.get(`${DISMISSED}${key}`)) === true ? 'none' : 'invite'
  }
  const step = currentStep(doc.chain)

  return { label: step === undefined ? '思维链' : `▶ ${excerpt(step.text, LABEL_LENGTH)}` }
}

async function dismiss($: EngineInterface): Promise<void> {
  await $.store.set(`${DISMISSED}${await sessionKey($)}`, true)
  $.ui.invalidate('ui.render')
}

export function registerBand(on: On): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.surface === 'mobile') {
      return next(e)
    }
    const band = await bandOf($).catch((error: unknown): Band => {
      $.ui.log(`CCpoint 没能显示输入框上方的入口：${String(error)}`)

      return 'none'
    })
    if (band === 'none') {
      return next(e)
    }
    const { Box, Button } = $.ui.resolve(e)
    if (band === 'invite') {
      return (
        <Box flexDirection="row" gap="sm">
          <Button key="write" plain onPress={() => openPanel($)}>＋ 写思路</Button>
          <Button key="dismiss" plain dimColor onPress={() => dismiss($)}>不再显示</Button>
        </Box>
      )
    }

    return <Button key="show" plain onPress={() => openPanel($)}>{band.label}</Button>
  })
}
