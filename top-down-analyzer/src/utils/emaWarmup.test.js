import { describe, it, expect } from 'vitest'
import { attachEmaWarmup, getEmaWarmup } from './emaWarmup'
import { calcEMASeries, calcEMA } from './indicators'

// Deterministic price walk
const N = 900
const allCloses = Array.from({ length: N }, (_, i) => 100 + 10 * Math.sin(i / 17) + i * 0.05)
const allTs = Array.from({ length: N }, (_, i) => 1_600_000_000 + i * 86400)
const long = { closes: allCloses, timestamps: allTs }

function recent(n) {
  return { closes: allCloses.slice(-n), timestamps: allTs.slice(-n) }
}

describe('EMA warm-up', () => {
  it('makes a short array produce the full-history EMA', () => {
    const bars = attachEmaWarmup(recent(250), long)
    const full = calcEMASeries(allCloses, 200)
    const warmed = calcEMASeries(bars.closes, 200)
    expect(warmed.length).toBe(250)
    for (let i = 0; i < 250; i++) expect(warmed[i]).toBeCloseTo(full[N - 250 + i], 10)
    expect(calcEMA(bars.closes, 200)).toBeCloseTo(full[N - 1], 10)
  })

  it('draws an EMA 200 even when the array itself has fewer than 200 bars', () => {
    const bars = attachEmaWarmup(recent(104), long)
    expect(calcEMA(bars.closes, 200)).toBeCloseTo(calcEMASeries(allCloses, 200)[N - 1], 10)
  })

  it('does not change the array length or its values', () => {
    const r = recent(120)
    const before = [...r.closes]
    attachEmaWarmup(r, long)
    expect(r.closes.length).toBe(120)
    expect([...r.closes]).toEqual(before)
    expect(Object.keys(r.closes)).toHaveLength(120)        // warm-up is hidden (non-enumerable)
    expect(getEmaWarmup(r.closes)).toHaveLength(N - 120)
  })

  it('leaves arrays without warm-up (and copies) behaving exactly as before', () => {
    const plain = allCloses.slice(-250)
    const bars = attachEmaWarmup(recent(250), long)
    const copy = bars.closes.slice()
    expect(getEmaWarmup(copy)).toHaveLength(0)
    expect(calcEMASeries(copy, 200)).toEqual(calcEMASeries(plain, 200))
  })

  it('only uses bars strictly before the first visible bar', () => {
    const bars = attachEmaWarmup(recent(50), long)
    const w = getEmaWarmup(bars.closes)
    expect(w[w.length - 1]).toBe(allCloses[N - 51])
  })
})
