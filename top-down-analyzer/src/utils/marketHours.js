// US equity market session logic — the single source of truth for "is the market open?".
//
// Everything is evaluated in America/New_York regardless of the user's own timezone, and is
// aware of NYSE full holidays and 1:00pm early closes. Holidays are computed from NYSE's
// published rules rather than hardcoded, so this never goes stale:
//   • Saturday holiday → observed Friday; Sunday holiday → observed Monday
//   • Exception: New Year's Day on a Saturday is NOT observed (NYSE Rule 7.2)
//   • Good Friday = 2 days before Western Easter
//   • Early close (1:00pm): July 3 when it is Mon–Thu, the day after Thanksgiving, and
//     Christmas Eve when it is Mon–Thu
// Unscheduled closures (e.g. national days of mourning) cannot be predicted and are not
// modelled. Verified against NYSE's published 2026 and 2027 calendars.

const ET = 'America/New_York'

export const OPEN_MIN        = 9 * 60 + 30   // 09:30
export const CLOSE_MIN       = 16 * 60       // 16:00
export const EARLY_CLOSE_MIN = 13 * 60       // 13:00
const PRE_START_MIN          = 4 * 60        // 04:00
const EXTENDED_AFTER_MIN     = 4 * 60        // after-hours runs 4h past the close

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET, year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** ET calendar parts for a Date: { dateStr: 'YYYY-MM-DD', year, weekday: 0–6, minutes }. */
export function etParts(now = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(now).map(x => [x.type, x.value]))
  const hour = Number(p.hour) % 24   // some engines emit "24" for midnight
  return {
    dateStr: `${p.year}-${p.month}-${p.day}`,
    year:    Number(p.year),
    weekday: WEEKDAY[p.weekday],
    minutes: hour * 60 + Number(p.minute),
  }
}

// ── Holiday rules ────────────────────────────────────────────────────────────────────
const pad = n => String(n).padStart(2, '0')
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`            // m is 1-12
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()

function nthWeekday(y, m, weekday, n) {
  const first = dow(y, m, 1)
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7
}
function lastWeekday(y, m, weekday) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return last - ((dow(y, m, last) - weekday + 7) % 7)
}
// Anonymous Gregorian algorithm → [month (1-12), day]
function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return [month, day]
}
function observed(y, m, d) {
  const w = dow(y, m, d)
  const dt = new Date(Date.UTC(y, m - 1, d + (w === 6 ? -1 : w === 0 ? 1 : 0)))
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

const holidayCache = new Map()
/** Set of 'YYYY-MM-DD' NYSE full-day holidays for a year. */
export function nyseHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year)
  const s = new Set()
  if (dow(year, 1, 1) !== 6) s.add(observed(year, 1, 1))     // New Year's (no Sat→Fri)
  s.add(ymd(year, 1, nthWeekday(year, 1, 1, 3)))              // MLK Day
  s.add(ymd(year, 2, nthWeekday(year, 2, 1, 3)))              // Washington's Birthday
  const [em, ed] = easterSunday(year)
  const gf = new Date(Date.UTC(year, em - 1, ed - 2))
  s.add(ymd(year, gf.getUTCMonth() + 1, gf.getUTCDate()))     // Good Friday
  s.add(ymd(year, 5, lastWeekday(year, 5, 1)))                // Memorial Day
  if (year >= 2022) s.add(observed(year, 6, 19))              // Juneteenth
  s.add(observed(year, 7, 4))                                 // Independence Day
  s.add(ymd(year, 9, nthWeekday(year, 9, 1, 1)))              // Labor Day
  s.add(ymd(year, 11, nthWeekday(year, 11, 4, 4)))            // Thanksgiving
  s.add(observed(year, 12, 25))                               // Christmas
  holidayCache.set(year, s)
  return s
}

/** Set of 'YYYY-MM-DD' NYSE 1:00pm early-close days for a year. */
export function nyseEarlyCloses(year) {
  const s = new Set()
  const jul3 = dow(year, 7, 3)
  if (jul3 >= 1 && jul3 <= 4) s.add(ymd(year, 7, 3))
  s.add(ymd(year, 11, nthWeekday(year, 11, 4, 4) + 1))        // day after Thanksgiving
  const dec24 = dow(year, 12, 24)
  if (dec24 >= 1 && dec24 <= 4) s.add(ymd(year, 12, 24))
  return s
}

// ── Session ──────────────────────────────────────────────────────────────────────────
/**
 * Current US equity session.
 * @returns {{ session: 'open'|'pre'|'after'|'closed', reason: null|'weekend'|'holiday',
 *             earlyClose: boolean, closeMin: number, minutes: number, dateStr: string }}
 */
export function getMarketSession(now = new Date()) {
  const { dateStr, year, weekday, minutes } = etParts(now)
  const base = { minutes, dateStr, earlyClose: false, closeMin: CLOSE_MIN, reason: null }
  if (weekday === 0 || weekday === 6) return { ...base, session: 'closed', reason: 'weekend' }
  if (nyseHolidays(year).has(dateStr)) return { ...base, session: 'closed', reason: 'holiday' }

  const earlyClose = nyseEarlyCloses(year).has(dateStr)
  const closeMin   = earlyClose ? EARLY_CLOSE_MIN : CLOSE_MIN
  const session =
      minutes >= OPEN_MIN && minutes < closeMin                         ? 'open'
    : minutes >= PRE_START_MIN && minutes < OPEN_MIN                    ? 'pre'
    : minutes >= closeMin && minutes < closeMin + EXTENDED_AFTER_MIN    ? 'after'
    : 'closed'
  return { ...base, session, earlyClose, closeMin }
}

/** True during the regular session (09:30 to 16:00 ET, or 13:00 on early-close days). */
export function isMarketOpen(now = new Date()) {
  return getMarketSession(now).session === 'open'
}

/**
 * Which session a bar belongs to, from its start time (unix seconds).
 * 'pre' 04:00–09:30 · 'regular' 09:30–close · 'after' close–close+4h · null outside / weekend / holiday.
 * Uses that day's real close, so early-close days (1:00pm) put 1:00–5:00pm in after-hours.
 */
export function barSession(tsSec) {
  if (tsSec == null || !isFinite(tsSec)) return null
  const s = getMarketSession(new Date(tsSec * 1000)).session
  return s === 'open' ? 'regular' : s === 'pre' ? 'pre' : s === 'after' ? 'after' : null
}
