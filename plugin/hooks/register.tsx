import type { Register } from 'claude-code'

import { registerTracking } from './tracking.ts'

export const register: Register = on => {
  registerTracking(on)
}
