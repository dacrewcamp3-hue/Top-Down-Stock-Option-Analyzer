import { describe, it, expect, beforeEach } from 'vitest'
import {
  evaluateAlert, closed4HTrigger, extensionFrom4HEma, dataFreshness,
  inCooldown, markCooldown, expiresAt, isExpired, takeNewToday, ALERT_RULES,
} from './alertEngine'

// Minimal localStorage for the node test environment
beforeEach(() => {
  const store = new Map()
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  }
})

// 30 flat bars at 100, then a gentle rise — last bars sit just above the 8 EMA (not extended)
const rising = () => ({ closes: [...Array(30).fill(100), 100.2, 100.4, 100.6, 100.8] })
const NOW = Date.UTC(2026, 11, 21, 16, 0)   // a Monday, 11:00 ET

function baseCtx(over = {}) {
  return {
    confluenceSignal: 'CALL',
    master:       { direction: 'CALL', blocked: false },
    weeklySignal: 'BULLISH',
    dailyGate:    'pass',
    adx:          { adx: 25, plusDI: 30, minusDI: 15 },
    fourHBars:    rising(),
    orbSignal:    null, orbBreakDir: null,
    earningsDays: 40,
    chainLoaded:  true, optionsEmpty: false,
    freshness:    { fresh: true, reason: null },
    sessionOpen:  false,   // false → the last 4H bar counts as closed
    ...over,
  }
}

describe('evaluateAlert', () => {
  it('ENTRY only when every check passes', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, fourHBars: { closes: [...rising().closes, 100.9] } }))
    expect(ev.failed.map(c => c.id)).toEqual([])
    expect(ev.level).toBe('ENTRY')
    expect(ev.direction).toBe('CALL')
  })

  it('market closed → never ENTRY or WATCH', () => {
    const ev = evaluateAlert(baseCtx())
    expect(ev.level).toBe('NONE')
    expect(ev.failed.map(c => c.id)).toContain('session')
  })

  it('master signal blocked (e.g. VIX gate) → no ENTRY, no WATCH', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, master: { direction: null, blocked: true, blockReason: 'VIX > 28' } }))
    expect(ev.level).toBe('NONE')
    expect(ev.checks.find(c => c.id === 'master').detail).toBe('VIX > 28')
  })

  it('gates missing but direction valid → WATCH, not ENTRY', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, dailyGate: 'fail' }))
    expect(ev.level).toBe('WATCH')
    expect(ev.failed.map(c => c.id)).toEqual(['gate2'])
  })

  it('stale data → NONE', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, freshness: { fresh: false, reason: 'old' } }))
    expect(ev.level).toBe('NONE')
  })

  it('earnings within 14 days blocks ENTRY', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, earningsDays: 10 }))
    expect(ev.level).toBe('WATCH')
    expect(ev.failed.map(c => c.id)).toEqual(['earnings'])
  })

  it('options chain loading → pending, empty chain → blocked', () => {
    const loading = evaluateAlert(baseCtx({ sessionOpen: true, fourHBars: { closes: [...rising().closes, 100.9] }, chainLoaded: false }))
    expect(loading.level).toBe('WATCH')
    expect(loading.pending).toBe(true)
    const empty = evaluateAlert(baseCtx({ sessionOpen: true, optionsEmpty: true }))
    expect(empty.failed.map(c => c.id)).toContain('options')
  })

  it('extended > 1.5% from the 4H 8 EMA → missed entry', () => {
    const ev = evaluateAlert(baseCtx({ sessionOpen: true, fourHBars: { closes: [...Array(30).fill(100), 101, 102, 104, 106] } }))
    expect(ev.failed.map(c => c.id)).toContain('extended')
    expect(ev.checks.find(c => c.id === 'extended').detail).toMatch(/missed entry/)
  })

  it('ORB entry counts only in the trade direction', () => {
    const flat = { closes: Array(34).fill(100) }   // no 4H trigger
    const bull = evaluateAlert(baseCtx({ sessionOpen: true, fourHBars: flat, orbSignal: 'ENTER', orbBreakDir: 'bull' }))
    expect(bull.checks.find(c => c.id === 'gate3').pass).toBe(true)
    const bear = evaluateAlert(baseCtx({ sessionOpen: true, fourHBars: flat, orbSignal: 'ENTER', orbBreakDir: 'bear' }))
    expect(bear.checks.find(c => c.id === 'gate3').pass).toBe(false)
  })

  it('NO TRADE → NONE with no checks', () => {
    expect(evaluateAlert(baseCtx({ confluenceSignal: 'NO TRADE' })).level).toBe('NONE')
  })
})

