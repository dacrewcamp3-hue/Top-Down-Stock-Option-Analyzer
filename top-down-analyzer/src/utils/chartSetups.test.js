import { describe, it, expect } from 'vitest'
import { swingIndices, chartPullback, findConfluenceSpots, activeFvgs } from './chartSetups'

// Rally 100 → 200 over 60 bars, then pull back to `endPx` over 20 bars
function rallyThenPullback(endPx) {
  const closes = []
  for (let i = 0; i <= 60; i++) closes.push(100 + (100 * i) / 60)
  for (let i = 1; i <= 20; i++) closes.push(200 - ((200 - endPx) * i) / 20)
  const highs = closes.map((c, i) => (i === 60 ? 200 : c + 0.0001))
  const lows  = closes.map((c, i) => (i === 0 ? 100 : c - 0.0001))
  return { closes, highs, lows, volumes: closes.map(() => 1000) }
}

describe('swingIndices', () => {
  it('finds the swing high and low bars', () => {
    const b = rallyThenPullback(160)
    expect(swingIndices(b.highs, b.lows)).toEqual({ peakIdx: 60, troughIdx: 0 })
  })
})

describe('chartPullback', () => {
  it('grades a 44% pullback as NORMAL with the 38.2–50% zone', () => {
    const pb = chartPullback(rallyThenPullback(156))
    expect(pb.isUptrend).toBe(true)
    expect(pb.retracePct).toBeCloseTo(44, 0)
    expect(pb.type).toBe('NORMAL')
    expect(pb.zoneHi).toBeCloseTo(161.8, 1)
    expect(pb.zoneLo).toBeCloseTo(150, 1)
    expect(pb.line618).toBeCloseTo(138.2, 1)
    expect(pb.extremeIdx).toBe(60)
  })
  it('uses the same bands as the Move Classifier', () => {
    expect(chartPullback(rallyThenPullback(190)).type).toBe('MICRO')       // 10%
    expect(chartPullback(rallyThenPullback(170)).type).toBe('TIGHT')       // 30%
    expect(chartPullback(rallyThenPullback(145)).type).toBe('DEEP')        // 55%
    expect(chartPullback(rallyThenPullback(130)).type).toBe('RETRACEMENT') // 70%
    expect(chartPullback(rallyThenPullback(115)).type).toBe('REVERSAL')    // 85%
  })
  it('returns null without enough bars', () => {
    expect(chartPullback({ closes: [1, 2], highs: [1, 2], lows: [1, 2] })).toBeNull()
  })
})

describe('findConfluenceSpots', () => {
  // 10 flat bars around 100; bar 8 wicks down to 95 and closes 99
  const n = 10
  const c = Array(n).fill(100); c[8] = 99
  const h = c.map(x => x + 0.5)
  const l = c.map(x => x - 0.5); l[8] = 95
  const flat = v => Array(n).fill(v)
  const base = { h, l, c, e30: flat(null), vwap: [], atr: 2, fibFromIdx: 0 }
  const hammer = [{ barI: 8, kind: 'bull', name: 'Hammer' }]

  it('marks a with-trend candle at Fib + EMA', () => {
    const spots = findConfluenceSpots({ ...base, reversals: hammer,
      e15: flat(95.3), e65: flat(90), fibLevels: [{ label: '50%', price: 95.2 }] })
    expect(spots).toEqual([{ barI: 8, kind: 'bull', pattern: 'Hammer', reasons: ['Fib 50%', 'EMA 15'], price: 95 }])
  })
  it('needs at least 2 levels besides the candle', () => {
    const spots = findConfluenceSpots({ ...base, reversals: hammer,
      e15: flat(95.3), e65: flat(90), fibLevels: [] })
    expect(spots).toEqual([])
  })
  it('skips counter-trend candles (bull below the 65 EMA)', () => {
    const spots = findConfluenceSpots({ ...base, reversals: hammer,
      e15: flat(95.3), e65: flat(101), fibLevels: [{ label: '50%', price: 95.2 }] })
    expect(spots).toEqual([])
  })
  it('ignores Fib levels before the swing extreme', () => {
    const spots = findConfluenceSpots({ ...base, fibFromIdx: 9, reversals: hammer,
      e15: flat(95.3), e65: flat(90), fibLevels: [{ label: '50%', price: 95.2 }] })
    expect(spots).toEqual([])
  })
  it('counts a zone of the matching side', () => {
    const spots = findConfluenceSpots({ ...base, reversals: hammer, e15: flat(95.3), e65: flat(90),
      zones: [{ kind: 'bear', top: 96, bot: 94, name: 'Resistance zone' }, { kind: 'bull', top: 96, bot: 94, name: 'Support zone' }] })
    expect(spots[0].reasons).toEqual(['EMA 15', 'Support zone'])
  })
  it('does not count an order block before it was confirmed', () => {
    const zones = [{ kind: 'bull', top: 96, bot: 94, name: 'Order block', fromI: 8 }]
    expect(findConfluenceSpots({ ...base, reversals: hammer, e15: flat(95.3), e65: flat(90), zones })).toEqual([])
    expect(findConfluenceSpots({ ...base, reversals: hammer, e15: flat(95.3), e65: flat(90), zones: [{ ...zones[0], fromI: 7 }] })[0].reasons)
      .toEqual(['EMA 15', 'Order block'])
  })
  it('keeps one marker per cluster of back-to-back pattern bars', () => {
    const c3 = Array(20).fill(100), h3 = c3.map(x => x + 0.5), l3 = c3.map(x => x - 0.5)
    ;[8, 9, 10, 16].forEach(i => { l3[i] = 95; c3[i] = 99 })
    const revs = [8, 9, 10, 16].map(barI => ({ barI, kind: 'bull', name: 'Hammer' }))
    const flat20 = v => Array(20).fill(v)
    const spots = findConfluenceSpots({ h: h3, l: l3, c: c3, reversals: revs, e15: flat20(95.3), e30: flat20(null),
      e65: flat20(90), fibLevels: [{ label: '50%', price: 95.2 }], fibFromIdx: 0, atr: 2 })
    expect(spots.map(sp => sp.barI)).toEqual([8, 16])
  })
  it('requires the close back on the right side of the level', () => {
    const c2 = [...c]; c2[8] = 94     // closed below the level → not a test that held
    const spots = findConfluenceSpots({ ...base, c: c2, reversals: hammer,
      e15: flat(97), e65: flat(90), fibLevels: [{ label: '50%', price: 97 }] })
    expect(spots).toEqual([])
  })
})

describe('activeFvgs', () => {
  it('keeps unfilled gaps in range, newest 3 per side', () => {
    const g = (startI, kind, endI = null, top = 101, bot = 100) => ({ startI, kind, endI, top, bot })
    const out = activeFvgs([g(1, 'bull'), g(2, 'bull'), g(3, 'bull', 5), g(4, 'bull'), g(5, 'bull'),
      g(6, 'bear'), g(7, 'bull', null, 500, 499)], 90, 110)
    expect(out.map(x => x.startI)).toEqual([2, 4, 5, 6])
  })
})
