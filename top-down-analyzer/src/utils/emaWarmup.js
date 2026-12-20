// EMA warm-up history.
//
// An EMA starts from a simple average of its first N bars and needs many more bars to
// "forget" that starting point. With only the history each timeframe normally loads,
// the slow lines came out wrong: daily EMA 200 by up to ~1%, 4H EMA 65 by up to ~0.9%,
// and the weekly / 4H / 15M / 5M EMA 200 could not be drawn at all.
//
// Fix without changing any other indicator: each timeframe's bar arrays stay exactly
// the same length. The OLDER closes (bars before the array's first bar) are attached to
// the `closes` array as a hidden `warmup` property. The EMA functions run through the
// warm-up first and return values only for the visible bars, so they match a
// full-history EMA (what brokers and TradingView show). Everything that is not an EMA —
// Fibonacci, patterns, Wyckoff, cycles, signal history, VWAP, ORB — never sees it.
//
// Arrays made from `closes` (slice, map, spread, concat) do not carry the property, so
// they simply behave as before.

const KEY = 'warmup'

/** Attach the closes of `longBars` that come before `bars`' first bar as EMA warm-up. */
export function attachEmaWarmup(bars, longBars) {
  if (!bars?.closes?.length || !bars.timestamps?.length) return bars
  if (!longBars?.closes?.length || !longBars.timestamps?.length) return bars
  const start = bars.timestamps[0]
  const prefix = []
  for (let i = 0; i < longBars.timestamps.length; i++) {
    if (longBars.timestamps[i] >= start) break
    if (longBars.closes[i] != null && isFinite(longBars.closes[i])) prefix.push(longBars.closes[i])
  }
  if (prefix.length) {
    Object.defineProperty(bars.closes, KEY, { value: prefix, enumerable: false, configurable: true, writable: true })
  }
  return bars
}

/** Warm-up closes attached to an array (empty array if none). */
export function getEmaWarmup(closes) {
  const w = closes?.[KEY]
  return Array.isArray(w) ? w : []
}

/**
 * Run an EMA-series function over warm-up + closes and return only the part that lines
 * up with `closes`. `seriesFn(data, period)` must return one value per input bar.
 */
export function withEmaWarmup(closes, period, seriesFn) {
  const w = getEmaWarmup(closes)
  if (!w.length) return null
  const full = seriesFn(w.concat(Array.from(closes)), period)
  return full.slice(w.length)
}
