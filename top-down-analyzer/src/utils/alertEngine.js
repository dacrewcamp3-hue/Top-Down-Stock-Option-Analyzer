// Alert engine — decides whether a CALL/PUT alert is an ENTRY, a WATCH, or nothing.
//
// Why this exists: the old alert fired "BUY CALLS / PUTS" the moment the confluence
// score flipped. It ignored the master-signal blocks (VIX, Wyckoff, 4H conflict) and the
// entry trigger (Gate 3), recalculated on 4H bars that were still forming, had no cooldown,
// and never checked that the data was fresh or the market open. Result: stale and
// premature buy alerts.
//
// Rules (all must pass for ENTRY — the only level that says BUY):
//   1. Direction      — confluence CALL/PUT and the master signal agree, not blocked
//   2. Gate 1 Weekly  — weekly alignment matches the direction
//   3. Gate 2 Daily   — daily gate passes AND ADX ≥ 21 with the right DI on top
//   4. Gate 3 Entry   — 4H 2-bar close on the right side of the 8 EMA using CLOSED bars
//                       only, or a confirmed ORB entry (ENTER / RECAPTURED)
//   5. Not extended   — price within 1.5% of the 4H 8 EMA (beyond = missed entry)
//   6. Earnings       — not within 14 days
//   7. Options exist  — chain loaded and not empty (holds until it loads)
//   8. Fresh data     — last refresh < 2 min old; during the session, newest 5M bar < 15 min old
//   9. Market open    — regular session only
// The App also requires ENTRY on 2 consecutive refreshes and a 30-minute cooldown.

import { calcEMASeries } from './indicators'
import { FAST_EMA } from './fastEma'

export const ALERT_RULES = {
  cooldownMs:        30 * 60 * 1000,
  confirmRefreshes:  2,
  maxExtensionPct:   1.5,
  earningsBlockDays: 14,
  maxRefreshAgeMs:   2 * 60 * 1000,
  maxBarAgeMs:       15 * 60 * 1000,
  expiry: { ENTRY: 60, WATCH: 30, CANCELLED: 30, ORB: 20, VWAP: 20, ZONE: 30 },   // minutes
}

/** 4H 8-EMA 2-bar read on CLOSED bars only. While the session is open the last 4H bar is
 *  still forming, so it is excluded. Returns 'confirmed' | 'one' | 'none' for `direction`. */
export function closed4HTrigger(fourHBars, direction, sessionOpen) {
  const closes = fourHBars?.closes
  if (!closes || closes.length < 4 || (direction !== 'CALL' && direction !== 'PUT')) return 'none'
  const ema = calcEMASeries(closes, FAST_EMA)
  const n   = closes.length
  const li  = sessionOpen ? n - 2 : n - 1     // last CLOSED bar
  const pi  = li - 1
  if (pi < 0 || ema[li] == null || ema[pi] == null) return 'none'
  const right = i => direction === 'CALL' ? closes[i] > ema[i] : closes[i] < ema[i]
  if (right(li) && right(pi)) return 'confirmed'
  if (right(li)) return 'one'
  return 'none'
}

/** % distance of the latest price from the 4H 8 EMA (positive = above). */
export function extensionFrom4HEma(fourHBars) {
  const closes = fourHBars?.closes
  if (!closes?.length) return null
  const ema = calcEMASeries(closes, FAST_EMA)
  const e = ema[ema.length - 1], p = closes[closes.length - 1]
  if (e == null || !p) return null
  return (p - e) / e * 100
}

/** Is the data current enough to alert on? */
export function dataFreshness({ lastUpdatedMs, lastBarMs, sessionOpen, now = Date.now() }) {
  if (!lastUpdatedMs) return { fresh: false, reason: 'No data loaded yet' }
  const refreshAge = now - lastUpdatedMs
  if (refreshAge > ALERT_RULES.maxRefreshAgeMs) {
    return { fresh: false, reason: `Last refresh ${Math.round(refreshAge / 60000)} min ago — data may be stale` }
  }
  if (sessionOpen && lastBarMs) {
    const barAge = now - lastBarMs
    if (barAge > ALERT_RULES.maxBarAgeMs) {
      return { fresh: false, reason: `Newest 5M bar is ${Math.round(barAge / 60000)} min old — feed delayed` }
    }
  }
  return { fresh: true, reason: null }
}

/**
 * Evaluate the current state for one ticker.
 * Returns { level: 'ENTRY' | 'WATCH' | 'NONE', direction, checks[], failed[], pending }.
 * `pending` = everything passes except the options chain is still loading.
 */
