import { describe, it, expect } from 'vitest'
import { calcEMA, calcEMASeries, calcRSI, calcATR, calcADX } from './indicators'

describe('calcEMA', () => {
  it('returns null when there are fewer bars than the period', () => {
    expect(calcEMA([1, 2, 3], 10)).toBe(null)
  })
  it('equals the constant when every close is identical', () => {
    expect(calcEMA(Array(30).fill(5), 10)).toBeCloseTo(5, 6)
  })
  it('stays within the min/max of the inputs', () => {
    const closes = [10, 12, 11, 15, 14, 16, 13, 17, 18, 16, 19, 20]
    const ema = calcEMA(closes, 5)
    expect(ema).toBeGreaterThanOrEqual(Math.min(...closes))
    expect(ema).toBeLessThanOrEqual(Math.max(...closes))
  })
})

describe('calcEMASeries', () => {
  it('fills leading slots with null until the period is reached', () => {
    const s = calcEMASeries([1, 2, 3, 4, 5], 3)
    expect(s.slice(0, 2)).toEqual([null, null])
    expect(typeof s[2]).toBe('number')
    expect(s).toHaveLength(5)
  })
})

describe('calcRSI', () => {
  it('returns null without enough bars (need period + 1)', () => {
    expect(calcRSI(Array(14).fill(0).map((_, i) => i), 14)).toBe(null)
  })
  it('is 100 for a strictly rising series (no losses)', () => {
    const rising = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(calcRSI(rising, 14)).toBe(100)
  })
  it('is 0 for a strictly falling series (no gains)', () => {
    const falling = Array.from({ length: 20 }, (_, i) => 20 - i)
    expect(calcRSI(falling, 14)).toBeCloseTo(0, 6)
  })
})

describe('calcATR', () => {
  it('returns null without enough bars', () => {
    expect(calcATR([1, 2], [1, 2], [1, 2], 14)).toBe(null)
  })
  it('equals the constant true range when every bar has the same range and flat closes', () => {
    const n = 30
    const closes = Array(n).fill(10)
    const highs  = Array(n).fill(11)   // high-low = 2, |high-prevClose| = 1, |low-prevClose| = 1 -> TR = 2
    const lows   = Array(n).fill(9)
    expect(calcATR(highs, lows, closes, 14)).toBeCloseTo(2, 4)
  })
})

describe('calcADX', () => {
  it('returns null when there is not enough data to compute', () => {
    expect(calcADX([1, 2, 3], [1, 2, 3], [1, 2, 3], 14)).toBe(null)
  })
})
