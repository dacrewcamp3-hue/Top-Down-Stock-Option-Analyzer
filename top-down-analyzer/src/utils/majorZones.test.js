import { describe, it, expect } from 'vitest'
import { detectZones, buildZoneMap, zonesHit, zoneLabel, powerCandles, atrSeries, tfTag } from './majorZones'

// Bar builder: each entry [open, high, low, close, volume?]
function bars(rows, t0 = 1_700_000_000, step = 86400) {
  return {
    opens:      rows.map(r => r[0]),
    highs:      rows.map(r => r[1]),
    lows:       rows.map(r => r[2]),
    closes:     rows.map(r => r[3]),
    volumes:    rows.map(r => r[4] ?? 1000),
    timestamps: rows.map((_, i) => t0 + i * step),
  }
}
// Quiet bar around `p` with a 1-point range (ATR ≈ 1)
const q = (p, dir = 1) => [p - 0.1 * dir, p + 0.5, p - 0.5, p + 0.1 * dir]

describe('atrSeries', () => {
  it('averages true range', () => {
    const b = bars([q(100), q(100), q(100)])
    const a = atrSeries(b.highs, b.lows, b.closes)
    expect(a[2]).toBeCloseTo(1, 5)
  })
})

describe('detectZones', () => {
  it('finds a BUY zone at the base before a strong rally', () => {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([100.2, 100.4, 99.6, 99.9])      // base (small red)  — index 20
    rows.push([100, 102.2, 99.9, 102, 3000])   // push
    rows.push([102, 103.6, 101.9, 103.5, 3000])
    for (let i = 0; i < 5; i++) rows.push(q(103.5))
    const z = detectZones(bars(rows), 'D').filter(z => z.kind === 'buy')
    expect(z.length).toBe(1)
    expect(z[0].i).toBe(20)
    expect(z[0].top).toBeCloseTo(100.2, 5)   // top of base body
    expect(z[0].bot).toBeCloseTo(99.6, 5)    // base low
    expect(z[0].tests).toBe(0)
    expect(z[0].id).toMatch(/^D-buy-/)
  })

  it('finds a SELL zone at the base before a strong drop', () => {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([99.9, 100.4, 99.7, 100.1])       // base (small green)
    rows.push([100, 100.1, 97.8, 98, 3000])
    rows.push([98, 98.1, 96.4, 96.5, 3000])
    for (let i = 0; i < 5; i++) rows.push(q(96.5))
    const z = detectZones(bars(rows), 'D').filter(z => z.kind === 'sell')
    expect(z.length).toBe(1)
    expect(z[0].bot).toBeCloseTo(99.9, 5)
    expect(z[0].top).toBeCloseTo(100.4, 5)
  })

  it('ignores a push that is too small', () => {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([100.2, 100.4, 99.6, 99.9])
    rows.push([100, 100.9, 99.9, 100.8])        // only +0.4 past the base high
    for (let i = 0; i < 5; i++) rows.push(q(100.8))
    expect(detectZones(bars(rows), 'D').filter(z => z.kind === 'buy' && z.i === 20)).toHaveLength(0)
  })

  it('drops a BUY zone once a bar closes below it', () => {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([100.2, 100.4, 99.6, 99.9])
    rows.push([100, 102.2, 99.9, 102, 3000])
    rows.push([102, 103.6, 101.9, 103.5, 3000])
    rows.push([103.5, 103.6, 99, 99.2])         // closes below 99.6
    expect(detectZones(bars(rows), 'D').filter(z => z.i === 20)).toHaveLength(0)
  })

  it('counts tests and drops a used-up zone', () => {
    const base = []
    for (let i = 0; i < 20; i++) base.push(q(100, i % 2 ? 1 : -1))
    base.push([100.2, 100.4, 99.6, 99.9])
    base.push([100, 102.2, 99.9, 102, 3000])
    base.push([102, 103.6, 101.9, 103.5, 3000])
    const dip = [101.5, 101.6, 100.0, 101.0], away = [101.2, 103, 101.1, 102.8]
    const once = detectZones(bars([...base, dip, away]), 'D').find(z => z.i === 20)
    expect(once.tests).toBe(1)
    const many = detectZones(bars([...base, dip, away, dip, away, dip, away]), 'D').find(z => z.i === 20)
    expect(many).toBeUndefined()
  })

  it('returns [] for too few bars or missing data', () => {
    expect(detectZones(null)).toEqual([])
    expect(detectZones(bars([q(1), q(1)]))).toEqual([])
  })
})

