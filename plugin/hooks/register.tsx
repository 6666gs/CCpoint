import type { Register } from 'claude-code'

import { registerBand, startBand } from './band.tsx'
import { startBoard } from './board.ts'
import { refreshLanguage } from './language.ts'
import { registerOverview, startOverview } from './overview.tsx'
import { registerPanel, startPanel } from './panel.tsx'
import { registerTracking, startTracking } from './tracking.ts'

export const register: Register = on => {
  // A plugin hooks session.start once, so what each part does then is here.
  on('session.start', async ($, e, next) => {
    await refreshLanguage($, { isAnew: true })
    startBand()
    await startPanel($)
    await startOverview($)
    const started = await next(e)
    startTracking($)
    startBoard($)

    return started
  })

  registerTracking(on)
  registerPanel(on)
  registerBand(on)
  registerOverview(on)
}
