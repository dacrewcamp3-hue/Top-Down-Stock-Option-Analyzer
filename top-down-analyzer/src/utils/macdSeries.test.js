import { describe, it, expect } from 'vitest'
import { calcMACDSeries, calcMACD } from './indicators'

const wave = n => Array.from({ length: n }, (_, i) => 100 + 10 * Math.sin(i / 6) + i * 0.1)

describe('calcMACDSeries', () => {
  it('is aligned to closes and null until warmed up', () => {
    const c = wave(80)
    const { macd, signal, hist } = calcMACDSeries(c)
    expect(macd).toHaveLength(80)
    expect(macd[24]).toBeNull()
    expect(macd[25]).not.toBeNull()
    expect(signal[32]).toBeNull()
    expect(signal[33]).not.toBeNull()
    expect(hist[33]).toBeCloseTo(macd[33] - signal[33], 10)
  })

  it('matches the single-value calcMACD on the last bar', () => {
    const c = wave(120)
    const s = calcMACDSeries(c), one = calcMACD(c)
    expect(s.macd.at(-1)).toBeCloseTo(one.macd, 10)
    expect(s.signal.at(-1)).toBeCloseTo(one.signal, 10)
    expect(s.hist.at(-1)).toBeCloseTo(one.histogram, 10)
  })

  it('is positive in a steady uptrend', () => {
    const c = Array.from({ length: 60 }, (_, i) => 100 + i)
    expect(calcMACDSeries(c).macd.at(-1)).toBeGreaterThan(0)
  })

  it('returns all-null arrays when there are too few bars', () => {
    const { macd, hist } = calcMACDSeries([1, 2, 3])
    expect(macd).toEqual([null, null, null])
    expect(hist).toEqual([null, null, null])
  })
})
