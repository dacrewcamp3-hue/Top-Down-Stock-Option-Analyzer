import { describe, it, expect } from 'vitest'
import { checkDataHealth, ohlcIssues, duplicateWeeks, outOfOrder } from './dataHealth'

const NOW = Date.UTC(2026, 11, 22, 16, 0)   // Tue 11:00 ET
function series(n, stepSec, endSec, px = 100) {
  const timestamps = Array.from({ length: n }, (_, i) => endSec - (n - 1 - i) * stepSec)
  const c = timestamps.map(() => px)
  return { timestamps, opens: c.slice(), highs: c.map(v => v + 1), lows: c.map(v => v - 1), closes: c, volumes: c.map(() => 1000) }
}
const nowSec = NOW / 1000
const healthy = () => ({
  W: series(60, 7 * 86400, nowSec - 86400), D: series(200, 86400, nowSec - 3600),
  '4H': series(100, 14400, nowSec - 600), '1H': series(100, 3600, nowSec - 600),
  '15M': series(100, 900, nowSec - 300), '5M': series(100, 300, nowSec - 120),
})
const base = (over = {}) => ({
  now: NOW, sessionOpen: true, lastUpdatedMs: NOW - 30_000, tfBars: healthy(), livePrice: 100,
  vixData: { current: 15 }, breadthData: {}, optionsChain: {}, chainFetchDone: true, earningsDate: new Date(NOW + 30 * 86400000),
  ...over,
})

describe('checkDataHealth', () => {
  it('is green when everything is current', () => {
    const r = checkDataHealth(base())
    expect(r.level).toBe('ok')
  })
  it('is red when the refresh is over 10 minutes old during the session', () => {
    expect(checkDataHealth(base({ lastUpdatedMs: NOW - 11 * 60_000 })).level).toBe('bad')
  })
  it('does not flag an old refresh when the market is closed', () => {
    const r = checkDataHealth(base({ sessionOpen: false, lastUpdatedMs: NOW - 3 * 3600_000 }))
    expect(r.items.find(i => i.id === 'refresh').level).toBe('ok')
  })
  it('is red when the 5M feed is delayed', () => {
    const tf = healthy(); tf['5M'] = series(100, 300, nowSec - 20 * 60)
    expect(checkDataHealth(base({ tfBars: tf })).items.find(i => i.id === 'bar5').level).toBe('bad')
  })
  it('is red when a timeframe is missing', () => {
    const tf = healthy(); delete tf['4H']
    expect(checkDataHealth(base({ tfBars: tf })).level).toBe('bad')
  })
  it('warns when the quote and the bars disagree', () => {
    expect(checkDataHealth(base({ livePrice: 102 })).items.find(i => i.id === 'quote').level).toBe('warn')
  })
  it('warns when VIX is missing; breadth limitation is info only', () => {
    const r = checkDataHealth(base({ vixData: null }))
    expect(r.level).toBe('warn')
    expect(r.items.find(i => i.id === 'breadth').level).toBe('info')
  })
})

describe('bar checks', () => {
  it('finds bad OHLC rows', () => {
    const b = series(5, 300, nowSec); b.highs[4] = 99   // high below close
    expect(ohlcIssues(b)).toBe(1)
  })
  it('finds duplicate weeks and out-of-order bars', () => {
    const mon = Date.UTC(2026, 11, 21, 14, 30) / 1000
    expect(duplicateWeeks({ timestamps: [mon - 7 * 86400, mon, mon + 3 * 86400] })).toBe(1)
    expect(outOfOrder({ timestamps: [1, 3, 2] })).toBe(1)
  })
})
