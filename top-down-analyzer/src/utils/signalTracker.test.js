import { describe, it, expect } from 'vitest'
import { buildSignal, resolveSignal, summarize, alreadyRecorded, atr14, barsRequestFor, TRACK_DAYS } from './signalTracker'

const T0 = Date.UTC(2026, 11, 21, 15, 0)   // Mon Dec 21 2026 10:00 ET
const MIN = 60_000

// Bars every 15 min starting just after the signal. rows = [high, low, close]
function bars(rows, startMs = T0 + 15 * MIN) {
  return {
    timestamps: rows.map((_, i) => (startMs + i * 15 * MIN) / 1000),
    highs: rows.map(r => r[0]), lows: rows.map(r => r[1]), closes: rows.map(r => r[2]),
  }
}

// CALL at 100, ATR 2 → risk 3, stop 97, 1R 103, 2R 106, 3R 109
const call = () => buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'CALL', price: 100, atr: 2, t1: 104, now: T0 })
const put  = () => buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'PUT',  price: 100, atr: 2, now: T0 })

describe('buildSignal', () => {
  it('sets stop and R levels from 1.5× ATR', () => {
    const s = call()
    expect(s.risk).toBe(3)
    expect([s.stop, s.r1, s.r2, s.r3]).toEqual([97, 103, 106, 109])
    expect(s.t1).toBe(104)
  })
  it('mirrors levels for a PUT and drops a T1 on the wrong side', () => {
    const s = buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'PUT', price: 100, atr: 2, t1: 104, now: T0 })
    expect([s.stop, s.r1, s.r2]).toEqual([103, 97, 94])
    expect(s.t1).toBeNull()
  })
  it('rejects missing price, ATR or direction', () => {
    expect(buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'CALL', price: 0, atr: 2 })).toBeNull()
    expect(buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'CALL', price: 100, atr: null })).toBeNull()
    expect(buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'NO TRADE', price: 100, atr: 2 })).toBeNull()
  })
})

describe('resolveSignal', () => {
  it('WIN when +2R is reached before the stop', () => {
    const s = resolveSignal(call(), bars([[101, 99, 100.5], [104.5, 100, 104], [106.2, 103, 105.8]]), T0 + DAY())
    expect(s.result).toBe('WIN')
    expect(s.hit).toEqual({ r1: true, r2: true, r3: false, t1: true })
    expect(s.status).toBe('OPEN')       // still tracking toward 3R until stop / 3R / time
  })
  it('closes at +3R', () => {
    const s = resolveSignal(call(), bars([[109.5, 100, 109]]), T0 + DAY())
    expect(s.status).toBe('DONE'); expect(s.result).toBe('WIN'); expect(s.lastR).toBe(3)
  })
  it('LOSS when the stop is hit first', () => {
    const s = resolveSignal(call(), bars([[101, 98, 99], [100, 96.9, 97.5], [110, 100, 109]]), T0 + DAY())
    expect(s.status).toBe('DONE'); expect(s.result).toBe('LOSS'); expect(s.hit.r1).toBe(false)
  })
  it('counts a bar that touches both stop and target as the stop', () => {
    const s = resolveSignal(call(), bars([[107, 96, 100]]), T0 + DAY())
    expect(s.result).toBe('LOSS'); expect(s.hit.r2).toBe(false)
  })
  it('PARTIAL when +1R is reached then stopped', () => {
    const s = resolveSignal(call(), bars([[103.5, 100, 103], [103, 96.5, 97]]), T0 + DAY())
    expect(s.result).toBe('PARTIAL')
  })
  it('works for PUTs', () => {
    const s = resolveSignal(put(), bars([[100.5, 96.5, 97], [97, 93.8, 94.2]]), T0 + DAY())
    expect(s.result).toBe('WIN')
  })
  it('ignores bars that started before the signal', () => {
    const s = resolveSignal(call(), bars([[90, 80, 85], [101, 99, 100]], T0 - 15 * MIN), T0 + DAY())
    expect(s.stopped).toBe(false); expect(s.status).toBe('OPEN')
  })
  it('EXPIRED after the tracking window with neither 1R nor the stop', () => {
    const s = resolveSignal(call(), bars([[101, 99, 100.4]]), T0 + (TRACK_DAYS + 1) * DAY())
    expect(s.status).toBe('DONE'); expect(s.result).toBe('EXPIRED')
  })
  it('is repeatable — resolving again gives the same answer', () => {
    const b = bars([[103.5, 100, 103], [101, 99, 100]])
    const a = resolveSignal(call(), b, T0 + DAY())
    expect(resolveSignal(a, b, T0 + DAY())).toEqual(a)
  })
})

describe('helpers', () => {
  it('summarize counts only finished signals toward the rates', () => {
    const win  = resolveSignal(call(), bars([[109.5, 100, 109]]), T0 + DAY())
    const loss = resolveSignal(call(), bars([[100, 96, 97]]), T0 + DAY())
    const open = call()
    const st = summarize([win, loss, open])
    expect(st).toMatchObject({ total: 3, done: 2, open: 1, win: 1, loss: 1, winPct: 50, r1Pct: 50 })
  })
  it('alreadyRecorded matches ticker + kind + direction + ET day', () => {
    const a = call()
    expect(alreadyRecorded([a], call())).toBe(true)
    expect(alreadyRecorded([a], put())).toBe(false)
    expect(alreadyRecorded([a], buildSignal({ ticker: 'SPY', kind: 'ENTRY', direction: 'CALL', price: 100, atr: 2, now: T0 + DAY() }))).toBe(false)
  })
  it('atr14 averages true range', () => {
    expect(atr14({ highs: [10, 12, 13], lows: [9, 10, 11], closes: [10, 11, 12] })).toBe(2)
  })
  it('picks 15M bars for recent signals and 1H for older', () => {
    expect(barsRequestFor({ t: T0 }, T0 + 3 * DAY()).interval).toBe('15m')
    expect(barsRequestFor({ t: T0 }, T0 + 30 * DAY()).interval).toBe('1h')
  })
})

function DAY() { return 86_400_000 }
