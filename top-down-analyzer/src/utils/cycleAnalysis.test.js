import { describe, it, expect } from 'vitest'
import { analyzeCycle } from './cycleAnalysis'

const VALID_PHASES = ['ACCUMULATION', 'MARKUP', 'DISTRIBUTION', 'MARKDOWN']

// Build a synthetic weekly series: a decline into a clear trough, then a recovery.
// trough sits near index `troughIdx`; everything after rises.
function makeWeekly(n = 60, troughIdx = 20) {
  const closes = []
  for (let i = 0; i < n; i++) {
    closes.push(i <= troughIdx
      ? 100 - (30 * i) / troughIdx          // 100 -> 70 into the trough
      : 70 + (50 * (i - troughIdx)) / (n - troughIdx)) // 70 -> 120 out of it
  }
  const highs = closes.map((c) => c + 1)
  const lows  = closes.map((c) => c - 1)
  const volumes = closes.map(() => 1_000_000)
  const t0 = Math.floor(Date.UTC(2024, 0, 1) / 1000)
  const timestamps = closes.map((_, i) => t0 + i * 7 * 86400)
  return { closes, highs, lows, timestamps, volumes }
}

describe('analyzeCycle', () => {
  it('returns null without enough history (< 30 bars)', () => {
    expect(analyzeCycle(makeWeekly(20, 8))).toBe(null)
  })

  it('returns a well-formed result for a full series', () => {
    const res = analyzeCycle(makeWeekly(60, 20))
    expect(res).not.toBe(null)
    expect(VALID_PHASES).toContain(res.phase)
    expect(['measured', 'clamped', 'default']).toContain(res.cycleLenSource)
    expect(['HIGH', 'MODERATE', 'LOW']).toContain(res.confidence)
    expect(['confirms', 'diverges', 'neutral']).toContain(res.volConfirm)
  })

  it('keeps the measured cycle length within the documented clamp (10–45)', () => {
    const { cycleLen } = analyzeCycle(makeWeekly(80, 26))
    expect(cycleLen).toBeGreaterThanOrEqual(10)
    expect(cycleLen).toBeLessThanOrEqual(45)
  })

  it('reports weeksIntoCycle as a non-negative count within the window', () => {
    const w = makeWeekly(60, 20)
    const { weeksIntoCycle } = analyzeCycle(w)
    expect(weeksIntoCycle).toBeGreaterThanOrEqual(0)
    expect(weeksIntoCycle).toBeLessThan(w.closes.length)
  })
})
