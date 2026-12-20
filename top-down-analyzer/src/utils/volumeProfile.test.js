import { describe, it, expect } from 'vitest'
import { calcVolumeProfile, VP_LOOKBACK } from './indicators'

// 10 price rows of $1 each between 100 and 110 (numBuckets 10)
const opts = { numBuckets: 10, lookback: 100 }

describe('calcVolumeProfile — overlap weighting', () => {
  it('conserves total volume across rows', () => {
    const highs = [110, 104.5, 107.2, 101.9, 105]
    const lows  = [100, 101.5, 103.8, 100.1, 105]   // last bar has zero range
    const vols  = [1000, 400, 700, 250, 90]
    const vp = calcVolumeProfile(highs, lows, highs, vols, opts)
    const total = vp.profile.reduce((a, p) => a + p.vol, 0)
    expect(total).toBeCloseTo(1000 + 400 + 700 + 250 + 90, 6)
  })

  it('gives a row only the sliver a bar actually covers', () => {
    // Zero-volume bars pin the 100–110 range (the function needs ≥ 5 bars).
    // Test bar spans 102.9–104.1: 0.1 in row 2, 1.0 in row 3, 0.1 in row 4.
    const highs = [110, 101, 101, 101, 104.1]
    const lows  = [100, 100, 100, 100, 102.9]
    const vols  = [0, 0, 0, 0, 1200]
    const vp = calcVolumeProfile(highs, lows, highs, vols, opts)
    expect(vp.profile[2].vol).toBeCloseTo(100, 3)    // 1200 × 0.1/1.2
    expect(vp.profile[3].vol).toBeCloseTo(1000, 3)   // 1200 × 1.0/1.2
    expect(vp.profile[4].vol).toBeCloseTo(100, 3)
    expect(vp.profile[1].vol).toBe(0)
    expect(vp.profile[5].vol).toBe(0)
  })

  it('puts the POC where most volume traded', () => {
    const highs = [110, 106.8, 106.9, 106.7, 103]
    const lows  = [100, 106.1, 106.2, 106.05, 101]
    const vols  = [100, 5000, 5000, 5000, 300]
    const vp = calcVolumeProfile(highs, lows, highs, vols, opts)
    expect(vp.poc).toBeCloseTo(106.5, 6)              // centre of the 106–107 row
    expect(vp.val).toBeLessThanOrEqual(106)
    expect(vp.vah).toBeGreaterThanOrEqual(107)
  })

  it('uses only the most recent `lookback` bars', () => {
    const highs = [200, 200, 200, 110, 104]
    const lows  = [190, 190, 190, 100, 103]
    const vp = calcVolumeProfile(highs, lows, highs, [9e9, 9e9, 9e9, 10, 10], { numBuckets: 10, lookback: 2 })
    expect(Math.max(...vp.profile.map(p => p.priceHi))).toBeCloseTo(110, 6)
  })

  it('profile windows follow the timeframe definitions', () => {
    expect(VP_LOOKBACK).toEqual({ W: 26, D: 63, '4H': 60, '1H': 120, '15M': 150, '5M': 150 })
  })
})
