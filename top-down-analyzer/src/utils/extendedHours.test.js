import { describe, it, expect } from 'vitest'
import { scrubExtendedPrints } from './extendedHours'

// 5-minute bars on Mon Dec 28 2026 (EST = UTC-5) starting at a given ET time
const T0_AH  = Date.parse('2026-12-28T21:00:00Z') / 1000   // 4:00 PM ET
const T0_REG = Date.parse('2026-12-28T19:00:00Z') / 1000   // 2:00 PM ET
const mk = (rows, t0) => ({
  timestamps: rows.map((_, i) => t0 + i * 300),
  opens: rows.map(r => r[0]), highs: rows.map(r => r[1]), lows: rows.map(r => r[2]),
  closes: rows.map(r => r[3]), volumes: rows.map(r => r[4] ?? 0),
})
const q = (p, v = 0) => [p, p + 0.05, p - 0.05, p, v]

describe('scrubExtendedPrints', () => {
  it('clamps a zero-volume bad low (SPY $738 → $695 print)', () => {
    const rows = [q(738.7), q(738.75), q(738.8), [738.75, 738.75, 695.52, 738.58, 0], q(738.6), q(738.6), q(738.7)]
    const out = scrubExtendedPrints(mk(rows, T0_AH))
    expect(out.lows[3]).toBeCloseTo(738.58, 2)
    expect(out.scrubbed).toBe(1)
  })

  it('replaces a zero-volume bad close and the next bar’s bad open', () => {
    const rows = [q(738.6), q(738.6), q(738.6), [738.58, 738.66, 697.81, 697.81, 0], [697.81, 738.88, 697.81, 738.88, 0], q(738.8), q(738.8), q(738.7)]
    const out = scrubExtendedPrints(mk(rows, T0_AH))
    expect(out.closes[3]).toBeCloseTo(738.6, 2)
    expect(out.lows[3]).toBeGreaterThan(738)
    expect(out.opens[4]).toBeCloseTo(738.6, 2)
    expect(out.lows[4]).toBeGreaterThan(738)
  })

  it('keeps a real move that holds with volume (earnings gap)', () => {
    const rows = [q(100, 5e4), q(100, 5e4), q(100, 5e4), [100, 111, 99.9, 110, 9e5], q(110, 6e5), q(110.5, 4e5), q(111, 3e5), q(110.8, 3e5)]
    const out = scrubExtendedPrints(mk(rows, T0_AH))
    expect(out.closes[3]).toBe(110)
    expect(out.closes[4]).toBe(110)
    expect(out.scrubbed).toBeUndefined()
  })

  it('keeps a live spike at the right edge that has volume', () => {
    const rows = [q(100, 1e4), q(100, 1e4), q(100, 1e4), q(100, 1e4), [100, 104.1, 100, 104, 2e5]]
    expect(scrubExtendedPrints(mk(rows, T0_AH)).closes[4]).toBe(104)
  })

  it('clamps an extreme wick even on a bar with volume', () => {
    const rows = [q(738.7, 1e5), q(738.7, 1e5), q(738.7, 1e5), [738.66, 739.88, 710.71, 738.77, 3e6], q(738.8, 1e5), q(738.8, 1e5), q(738.8, 1e5)]
    const out = scrubExtendedPrints(mk(rows, T0_AH))
    expect(out.lows[3]).toBeCloseTo(738.66, 2)
  })

  it('never touches regular-session bars', () => {
    const rows = [q(738.7), q(738.7), q(738.7), [738.75, 738.75, 695.52, 738.58, 0], q(738.7), q(738.7), q(738.7)]
    const bars = mk(rows, T0_REG)
    expect(scrubExtendedPrints(bars)).toBe(bars)
  })
})
