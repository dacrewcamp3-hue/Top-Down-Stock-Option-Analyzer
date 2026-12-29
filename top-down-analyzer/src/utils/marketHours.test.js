import { describe, it, expect } from 'vitest'
import { nyseHolidays, nyseEarlyCloses, getMarketSession, isMarketOpen, etParts, barSession } from './marketHours'

const sorted = s => [...s].sort()
const at = iso => new Date(iso)   // all inputs are explicit UTC instants

describe('nyseHolidays — matches NYSE published calendars', () => {
  it('2026', () => {
    expect(sorted(nyseHolidays(2026))).toEqual([
      '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
      '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    ])
  })
  it('2027 (Juneteenth, July 4 and Christmas all shift for weekends)', () => {
    expect(sorted(nyseHolidays(2027))).toEqual([
      '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
      '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
    ])
  })
  it('does not observe a Saturday New Year’s Day on the prior Friday (2028)', () => {
    const h = nyseHolidays(2028)
    expect([...h].some(d => d.startsWith('2027'))).toBe(false)
    expect(h.has('2028-01-01')).toBe(false)
    expect(h.has('2028-04-14')).toBe(true)   // Good Friday 2028
  })
})

describe('nyseEarlyCloses', () => {
  it('2025: July 3, day after Thanksgiving, Christmas Eve', () => {
    expect(sorted(nyseEarlyCloses(2025))).toEqual(['2025-07-03', '2025-11-28', '2025-12-24'])
  })
  it('2026: no July 3 early close (it is the observed holiday)', () => {
    expect(sorted(nyseEarlyCloses(2026))).toEqual(['2026-11-27', '2026-12-24'])
  })
  it('2027: only the day after Thanksgiving', () => {
    expect(sorted(nyseEarlyCloses(2027))).toEqual(['2027-11-26'])
  })
})

describe('getMarketSession (evaluated in ET regardless of local timezone)', () => {
  it('regular weekday session', () => {
    expect(getMarketSession(at('2026-12-21T15:00:00Z')).session).toBe('open')   // Mon 10:00 ET
    expect(getMarketSession(at('2026-12-21T12:00:00Z')).session).toBe('pre')    // 07:00 ET
    expect(getMarketSession(at('2026-12-21T22:00:00Z')).session).toBe('after')  // 17:00 ET
    expect(getMarketSession(at('2026-12-22T02:00:00Z')).session).toBe('closed') // 21:00 ET
  })
  it('holiday is closed all day', () => {
    const s = getMarketSession(at('2026-12-25T15:00:00Z'))                      // Fri 10:00 ET
    expect(s.session).toBe('closed')
    expect(s.reason).toBe('holiday')
  })
  it('early close ends the regular session at 13:00 ET', () => {
    const before = getMarketSession(at('2026-12-24T17:30:00Z'))                  // 12:30 ET
    expect(before.session).toBe('open')
    expect(before.earlyClose).toBe(true)
    expect(getMarketSession(at('2026-12-24T18:30:00Z')).session).toBe('after')  // 13:30 ET
  })
  it('weekend uses the ET weekday, not the local one', () => {
    // Fri 23:30 Pacific = Sat 02:30 ET
    expect(getMarketSession(at('2026-12-19T07:30:00Z')).reason).toBe('weekend')
  })
  it('handles daylight saving time (EDT open at 13:30Z)', () => {
    expect(isMarketOpen(at('2027-07-06T13:29:00Z'))).toBe(false)
    expect(isMarketOpen(at('2027-07-06T13:30:00Z'))).toBe(true)
  })
  it('etParts reports the ET date across the UTC midnight boundary', () => {
    expect(etParts(at('2026-12-21T03:00:00Z')).dateStr).toBe('2026-12-20')
  })
})

describe('barSession', () => {
  // Unix seconds for an ET wall-clock time (EST = UTC-5 in December, EDT = UTC-4 in July)
  const et = (iso, offsetH) => Date.parse(`${iso}:00Z`) / 1000 + offsetH * 3600
  it('labels a normal winter day', () => {
    expect(barSession(et('2026-12-28T04:00', 5))).toBe('pre')
    expect(barSession(et('2026-12-28T09:25', 5))).toBe('pre')
    expect(barSession(et('2026-12-28T09:30', 5))).toBe('regular')
    expect(barSession(et('2026-12-28T15:55', 5))).toBe('regular')
    expect(barSession(et('2026-12-28T16:00', 5))).toBe('after')
    expect(barSession(et('2026-12-28T19:55', 5))).toBe('after')
    expect(barSession(et('2026-12-28T20:00', 5))).toBeNull()
    expect(barSession(et('2026-12-28T03:55', 5))).toBeNull()
  })
  it('handles daylight time', () => {
    expect(barSession(et('2026-07-15T16:05', 4))).toBe('after')
    expect(barSession(et('2026-07-15T09:30', 4))).toBe('regular')
  })
  it('moves after-hours to 1:00–5:00pm on an early close (day after Thanksgiving 2026)', () => {
    expect(barSession(et('2026-11-27T12:55', 5))).toBe('regular')
    expect(barSession(et('2026-11-27T13:00', 5))).toBe('after')
    expect(barSession(et('2026-11-27T16:55', 5))).toBe('after')
    expect(barSession(et('2026-11-27T17:00', 5))).toBeNull()
  })
  it('weekend and holidays have no session', () => {
    expect(barSession(et('2026-12-26T10:00', 5))).toBeNull()   // Saturday
    expect(barSession(et('2026-12-25T10:00', 5))).toBeNull()   // Christmas
    expect(barSession(null)).toBeNull()
  })
})