describe('buildZoneMap', () => {
  // Daily: SELL zone near 110, BUY zone near 100; price ends ~105
  function daily() {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([100.2, 100.4, 99.6, 99.9])
    rows.push([100, 102.2, 99.9, 102, 3000])
    rows.push([102, 104.6, 101.9, 104.5, 3000])
    for (let p = 105; p <= 110; p++) rows.push(q(p))
    rows.push([109.9, 110.4, 109.7, 110.1])
    rows.push([110, 110.1, 107.8, 108, 3000])
    rows.push([108, 108.1, 105.4, 105.5, 3000])
    for (let i = 0; i < 4; i++) rows.push(q(105.5))
    return bars(rows)
  }

  it('picks the nearest SELL zone above and BUY zone below', () => {
    const map = buildZoneMap({ D: daily() }, 105.5)
    expect(map.up[0].kind).toBe('sell')
    expect(map.up[0].bot).toBeGreaterThan(105.5)
    expect(map.up[0].rank).toBe(1)
    expect(map.down[0].kind).toBe('buy')
    expect(map.down[0].top).toBeLessThan(105.5)
    expect(map.down[0].tfs).toEqual(['D'])
    expect(tfTag(map.down[0])).toBe('D')
  })

  it('merges the same zone found on two timeframes', () => {
    const d = daily()
    const map = buildZoneMap({ D: d, '4H': d }, 105.5)
    expect(map.down[0].tfs).toEqual(['D', '4H'])
    expect(tfTag(map.down[0])).toBe('D+4H')
  })

  it('reports a hit when price reaches a target zone (or gaps through it)', () => {
    const map = buildZoneMap({ D: daily() }, 105.5)
    const targets = [...map.up, ...map.down]
    const up = map.up[0], dn = map.down[0]
    expect(zonesHit(targets, 105.5)).toEqual([])
    expect(zonesHit(targets, (up.top + up.bot) / 2).map(h => h.id)).toEqual([up.id])
    expect(zonesHit(targets, up.top + 5).map(h => h.id)).toEqual([up.id])
    expect(zonesHit(targets, dn.bot - 1).map(h => h.id)).toContain(dn.id)
    expect(zoneLabel(up)).toBe('SELL ZONE 1')
    expect(zoneLabel(dn)).toBe('BUY ZONE 1')
  })

  it('keeps a zone as a target while price is inside it', () => {
    const first = buildZoneMap({ D: daily() }, 105.5).up[0]
    const mid = (first.top + first.bot) / 2
    const map = buildZoneMap({ D: daily() }, mid)
    expect(map.up[0].id).toBe(first.id)
    expect(map.up[0].inside).toBe(true)
    expect(map.inside.map(z => z.id)).toContain(first.id)
  })

  it('returns null without a price or bars', () => {
    expect(buildZoneMap(null, 100)).toBeNull()
    expect(buildZoneMap({ D: daily() }, null)).toBeNull()
    expect(buildZoneMap({}, 100)).toBeNull()
  })
})

describe('powerCandles', () => {
  it('flags only the big pushes', () => {
    const rows = []
    for (let i = 0; i < 20; i++) rows.push(q(100, i % 2 ? 1 : -1))
    rows.push([100, 102.2, 99.9, 102])          // +2 body — power bull
    rows.push([102, 102.3, 101.8, 102.1])
    rows.push([102, 102.1, 100.4, 100.5])       // -1.5 body — power bear
    const pc = powerCandles(bars(rows))
    expect(pc.get(20)).toBe('bull')
    expect(pc.has(21)).toBe(false)
    expect(pc.get(22)).toBe('bear')
  })
})
