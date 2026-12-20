import { describe, it, expect, beforeEach } from 'vitest'
import { FAST_EMA } from './fastEma'
import { EMA_DEFAULTS, getEmaNames } from './emaNames'

// Minimal in-memory localStorage for the node test environment
function installStorage(initial = {}) {
  const store = { ...initial }
  globalThis.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v) },
    removeItem: k => { delete store[k] },
  }
}

describe('fast EMA', () => {
  beforeEach(() => installStorage())

  it('is the 8 EMA', () => {
    expect(FAST_EMA).toBe(8)
  })

  it('names the fast EMA "Sister" by default, keyed by its period', () => {
    expect(EMA_DEFAULTS[FAST_EMA]).toBe('Sister')
    expect(EMA_DEFAULTS[5]).toBeUndefined()
  })

  it('carries a custom name saved under the old EMA 5 key over to EMA 8', () => {
    installStorage({ ema_custom_names: JSON.stringify({ 5: 'Fast One', 15: 'Pops' }) })
    const names = getEmaNames()
    expect(names[FAST_EMA]).toBe('Fast One')
    expect(names[15]).toBe('Pops')
    expect(names[5]).toBeUndefined()
  })
})
