// Data health — checks that every number the app shows is current and makes sense.
// A wrong number that looks right is the most dangerous thing a trading app can show,
// so each feed is checked and the worst result sets the header light:
//   ok   (green)  — everything current and consistent
//   warn (yellow) — something is delayed, missing or odd; read signals with care
//   bad  (red)    — core price data is stale or broken; don't act on signals
//   info          — known limitation, never changes the light

import { etWeekIndex } from './weeklyBars'

const RANK = { ok: 0, info: 0, warn: 1, bad: 2 }
const TF_MIN_BARS = { W: 20, D: 50, '4H': 30, '1H': 30, '15M': 30, '5M': 30 }

const ago = ms => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

/** OHLC problems in the last `look` bars: high below open/close, low above, or missing values. */
export function ohlcIssues(bars, look = 20) {
  const o = bars?.opens, h = bars?.highs, l = bars?.lows, c = bars?.closes
  if (!c?.length) return 0
  let bad = 0
  for (let i = Math.max(0, c.length - look); i < c.length; i++) {
    const vals = [o?.[i], h[i], l[i], c[i]]
    if (vals.some(v => v == null || !isFinite(v) || v <= 0)) { bad++; continue }
    const top = Math.max(o?.[i] ?? c[i], c[i]), bot = Math.min(o?.[i] ?? c[i], c[i])
    if (h[i] < top - 1e-6 || l[i] > bot + 1e-6) bad++
  }
  return bad
}

/** Count of bars that sit in the same ET week as the bar before them. */
export function duplicateWeeks(bars) {
  const ts = bars?.timestamps
  if (!ts?.length) return 0
  let n = 0
  for (let i = 1; i < ts.length; i++) if (etWeekIndex(ts[i]) === etWeekIndex(ts[i - 1])) n++
  return n
}

/** Timestamps must strictly increase. */
export function outOfOrder(bars) {
  const ts = bars?.timestamps
  if (!ts?.length) return 0
  let n = 0
  for (let i = 1; i < ts.length; i++) if (!(ts[i] > ts[i - 1])) n++
  return n
}

export function checkDataHealth({
  now = Date.now(), sessionOpen = false, lastUpdatedMs = null,
  tfBars = {}, livePrice = null, vixData = null, breadthData = null,
  optionsChain = null, chainFetchDone = false, earningsDate = null,
}) {
  const items = []
  const add = (id, label, level, detail) => items.push({ id, label, level, detail })

  // 1. Refresh age
  if (!lastUpdatedMs) add('refresh', 'Last refresh', 'bad', 'No data loaded yet')
  else {
    const age = now - lastUpdatedMs
    const level = !sessionOpen ? 'ok' : age > 10 * 60_000 ? 'bad' : age > 2 * 60_000 ? 'warn' : 'ok'
    add('refresh', 'Last refresh', level, `${ago(age)}${!sessionOpen ? ' · market closed' : ''}`)
  }

  // 2. Newest 5M bar (only meaningful while the market is open)
  const ts5 = tfBars['5M']?.timestamps
  if (sessionOpen) {
    if (!ts5?.length) add('bar5', 'Newest 5M bar', 'bad', 'No 5M bars')
    else {
      const age = now - ts5[ts5.length - 1] * 1000
      add('bar5', 'Newest 5M bar', age > 15 * 60_000 ? 'bad' : age > 7 * 60_000 ? 'warn' : 'ok', `${ago(age)}${age > 15 * 60_000 ? ' — feed delayed' : ''}`)
    }
  }

  // 3. Every timeframe loaded, ordered and sane
  for (const tf of ['W', 'D', '4H', '1H', '15M', '5M']) {
    const b = tfBars[tf]
    const n = b?.closes?.length ?? 0
    if (!n) { add(`tf-${tf}`, `${tf} bars`, 'bad', 'Not loaded'); continue }
    const probs = []
    let level = 'ok'
    if (n < TF_MIN_BARS[tf]) { probs.push(`only ${n} bars`); level = 'warn' }
    const ooo = outOfOrder(b); if (ooo) { probs.push(`${ooo} out of order`); level = 'bad' }
    const oh = ohlcIssues(b); if (oh) { probs.push(`${oh} bad OHLC in last 20`); level = level === 'bad' ? 'bad' : 'warn' }
    if (tf === 'W') { const dup = duplicateWeeks(b); if (dup) { probs.push(`${dup} duplicate week${dup > 1 ? 's' : ''}`); level = level === 'bad' ? 'bad' : 'warn' } }
    add(`tf-${tf}`, `${tf} bars`, level, probs.length ? probs.join(' · ') : `${n} bars`)
  }

  // 4. Live quote agrees with the bars
  const c5 = tfBars['5M']?.closes, cD = tfBars.D?.closes
  const lastBar = c5?.[c5.length - 1] ?? cD?.[cD?.length - 1]
  if (livePrice > 0 && lastBar > 0) {
    const diff = Math.abs(livePrice - lastBar) / lastBar * 100
    const lim = sessionOpen ? 1 : 3   // after hours the quote can move away from the last regular bar
    add('quote', 'Quote vs bars', diff > lim ? 'warn' : 'ok',
      `quote $${livePrice.toFixed(2)} vs bar $${lastBar.toFixed(2)} (${diff.toFixed(2)}% apart)`)
  }

  // 5. Supporting feeds
  add('vix', 'VIX', vixData?.current != null ? 'ok' : 'warn', vixData?.current != null ? `${(+vixData.current).toFixed(2)}` : 'Not loaded — VIX gates are off')
  add('breadth', 'Market breadth', breadthData ? 'info' : 'warn',
    breadthData ? 'SPY / QQQ / IWM trend + VIX (NYSE internals no longer served by Yahoo)' : 'Not loaded')
  add('options', 'Options chain',
    !chainFetchDone ? 'warn' : optionsChain?.empty ? 'info' : optionsChain ? 'ok' : 'warn',
    !chainFetchDone ? 'Loading…' : optionsChain?.empty ? 'No listed options' : optionsChain ? 'Loaded' : 'Failed to load')
  add('earnings', 'Earnings date', earningsDate ? 'ok' : 'info',
    earningsDate ? new Date(earningsDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No date found — check before holding through earnings')

  const worst = items.reduce((w, it) => (RANK[it.level] > RANK[w] ? it.level : w), 'ok')
  return { level: worst, items }
}