describe('closed4HTrigger', () => {
  it('ignores the forming bar while the session is open', () => {
    // Two closed bars below the EMA, forming bar spikes above → not a trigger yet
    const closes = [...Array(30).fill(100), 99, 98.5, 102]
    expect(closed4HTrigger({ closes }, 'CALL', true)).toBe('none')
    expect(closed4HTrigger({ closes }, 'CALL', false)).toBe('one')
  })
  it('2 closed bars above the 8 EMA → confirmed', () => {
    expect(closed4HTrigger(rising(), 'CALL', false)).toBe('confirmed')
    expect(closed4HTrigger(rising(), 'PUT', false)).toBe('none')
  })
})

describe('extension and freshness', () => {
  it('extension is signed % from the 4H 8 EMA', () => {
    expect(extensionFrom4HEma({ closes: Array(20).fill(50) })).toBeCloseTo(0, 6)
    expect(extensionFrom4HEma(rising())).toBeGreaterThan(0)
  })
  it('stale refresh or delayed 5M bar → not fresh', () => {
    expect(dataFreshness({ lastUpdatedMs: NOW - 30_000, lastBarMs: NOW - 60_000, sessionOpen: true, now: NOW }).fresh).toBe(true)
    expect(dataFreshness({ lastUpdatedMs: NOW - 5 * 60_000, lastBarMs: NOW, sessionOpen: true, now: NOW }).fresh).toBe(false)
    expect(dataFreshness({ lastUpdatedMs: NOW, lastBarMs: NOW - 20 * 60_000, sessionOpen: true, now: NOW }).fresh).toBe(false)
    expect(dataFreshness({ lastUpdatedMs: null, sessionOpen: true, now: NOW }).fresh).toBe(false)
  })
})

describe('cooldown, expiry, new-today', () => {
  it('30-minute cooldown', () => {
    expect(inCooldown('SPY|ENTRY|CALL', NOW)).toBe(false)
    markCooldown('SPY|ENTRY|CALL', NOW)
    expect(inCooldown('SPY|ENTRY|CALL', NOW + 29 * 60_000)).toBe(true)
    expect(inCooldown('SPY|ENTRY|CALL', NOW + ALERT_RULES.cooldownMs + 1)).toBe(false)
    expect(inCooldown('SPY|ENTRY|PUT', NOW)).toBe(false)
  })
  it('alerts expire', () => {
    const a = { expiresAt: expiresAt('ENTRY', NOW) }
    expect(isExpired(a, NOW + 59 * 60_000)).toBe(false)
    expect(isExpired(a, NOW + 61 * 60_000)).toBe(true)
  })
  it('scanner: only new setups per ET day', () => {
    expect(takeNewToday(['scan|AAPL|CALL', 'scan|NVDA|PUT'], NOW)).toEqual(['scan|AAPL|CALL', 'scan|NVDA|PUT'])
    expect(takeNewToday(['scan|AAPL|CALL', 'scan|TSLA|CALL'], NOW + 5 * 60_000)).toEqual(['scan|TSLA|CALL'])
    expect(takeNewToday(['scan|AAPL|CALL'], NOW + 24 * 3600_000)).toEqual(['scan|AAPL|CALL'])   // next day resets
  })
})
