import { describe, it, expect } from 'vitest'
import { calcFibonacci, fibKeyLevels, fibTargets, fibSupportResistance, classifyPullback } from './indicators'

// 20 bars; swing low 100 and swing high 200 placed so the trend direction is controlled.
function bars({ up, lastCloses = [180, 180, 180] }) {
  const highs = Array(20).fill(150), lows = Array(20).fill(150), closes = Array(20).fill(180)
  if (up) { lows[2] = 100; highs[15] = 200 } else { highs[2] = 200; lows[15] = 100 }
  closes.splice(17, 3, ...lastCloses)
  return { highs, lows, closes }
}
const fib = (o) => { const b = bars(o); return calcFibonacci(b.highs, b.lows, b.closes) }
const close = (a, b) => expect(a).toBeCloseTo(b, 6)

describe('calcFibonacci — standard retracement convention', () => {
  it('uptrend: levels are measured down from the swing high', () => {
    const f = fib({ up: true })
    expect(f.isUptrend).toBe(true)
    close(f.ret236, 176.4); close(f.ret382, 161.8); close(f.ret500, 150)
    close(f.ret618, 138.2); close(f.ret786, 121.4)
    expect(f.levels.find(l => l.label === '0%').price).toBe(200)
    expect(f.levels.find(l => l.label === '100%').price).toBe(100)
    close(f.ext1272, 227.2); close(f.ext1618, 261.8)
    expect(f.retracements).toBe(f.levels)
    expect(f.byPrice[0].label).toBe('0%')
  })

  it('downtrend: levels are measured up from the swing low', () => {
    const f = fib({ up: false })
    expect(f.isUptrend).toBe(false)
    close(f.ret382, 138.2); close(f.ret618, 161.8)
    close(f.ext1272, 72.8); close(f.ext1618, 38.2)
  })

  it('agrees with classifyPullback depth at the 61.8% line', () => {
    const f = fib({ up: true })
    const n = 30
    const closes = Array(n).fill(f.ret618)
    const pb = classifyPullback({ ...f, currentPrice: f.ret618 }, { closes, volumes: Array(n).fill(1000) })
    expect(pb.retracePct).toBeCloseTo(61.8, 1)
  })

  it('trim / entry 2-bar cross signals sit on the 23.6% and 61.8% retracements', () => {
    const trim = fib({ up: true, lastCloses: [195, 170, 170] })
    close(trim.trimLevel, 176.4)
    expect(trim.crossBelowTrim).toBe(true)
    expect(trim.crossAboveEntry).toBe(false)
    const entry = fib({ up: true, lastCloses: [130, 140, 141] })
    close(entry.entryLevel, 138.2)
    expect(entry.crossAboveEntry).toBe(true)
  })
})

describe('Fibonacci helpers', () => {
  it('fibKeyLevels labels anchors and extensions honestly', () => {
    const labels = fibKeyLevels(fib({ up: true })).map(l => l.label)
    expect(labels).toContain('Swing high')
    expect(labels).toContain('Swing low')
    expect(labels).toContain('61.8%')
    expect(labels).toContain('127.2% ext')
    expect(fibKeyLevels(null)).toEqual([])
  })

  it('fibTargets: CALL targets above price, nearest first', () => {
    const t = fibTargets(fib({ up: true }), 150, true).map(l => +l.price.toFixed(1))
    expect(t).toEqual([161.8, 200, 227.2, 261.8])
  })

  it('fibTargets: PUT targets below price, nearest first', () => {
    const t = fibTargets(fib({ up: true }), 150, false).map(l => +l.price.toFixed(1))
    expect(t).toEqual([138.2, 100])
  })

  it('fibSupportResistance returns the nearest level on each side', () => {
    const { support, resistance } = fibSupportResistance(fib({ up: true }), 155)
    close(support.price, 150)
    close(resistance.price, 161.8)
    expect(fibSupportResistance(null, 150)).toEqual({ support: null, resistance: null })
  })
})

describe('computeExitPlan (shared by Exit Plan, The Play, Decision stack, Discipline check)', () => {
  it('CALL: 1.5×ATR stop, nearest Fib levels ahead as T1/T2', async () => {
    const { computeExitPlan } = await import('./exitPlan')
    const plan = computeExitPlan({ currentPrice: 150, direction: 'CALL', atr: 4, fibLevels: fib({ up: true }), volumeProfile: null })
    expect(plan.stop).toBe(144)
    close(plan.target1.val, 161.8); expect(plan.target1.label).toBe('Fib 38.2% Ret.')
    expect(plan.target2.val).toBe(200); expect(plan.target2.label).toBe('Fib swing high')
    expect(plan.rr1).toBe('2.0')
  })

  it('falls back to ATR multiples when no Fib level is ahead', async () => {
    const { computeExitPlan } = await import('./exitPlan')
    const plan = computeExitPlan({ currentPrice: 300, direction: 'CALL', atr: 5, fibLevels: fib({ up: true }), volumeProfile: null })
    expect(plan.target1.label).toBe('2× ATR target'); expect(plan.target1.val).toBe(310)
    expect(plan.target2.label).toBe('4× ATR target')
  })
})
