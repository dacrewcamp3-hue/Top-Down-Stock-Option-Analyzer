import { useState, useEffect } from 'react'
import { FAST_EMA } from './fastEma'

export const EMA_DEFAULTS = { [FAST_EMA]: 'Sister', 15: 'Dad', 30: 'Brothers', 65: 'Mom', 200: 'Grandma' }
const LS_KEY = 'ema_custom_names'

// The fast EMA was period 5 before it moved back to FAST_EMA. Carry a custom name saved
// under the old key across, so the user's renamed "Sister" isn't lost.
function migrateFastKey(stored) {
  if (stored && stored['5'] != null && FAST_EMA !== 5) {
    const { 5: oldFast, ...rest } = stored
    return { [FAST_EMA]: oldFast, ...rest }
  }
  return stored
}

export function getEmaNames() {
  try {
    const stored = migrateFastKey(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}'))
    return { ...EMA_DEFAULTS, ...stored }
  } catch { return { ...EMA_DEFAULTS } }
}

export function setEmaName(ema, name) {
  try {
    const trimmed = (name ?? '').trim()
    const current = getEmaNames()
    // If blank, fall back to default for that EMA
    const updated = { ...current, [ema]: trimmed || EMA_DEFAULTS[ema] }
    localStorage.setItem(LS_KEY, JSON.stringify(updated))
    window.dispatchEvent(new CustomEvent('ema-names-changed', { detail: updated }))
  } catch {}
}

export function resetEmaNames() {
  try {
    localStorage.removeItem(LS_KEY)
    window.dispatchEvent(new CustomEvent('ema-names-changed', { detail: { ...EMA_DEFAULTS } }))
  } catch {}
}

// React hook — subscribe to live changes across components
export function useEmaNames() {
  const [names, setNames] = useState(getEmaNames)
  useEffect(() => {
    const handler = e => setNames(e.detail)
    window.addEventListener('ema-names-changed', handler)
    return () => window.removeEventListener('ema-names-changed', handler)
  }, [])
  return names
}
