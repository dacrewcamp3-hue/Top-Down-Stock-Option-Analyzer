// Signal tracker — records every real signal the app gives and grades what price did next.
//
// Why: the app says CALL / PUT / NO TRADE, but nothing checked afterwards whether those
// calls worked. This gives honest, live results instead of hopes.
//
// What is recorded (one per ticker + kind + direction per ET day):
//   ENTRY   — the "BUY CALLS / BUY PUTS" alert (all 3 gates passed, confirmed twice)
//   VERDICT — the master signal reading CALL or PUT (not blocked) during market hours
//
// How each one is graded — fixed rules, same for every signal:
//   Entry  = price when the signal fired
//   Risk   = 1.5 × ATR(14) of the 4H bars (same stop the R:R planner uses)
//   Stop   = entry − risk (CALL) / entry + risk (PUT)
//   Then 15-minute bars after the signal are walked in order:
//     • a bar that touches the stop ends the trade — even if the same bar also touched a
//       target (we can't know which came first, so we assume the worse one)
//     • +1R / +2R / +3R and the chart's T1 are marked when first touched before the stop
//     • tracking ends at +3R, at the stop, or after 14 calendar days (~10 trading days)
//   Result:
//     WIN     — reached +2R before the stop (your minimum 2:1)
//     PARTIAL — reached +1R but not +2R, then stopped or ran out of time
//     LOSS    — stopped before +1R
//     EXPIRED — 14 days with neither +1R nor the stop
//     OPEN    — still being tracked

export const TRACKER_KEY   = 'tdsa-signal-tracker'
export const TRACK_DAYS    = 14
export const STOP_ATR_MULT = 1.5
const MAX_SIGNALS = 500
const DAY_MS = 86_400_000

export function etDay(ms) {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
}

/** ATR(14) of OHLC arrays (simple average of true range over the last 14 bars). */
export function atr14(bars) {
  const h = bars?.highs, l = bars?.lows, c = bars?.closes
  if (!h?.length || !l?.length || !c?.length || c.length < 2) return null
  const n = c.length
  let sum = 0, cnt = 0
  for (let i = Math.max(1, n - 14); i < n; i++) {
    if (h[i] == null || l[i] == null || c[i - 1] == null) continue
    sum += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))
    cnt++
  }
  return cnt ? sum / cnt : null
}

/** Build a new tracked signal. Returns null when the inputs can't define a trade. */
export function buildSignal({ ticker, kind, direction, price, atr, t1 = null, confidence = null, grade = null, now = Date.now() }) {
  if (!ticker || (direction !== 'CALL' && direction !== 'PUT')) return null
  if (!(price > 0) || !(atr > 0)) return null
  const risk = STOP_ATR_MULT * atr
  const sgn  = direction === 'CALL' ? 1 : -1
  const r = k => +(price + sgn * k * risk).toFixed(4)
  // T1 only counts if it is on the right side of entry
  const t1ok = t1 != null && isFinite(t1) && (direction === 'CALL' ? t1 > price : t1 < price) ? +t1 : null
  return {
    id: `${ticker}-${kind}-${direction}-${now}`,
    ticker, kind, dir: direction, t: now, day: etDay(now),
    entry: +price, risk, stop: r(-1), r1: r(1), r2: r(2), r3: r(3), t1: t1ok,
    confidence, grade,
    status: 'OPEN', result: 'OPEN',
    hit: { r1: false, r2: false, r3: false, t1: false },
    stopped: false, maxR: 0, lastR: 0, closedAt: null, checkedAt: null,
  }
}

/** True when the same ticker + kind + direction was already recorded on this ET day. */
export function alreadyRecorded(list, sig) {
  return list.some(s => s.ticker === sig.ticker && s.kind === sig.kind && s.dir === sig.dir && s.day === sig.day)
}

function resultOf(s) {
  if (s.hit.r2) return 'WIN'
  if (s.status === 'OPEN') return 'OPEN'
  if (s.hit.r1) return 'PARTIAL'
  if (s.stopped) return 'LOSS'
  return 'EXPIRED'
}

/**
 * Grade a signal against bars (timestamps in seconds, parallel highs/lows/closes).
 * Pure and repeatable: always re-walks from the signal time, so checking twice gives the
 * same answer. Bars that started before the signal fired are skipped.
 */
