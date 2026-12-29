import { describe, it, expect } from 'vitest'
import { entryBias, entryBiasText } from './entryBias'

const flat = (n, v) => new Array(n).fill(v)
const zone = (kind, bot, top, extra = {}) => ({ id: `${kind}-${bot}`, kind, bot, top, rank: 1, inside: false, ...extra })
const map = (up = [], down = [], inside = []) => ({ up, down, inside })

describe('entryBias', () => {
  const closes = [...flat(10, 100), 101, 102]
  const ema8   = [...flat(10, 100), 100.5, 101]

  it('LONG when above EMA 8, MACD bullish and room ≥ 1R', () => {
    const b = entryBias({ closes, ema8, hist: 0.5, prevHist: 0.3,
      zoneMap: map([zone('sell', 106, 107)], [zone('buy', 98, 100)]) })
    expect(b.side).toBe('LONG')
    expect(b.target).toEqual({ label: 'SELL Z1', px: 106 })
    expect(b.room).toBe(2)            // (106-102)/(102-100)
    expect(entryBiasText(b)).toBe('LONG · MACD ↑ building · 2R to SELL Z1 $106.00')
  })

  it('WAIT when MACD disagrees', () => {
    const b = entryBias({ closes, ema8, hist: -0.2, prevHist: -0.1 })
    expect(b.side).toBe('WAIT')
    expect(b.lean).toBe('LONG')
    expect(b.reason).toMatch(/MACD still bearish/)
  })

  it('WAIT when price is inside a SELL zone on the long side', () => {
    const inside = zone('sell', 101.5, 103, { inside: true })
    const b = entryBias({ closes, ema8, hist: 0.5, zoneMap: map([inside], [], [inside]) })
    expect(b.side).toBe('WAIT')
    expect(b.reason).toBe('inside SELL zone — wait for a close above $103.00')
  })

  it('WAIT when there is less than 1R of room', () => {
    const b = entryBias({ closes, ema8, hist: 0.5,
      zoneMap: map([zone('sell', 103, 104)], [zone('buy', 99, 100)]) })
    expect(b.side).toBe('WAIT')
    expect(b.room).toBe(0.5)
    expect(b.reason).toMatch(/only 0.5R of room to SELL Z1 — wait for a pullback toward BUY Z1 \$100.00/)
  })

  it('4H rule: needs 2 closes on the side', () => {
    const c = [...flat(10, 100), 99, 101], e = flat(12, 100)
    const b = entryBias({ closes: c, ema8: e, hist: 0.2, needCloses: 2 })
    expect(b.side).toBe('WAIT')
    expect(b.reason).toBe('1 close above EMA 8 — need 2')
  })

  it('SHORT mirror with a power candle', () => {
    const c = [...flat(10, 100), 99, 98], e = [...flat(10, 100), 99.5, 99]
    const b = entryBias({ closes: c, ema8: e, hist: -0.4, prevHist: -0.2, powerDir: 'bear',
      zoneMap: map([zone('sell', 100, 101)], [zone('buy', 93, 94)]) })
    expect(b.side).toBe('SHORT')
    expect(b.target.label).toBe('BUY Z1')
    expect(b.room).toBe(2)             // (98-94)/(100-98)
    expect(entryBiasText(b)).toBe('SHORT · MACD ↓ building · 2R to BUY Z1 $94.00 · ⚡ power candle')
  })

  it('works without zones or MACD', () => {
    const b = entryBias({ closes, ema8 })
    expect(b.side).toBe('LONG')
    expect(entryBiasText(b)).toBe('LONG')
    expect(entryBias({ closes: [1], ema8: [1] })).toBeNull()
  })
})