export function evaluateAlert(ctx) {
  const {
    confluenceSignal, master, weeklySignal, dailyGate, adx,
    fourHBars, orbSignal, orbBreakDir, earningsDays, chainLoaded, optionsEmpty,
    freshness, sessionOpen,
  } = ctx
  const dir = confluenceSignal === 'CALL' || confluenceSignal === 'PUT' ? confluenceSignal : null
  if (!dir) return { level: 'NONE', direction: null, checks: [], failed: [], pending: false }

  const isCall = dir === 'CALL'
  const masterOk = !!master && !master.blocked && master.direction === dir
  const g1 = weeklySignal === (isCall ? 'BULLISH' : 'BEARISH')
  const adxOk = adx != null && adx.adx >= 21 && (isCall ? adx.plusDI > adx.minusDI : adx.minusDI > adx.plusDI)
  const g2 = dailyGate === 'pass' && adxOk
  const fourH = closed4HTrigger(fourHBars, dir, sessionOpen)
  // ORB counts only when the break is in the trade's direction (a bear-break ENTER is not a CALL trigger)
  const orbOk = (orbSignal === 'ENTER' || orbSignal === 'RECAPTURED') && orbBreakDir === (isCall ? 'bull' : 'bear')
  const g3 = fourH === 'confirmed' || orbOk
  const ext = extensionFrom4HEma(fourHBars)
  const notExtended = ext == null || (isCall ? ext <= ALERT_RULES.maxExtensionPct : ext >= -ALERT_RULES.maxExtensionPct)
  const earningsOk = earningsDays == null || earningsDays <= 0 || earningsDays > ALERT_RULES.earningsBlockDays
  const optionsOk = chainLoaded && !optionsEmpty

  const checks = [
    { id: 'master',   label: 'Master signal agrees',  pass: masterOk,
      detail: masterOk ? `${dir} confirmed` : (master?.blockReason ?? `Master signal is ${master?.direction ?? 'NO TRADE'}`) },
    { id: 'gate1',    label: 'Gate 1 · Weekly',        pass: g1,  detail: `Weekly ${weeklySignal ?? 'not loaded'}` },
    { id: 'gate2',    label: 'Gate 2 · Daily + ADX',   pass: g2,
      detail: dailyGate !== 'pass' ? 'Daily gate not passed' : adxOk ? `ADX ${adx.adx.toFixed(0)} aligned` : 'ADX < 21 or DI not aligned' },
    { id: 'gate3',    label: 'Gate 3 · Entry trigger', pass: g3,
      detail: fourH === 'confirmed' ? `4H 2 closed bars ${isCall ? 'above' : 'below'} EMA ${FAST_EMA}`
        : orbOk ? `ORB ${orbSignal}` : fourH === 'one' ? `4H 1 of 2 closed bars — wait for the 2nd close` : 'No closed-bar trigger yet' },
    { id: 'extended', label: 'Not extended',           pass: notExtended,
      detail: ext == null ? 'n/a' : `${ext >= 0 ? '+' : ''}${ext.toFixed(2)}% from 4H EMA ${FAST_EMA}${notExtended ? '' : ' — missed entry, do not chase'}` },
    { id: 'earnings', label: 'Earnings clear',         pass: earningsOk,
      detail: earningsDays == null ? 'Date not loaded' : earningsOk ? `${earningsDays}d away` : `Earnings in ${earningsDays}d` },
    { id: 'options',  label: 'Options available',      pass: optionsOk,
      detail: !chainLoaded ? 'Options chain loading' : optionsEmpty ? 'No listed options' : 'Chain loaded' },
    { id: 'fresh',    label: 'Fresh data',             pass: !!freshness?.fresh, detail: freshness?.reason ?? 'Current' },
    { id: 'session',  label: 'Market open',            pass: !!sessionOpen, detail: sessionOpen ? 'Regular session' : 'Market closed' },
  ]
  const failed = checks.filter(c => !c.pass)
  if (!failed.length) return { level: 'ENTRY', direction: dir, checks, failed, pending: false }

  const onlyChainLoading = failed.length === 1 && failed[0].id === 'options' && !chainLoaded
  // WATCH: direction is valid (master agrees, weekly aligned) and data is live — entry not yet earned
  const watch = masterOk && g1 && !!freshness?.fresh && !!sessionOpen
  return { level: watch ? 'WATCH' : 'NONE', direction: dir, checks, failed, pending: onlyChainLoading }
}

// ── Cooldown store (survives page reloads, so a reload can't re-fire an alert) ──
const COOLDOWN_KEY = 'tdsa-alert-cooldown'
function loadCooldowns() { try { return JSON.parse(localStorage.getItem(COOLDOWN_KEY) ?? '{}') } catch { return {} } }

export function inCooldown(key, now = Date.now()) {
  const ts = loadCooldowns()[key]
  return ts != null && now - ts < ALERT_RULES.cooldownMs
}

export function markCooldown(key, now = Date.now()) {
  const all = loadCooldowns()
  all[key] = now
  for (const k of Object.keys(all)) if (now - all[k] > 24 * 60 * 60 * 1000) delete all[k]   // prune > 1 day
  try { localStorage.setItem(COOLDOWN_KEY, JSON.stringify(all)) } catch {}
}

/** Minutes → absolute expiry timestamp. */
export function expiresAt(kind, now = Date.now()) {
  return now + (ALERT_RULES.expiry[kind] ?? 30) * 60 * 1000
}

export function isExpired(alert, now = Date.now()) {
  return alert?.expiresAt != null && now > alert.expiresAt
}

// ── "Already alerted today" store — the scanner alerts only on NEW setups ──────
const SEEN_KEY = 'tdsa-alert-seen'
function etDate(now) { return new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }

/** Returns the subset of `keys` not yet alerted today (ET), and records them as alerted. */
export function takeNewToday(keys, now = Date.now()) {
  const today = etDate(now)
  let store = {}
  try { store = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') } catch { /* ignore */ }
  if (store.date !== today) store = { date: today, keys: [] }
  const seen = new Set(store.keys)
  const fresh = keys.filter(k => !seen.has(k))
  if (fresh.length) {
    store.keys = [...seen, ...fresh]
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(store)) } catch { /* ignore */ }
  }
  return fresh
}
