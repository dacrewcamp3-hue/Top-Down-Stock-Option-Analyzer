// Major US macro events — FOMC, CPI, NFP, PPI, GDP.
//
// Every date below is copied from the agency's own published schedule (verified 2026-12-20):
//   FOMC  federalreserve.gov/monetarypolicy/fomccalendars.htm   (decision = day 2, ~2:00pm ET)
//   CPI   bls.gov/schedule/news_release/cpi.htm                 (8:30am ET)
//   PPI   bls.gov/schedule/news_release/ppi.htm                 (8:30am ET)
//   NFP   bls.gov/schedule/news_release/empsit.htm              (8:30am ET)
//   GDP   bea.gov/news/schedule  — advance estimates only       (8:30am ET)
//
// NFP is deliberately NOT computed as "first Friday of the month": BLS ties the release to
// the week containing the 12th, so it lands on the second Friday when the first is too early
// (e.g. Jan 8 and Oct 8, 2027). Past dates are pruned — only forward-looking lookups use this.
//
// ⚠ MAINTENANCE: extend these lists before CALENDAR_COVERAGE_END. The app logs a warning
// starting 45 days before coverage runs out, and getCalendarCoverage() exposes the status.

// ── FOMC decision dates (FOMC dates are tentative until confirmed at the prior meeting) ──
const FOMC = [
  '2026-01-28','2026-03-18','2026-04-29','2026-06-17',
  '2026-07-29','2026-09-16','2026-10-28','2026-12-09',
  '2027-01-27','2027-03-17','2027-04-28','2027-06-09',
  '2027-07-28','2027-09-15','2027-10-27','2027-11-17',
  '2028-01-26',
]

// ── CPI release dates ──────────────────────────────────────────────────────────────────
const CPI = [
  '2026-11-10','2026-12-10',
  '2027-01-13','2027-02-11','2027-03-10','2027-04-13','2027-05-12','2027-06-10',
  '2027-07-14','2027-08-11','2027-09-14','2027-10-14','2027-11-10','2027-12-10',
]

// ── PPI release dates ──────────────────────────────────────────────────────────────────
const PPI = [
  '2026-11-13','2026-12-15',
  '2027-01-14','2027-02-12','2027-03-12','2027-04-14','2027-05-13','2027-06-11',
  '2027-07-15','2027-08-10','2027-09-10','2027-10-15','2027-11-12','2027-12-15',
]

// ── NFP (Employment Situation) release dates ──────────────────────────────────────────
const NFP = [
  '2026-11-06','2026-12-04',
  '2027-01-08','2027-02-05','2027-03-05','2027-04-02','2027-05-07','2027-06-04',
  '2027-07-02','2027-08-06','2027-09-03','2027-10-08','2027-11-05','2027-12-03',
]

// ── GDP advance estimate dates ─────────────────────────────────────────────────────────
const GDP = [
  '2027-01-28','2027-04-29','2027-07-29','2027-10-28',
]

/** Last date through which every series above is known to be complete. */
export const CALENDAR_COVERAGE_END = '2027-12-31'
const COVERAGE_WARN_DAYS = 45

// ── Build master event list ───────────────────────────────────────────────────────────
export const ALL_EVENTS = [
  ...FOMC.map(d => ({ date: d, type: 'FOMC', label: 'Fed Rate Decision',       impact: 'extreme'  })),
  ...CPI.map(d  => ({ date: d, type: 'CPI',  label: 'CPI Inflation Report',     impact: 'high'     })),
  ...NFP.map(d  => ({ date: d, type: 'NFP',  label: 'Jobs Report (NFP)',         impact: 'high'     })),
  ...GDP.map(d  => ({ date: d, type: 'GDP',  label: 'GDP Advance Estimate',      impact: 'high'     })),
  ...PPI.map(d  => ({ date: d, type: 'PPI',  label: 'PPI Producer Price Index',  impact: 'moderate' })),
].sort((a, b) => a.date.localeCompare(b.date))

// Today's date in US Eastern Time as YYYY-MM-DD. Using UTC here (the old behavior) rolled
// the date over at 7–8pm ET, dropping that day's events in the evening.
function etDateStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now)
}

// Whole calendar days between two YYYY-MM-DD strings (b − a).
function dayDiff(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

/**
 * Coverage status of the hardcoded schedule.
 * { end, daysLeft, stale } — stale is true once within COVERAGE_WARN_DAYS of the end.
 */
export function getCalendarCoverage(now = new Date()) {
  const daysLeft = dayDiff(etDateStr(now), CALENDAR_COVERAGE_END)
  return { end: CALENDAR_COVERAGE_END, daysLeft, stale: daysLeft <= COVERAGE_WARN_DAYS }
}

let warned = false
function warnIfStale(now) {
  if (warned) return
  const cov = getCalendarCoverage(now)
  if (cov.stale) {
    warned = true
    console.warn(`[economicCalendar] Macro event dates run out ${cov.end} (${cov.daysLeft} days). ` +
      'Add the next year\'s FOMC/CPI/PPI/NFP/GDP dates in src/utils/economicCalendar.js.')
  }
}

/**
 * Returns upcoming macro events within `lookAheadDays` from today (ET).
 * Each event: { date, type, label, impact, daysAway, riskLevel }
 * riskLevel: 'extreme' | 'high' | 'moderate' | 'monitor'
 */
export function getUpcomingEvents(lookAheadDays = 30, now = new Date()) {
  warnIfStale(now)
  const todayStr = etDateStr(now)

  return ALL_EVENTS
    .map(e => ({ e, daysAway: dayDiff(todayStr, e.date) }))
    .filter(({ daysAway }) => daysAway >= 0 && daysAway <= lookAheadDays)
    .map(({ e, daysAway }) => {
      const riskLevel =
        e.impact === 'extreme' && daysAway <= 5  ? 'extreme'
      : e.impact === 'extreme' && daysAway <= 14 ? 'high'
      : e.impact === 'high'    && daysAway <= 3  ? 'high'
      : e.impact === 'high'    && daysAway <= 10 ? 'moderate'
      : 'monitor'
      return { ...e, daysAway, riskLevel }
    })
}

/**
 * Returns the single highest risk level from events in the next `days` window.
 */
export function getCalendarRisk(days = 7, now = new Date()) {
  const evts = getUpcomingEvents(days, now)
  if (evts.some(e => e.riskLevel === 'extreme')) return 'extreme'
  if (evts.some(e => e.riskLevel === 'high'))    return 'high'
  if (evts.some(e => e.riskLevel === 'moderate'))return 'moderate'
  if (evts.some(e => e.riskLevel === 'monitor')) return 'monitor'
  return 'clear'
}
