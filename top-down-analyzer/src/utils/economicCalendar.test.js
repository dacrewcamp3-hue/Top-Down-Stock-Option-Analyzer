import { describe, it, expect } from 'vitest'
import {
  ALL_EVENTS, CALENDAR_COVERAGE_END, getUpcomingEvents, getCalendarRisk, getCalendarCoverage,
} from './economicCalendar'

const dow = d => new Date(d + 'T12:00:00Z').getUTCDay()

describe('economic calendar data integrity', () => {
  it('every event is a valid weekday date', () => {
    for (const e of ALL_EVENTS) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Number.isNaN(Date.parse(e.date))).toBe(false)
      expect([1, 2, 3, 4, 5]).toContain(dow(e.date))
    }
  })
  it('is sorted ascending', () => {
    const dates = ALL_EVENTS.map(e => e.date)
    expect(dates).toEqual([...dates].sort())
  })
  it('uses official NFP dates, not "first Friday" (Jan 1 and Oct 1, 2027 are wrong)', () => {
    const nfp = ALL_EVENTS.filter(e => e.type === 'NFP').map(e => e.date)
    expect(nfp).toContain('2027-01-08')
    expect(nfp).toContain('2027-10-08')
    expect(nfp).not.toContain('2027-01-01')
    expect(nfp).not.toContain('2027-10-01')
  })
  it('covers every series through the stated coverage window', () => {
    for (const type of ['FOMC', 'CPI', 'PPI', 'NFP', 'GDP']) {
      const last = ALL_EVENTS.filter(e => e.type === type).at(-1).date
      expect(last >= '2027-10-01').toBe(true)
    }
    expect(CALENDAR_COVERAGE_END >= '2027-12-31').toBe(true)
  })
})

describe('getUpcomingEvents', () => {
  it('finds the January 2027 CPI/PPI with whole-day distances', () => {
    const evts = getUpcomingEvents(3, new Date('2027-01-11T17:00:00Z'))   // Mon noon ET
    expect(evts.map(e => [e.type, e.date, e.daysAway])).toEqual([
      ['CPI', '2027-01-13', 2],
      ['PPI', '2027-01-14', 3],
    ])
  })
  it('uses the ET date — an evening ET lookup does not roll into tomorrow', () => {
    // 2026-12-10T01:00Z is still Dec 9, 8pm ET → Dec 10 CPI is 1 day away, not today
    const cpi = getUpcomingEvents(2, new Date('2026-12-10T01:00:00Z')).find(e => e.type === 'CPI')
    expect(cpi.daysAway).toBe(1)
  })
  it('FOMC within 5 days is extreme risk', () => {
    expect(getCalendarRisk(7, new Date('2027-01-25T15:00:00Z'))).toBe('extreme')
  })
})

describe('getCalendarCoverage', () => {
  it('is not stale today and flags staleness 45 days before the end', () => {
    expect(getCalendarCoverage(new Date('2026-12-20T15:00:00Z')).stale).toBe(false)
    expect(getCalendarCoverage(new Date('2027-12-01T15:00:00Z')).stale).toBe(true)
  })
})
