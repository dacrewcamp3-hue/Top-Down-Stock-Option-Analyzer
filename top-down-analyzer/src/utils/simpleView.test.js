import { describe, it, expect } from 'vitest'
import { buildSimpleView, buildPlan, buildSize, buildRisk } from './simpleView'

const base = (over = {}) => ({
  ticker: 'SPY', price: 100, healthLevel: 'ok', sessionOpen: true, cooldownActive: false,
  vix: 15, earningsDays: 60, weeklySignal: 'BULLISH', atr: 2, targets: [], account: 10000, riskPct: 1,
  master: { direction: 'CALL', blocked: false, confidence: 72, tfScore: 3, conflicts: [] },
  alertEval: { level: 'ENTRY', direction: 'CALL', failed: [] },
  ...over,
})

describe('buildSimpleView status', () => {
  it('GO when every entry check passed', () => {
    const v = buildSimpleView(base())
    expect(v.status).toBe('GO')
    expect(v.plan.stop).toBe(97)
  })
  it('WAIT lists what it is waiting on in plain words', () => {
    const v = buildSimpleView(base({ alertEval: { level: 'WATCH', direction: 'CALL', failed: [{ id: 'gate3' }, { id: 'session' }] } }))
    expect(v.status).toBe('WAIT')
    expect(v.waiting).toEqual(['two closed 4-hour candles on the right side of the 8 EMA', 'the market to open (9:30 ET)'])
  })
  it('NO TRADE with no direction, or blocked', () => {
    expect(buildSimpleView(base({ master: { direction: null } })).status).toBe('NO TRADE')
    const b = buildSimpleView(base({ master: { direction: 'CALL', blocked: true, blockReason: 'VIX 30 with bearish weekly' } }))
    expect(b.status).toBe('NO TRADE'); expect(b.why).toContain('VIX 30')
    expect(b.plan).toBeNull()
  })
  it('NO TRADE when earnings are within 14 days', () => {
    expect(buildSimpleView(base({ earningsDays: 10 })).status).toBe('NO TRADE')
  })
  it('STOP beats everything: stale data, cool-down, VIX panic', () => {
    expect(buildSimpleView(base({ healthLevel: 'bad' })).status).toBe('STOP')
    expect(buildSimpleView(base({ cooldownActive: true })).status).toBe('STOP')
    expect(buildSimpleView(base({ vix: 40 })).status).toBe('STOP')
  })
  it('does not GO if the alert direction differs from the master direction', () => {
    expect(buildSimpleView(base({ alertEval: { level: 'ENTRY', direction: 'PUT', failed: [] } })).status).toBe('WAIT')
  })
})

describe('plan and size', () => {
  it('uses chart targets beyond price, else 2R / 3R', () => {
    expect(buildPlan({ direction: 'CALL', price: 100, atr: 2, targets: [99, 108, 104] })).toMatchObject({ t1: 104, t2: 108, r1: 1.3, t1BelowMin: true, fromChart: true })
    // targets closer than 1× risk are ignored (intraday levels vs a 4H stop)
    expect(buildPlan({ direction: 'CALL', price: 100, atr: 2, targets: [100.05, 100.6] })).toMatchObject({ t1: 106, t2: 109, fromChart: false })
    // a far chart T1 with no T2 gets a T2 one more R beyond it
    expect(buildPlan({ direction: 'CALL', price: 100, atr: 2, targets: [112] })).toMatchObject({ t1: 112, t2: 115, r2: 5 })
    expect(buildPlan({ direction: 'PUT', price: 100, atr: 2 })).toMatchObject({ stop: 103, t1: 94, t2: 91, r1: 2 })
  })
  it('sizes shares to a fixed dollar risk', () => {
    expect(buildSize({ account: 10000, riskPct: 1, riskPerShare: 3, price: 100 })).toEqual({ riskDollars: 100, shares: 33, cappedByCash: false, sharesCost: 3300, maxOptionSpend: 100 })
    // tight stop on a small account: risk says 100 shares, cash allows 20
    expect(buildSize({ account: 2000, riskPct: 2, riskPerShare: 0.4, price: 100 })).toMatchObject({ shares: 20, cappedByCash: true })
  })
  it('risk light goes red on earnings within 14 days and yellow on VIX above 22', () => {
    expect(buildRisk({ healthLevel: 'ok', vix: 15, earningsDays: 7, sessionOpen: true }).level).toBe('red')
    expect(buildRisk({ healthLevel: 'ok', vix: 24, earningsDays: 60, sessionOpen: true }).level).toBe('yellow')
    expect(buildRisk({ healthLevel: 'ok', vix: 15, earningsDays: 60, sessionOpen: false }).level).toBe('green')
  })
})
