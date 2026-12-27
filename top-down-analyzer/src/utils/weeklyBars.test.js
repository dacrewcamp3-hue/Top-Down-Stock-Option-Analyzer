import { describe, it, expect } from 'vitest'
import { etWeekIndex, mergeSameWeekBars } from './weeklyBars'

// Unix seconds for an ET wall-clock time (EST, UTC-5, in December)
const et = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h + 5) / 1000

describe('etWeekIndex', () => {
  it('Monday through Sunday share a week; next Monday starts a new one', () => {
    const mon = etWeekIndex(et(2026, 12, 21))
    expect(etWeekIndex(et(2026, 12, 24, 13))).toBe(mon)
    expect(etWeekIndex(et(2026, 12, 27, 23))).toBe(mon)
    expect(etWeekIndex(et(2026, 12, 28))).toBe(mon + 1)
    expect(etWeekIndex(et(2026, 12, 20, 23))).toBe(mon - 1)
  })
})

describe('mergeSameWeekBars', () => {
  // The real SPY case: week bar Dec 21 + a stray live "Dec 24" row with the same close
  const bars = {
    timestamps: [et(2026, 12, 14), et(2026, 12, 21), et(2026, 12, 24, 13)],
    opens:   [707.55, 731.34, 736.62],
    highs:   [728.45, 740.47, 740.46],
    lows:    [687.76, 724.55, 736.28],
    closes:  [727.39, 740.23, 740.23],
    volumes: [370.6e6, 154.8e6, 28.0e6],
    prevClose: 1,
  }

  it('folds the stray same-week row into the week bar', () => {
    const m = mergeSameWeekBars(bars)
    expect(m.timestamps).toEqual([et(2026, 12, 14), et(2026, 12, 21)])
    expect(m.opens).toEqual([707.55, 731.34])
    expect(m.highs).toEqual([728.45, 740.47])
    expect(m.lows).toEqual([687.76, 724.55])
    expect(m.closes).toEqual([727.39, 740.23])
    expect(m.volumes).toEqual([370.6e6, 154.8e6])
    expect(m.prevClose).toBe(1)
  })

  it('takes the later close and widens high/low when the stray row moved', () => {
    const m = mergeSameWeekBars({ ...bars, highs: [728.45, 740.47, 745], lows: [687.76, 724.55, 720], closes: [727.39, 740.23, 744] })
    expect(m.highs[1]).toBe(745); expect(m.lows[1]).toBe(720); expect(m.closes[1]).toBe(744); expect(m.opens[1]).toBe(731.34)
  })

  it('leaves clean weekly data untouched', () => {
    const clean = { ...bars, timestamps: bars.timestamps.slice(0, 2), opens: bars.opens.slice(0, 2), highs: bars.highs.slice(0, 2),
      lows: bars.lows.slice(0, 2), closes: bars.closes.slice(0, 2), volumes: bars.volumes.slice(0, 2) }
    const m = mergeSameWeekBars(clean)
    expect(m.timestamps).toEqual(clean.timestamps); expect(m.closes).toEqual(clean.closes); expect(m.volumes).toEqual(clean.volumes)
  })
})