export function resolveSignal(sig, bars, now = Date.now()) {
  if (!sig || sig.status !== 'OPEN') return sig
  const ts = bars?.timestamps, hs = bars?.highs, ls = bars?.lows, cs = bars?.closes
  const s = { ...sig, hit: { r1: false, r2: false, r3: false, t1: false }, stopped: false, maxR: 0, lastR: 0, checkedAt: now }
  const isCall = s.dir === 'CALL'
  const toR = px => (isCall ? px - s.entry : s.entry - px) / s.risk
  const endMs = s.t + TRACK_DAYS * DAY_MS
  let done = false, lastBarMs = null

  if (ts?.length) {
    for (let i = 0; i < ts.length && !done; i++) {
      const ms = ts[i] * 1000
      if (ms < s.t) continue           // bar began before the signal
      if (ms > endMs) break
      const hi = hs[i], lo = ls[i], cl = cs[i]
      if (hi == null || lo == null) continue
      lastBarMs = ms
      const adverse = isCall ? lo : hi
      const favor   = isCall ? hi : lo
      if (isCall ? adverse <= s.stop : adverse >= s.stop) {   // stop first — conservative
        s.stopped = true; s.lastR = -1; s.closedAt = ms; done = true; break
      }
      const fr = toR(favor)
      if (fr > s.maxR) s.maxR = fr
      if (fr >= 1) s.hit.r1 = true
      if (fr >= 2) s.hit.r2 = true
      if (s.t1 != null && (isCall ? favor >= s.t1 : favor <= s.t1)) s.hit.t1 = true
      if (cl != null) s.lastR = toR(cl)
      if (fr >= 3) { s.hit.r3 = true; s.lastR = 3; s.closedAt = ms; done = true }
    }
  }
  if (!done && now > endMs) { done = true; s.closedAt = lastBarMs ?? endMs }
  s.maxR = +s.maxR.toFixed(2)
  s.lastR = +s.lastR.toFixed(2)
  s.status = done ? 'DONE' : 'OPEN'
  s.result = resultOf(s)
  return s
}

/** Which bars to fetch to cover a signal from its start: 15M for recent, 1H for older. */
export function barsRequestFor(sig, now = Date.now()) {
  const ageDays = (now - sig.t) / DAY_MS
  return ageDays <= 25 ? { interval: '15m', range: '1mo' } : { interval: '1h', range: '3mo' }
}

/** Summary stats for a group of signals (finished ones only count toward the rates). */
export function summarize(list) {
  const done = list.filter(s => s.status === 'DONE')
  const n = done.length
  const count = k => done.filter(s => s.result === k).length
  const pct = k => (n ? Math.round(count(k) / n * 100) : null)
  const hitPct = key => (n ? Math.round(done.filter(s => s.hit[key]).length / n * 100) : null)
  const withT1 = done.filter(s => s.t1 != null)
  return {
    total: list.length, open: list.length - n, done: n,
    win: count('WIN'), partial: count('PARTIAL'), loss: count('LOSS'), expired: count('EXPIRED'),
    winPct: pct('WIN'), lossPct: pct('LOSS'),
    r1Pct: hitPct('r1'), r2Pct: hitPct('r2'), r3Pct: hitPct('r3'),
    t1Pct: withT1.length ? Math.round(withT1.filter(s => s.hit.t1).length / withT1.length * 100) : null,
    t1N: withT1.length,
    avgMaxR: n ? +(done.reduce((a, s) => a + s.maxR, 0) / n).toFixed(2) : null,
  }
}

export function confidenceBucket(c) {
  if (c == null) return 'n/a'
  if (c >= 75) return 'High (75+)'
  if (c >= 55) return 'Medium (55–74)'
  return 'Low (<55)'
}

// ── Storage ──────────────────────────────────────────────────────────────────
export function loadSignals() {
  try { const v = JSON.parse(localStorage.getItem(TRACKER_KEY) || '[]'); return Array.isArray(v) ? v : [] }
  catch { return [] }
}

export function saveSignals(list) {
  try {
    localStorage.setItem(TRACKER_KEY, JSON.stringify(list.slice(-MAX_SIGNALS)))
    window.dispatchEvent(new Event('tdsa-signals-changed'))
  } catch { /* storage full or unavailable */ }
}

/** Record a signal unless the same one was already recorded today. Returns true if added. */
export function recordSignal(input) {
  const sig = buildSignal(input)
  if (!sig) return false
  const list = loadSignals()
  if (alreadyRecorded(list, sig)) return false
  saveSignals([...list, sig])
  return true
}
