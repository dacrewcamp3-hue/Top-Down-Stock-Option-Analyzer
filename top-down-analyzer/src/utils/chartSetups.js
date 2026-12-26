// Chart setup helpers — pure functions behind three Charts-tab overlays:
//   1. chartPullback      → the pullback-depth badge + entry-zone band
//   2. findConfluenceSpots → "A+" markers: reversal candle AT stacked levels, with the trend
//   3. activeFvgs         → unfilled fair value gaps worth drawing
// Everything here reads REAL OHLC (never Heikin-Ashi), same as every other chart signal.

import { calcFibonacci, classifyPullback } from './indicators'

export const SWING_LOOKBACK = 120   // same window calcFibonacci uses for the daily Fibonacci

/**
 * Absolute indices of the swing high / swing low inside the last `lookback` bars.
 * Uses the same "first bar that sets the extreme" rule as calcFibonacci.
 */
export function swingIndices(highs, lows, lookback = SWING_LOOKBACK) {
  const n = highs?.length ?? 0
  if (!n) return null
  const start = Math.max(0, n - lookback)
  let peakIdx = start, troughIdx = start
  for (let i = start + 1; i < n; i++) {
    if (highs[i] > highs[peakIdx]) peakIdx = i
    if (lows[i] < lows[troughIdx]) troughIdx = i
  }
  return { peakIdx, troughIdx }
}

/**
 * Pullback depth for THIS chart's own latest swing — the Move Classifier applied to the
 * timeframe you are looking at. Returns null when there is no usable swing.
 *   retracePct  0% = at the swing extreme, 100% = fully back to the swing start
 *   zone        38.2–50% retracement prices (the prime entry zone)
 *   line618     61.8% retracement (beyond it = retracement, not a pullback)
 *   extremeIdx  absolute bar index of the swing extreme the pullback is measured from
 */
export function chartPullback({ highs, lows, closes, volumes }) {
  if (!closes?.length || !highs?.length || !lows?.length) return null
  const fib = calcFibonacci(highs, lows, closes, SWING_LOOKBACK)
  if (!fib) return null
  const pb = classifyPullback(fib, { closes, volumes: volumes ?? [] })
  if (!pb) return null
  const idx = swingIndices(highs, lows, SWING_LOOKBACK)
  return {
    ...pb,
    fib,
    zoneHi: Math.max(fib.ret382, fib.ret500),
    zoneLo: Math.min(fib.ret382, fib.ret500),
    line618: fib.ret618,
    extremeIdx: fib.isUptrend ? idx.peakIdx : idx.troughIdx,
  }
}

/**
 * A+ confluence spots: a reversal candle that tests stacked support (bull) or resistance
 * (bear) in the direction of the trend. Needs the candle PLUS at least 2 of:
 *   Fib   — 38.2 / 50 / 61.8% retracement of the chart's swing (only after the swing extreme)
 *   EMA   — the 15, 30 or 65 EMA at that bar
 *   Zone  — order block, prior-day high/low or VWAP (each only after it existed)
 * Trend filter: bull spots need the close above the 65 EMA, bear spots below it.
 * "Tests" = the bar's wick reached the level (within tolerance) and it closed on the right side.
 *
 * All indices are window-relative (same as the chart's xOf).
 */
export function findConfluenceSpots({
  h, l, c, reversals = [], e15 = [], e30 = [], e65 = [], vwap = [],
  fibLevels = [], fibFromIdx = Infinity, zones = [], levels = [], atr = null,
}) {
  const spots = []
  const seen = new Set()
  for (const r of reversals) {
    const i = r.barI
    if (i == null || i < 0 || i >= c.length || seen.has(i)) continue
    const bull = r.kind === 'bull'
    const close = c[i]
    const trend = e65[i]
    if (close == null || trend == null) continue
    if (bull ? close <= trend : close >= trend) continue   // with the trend only

    const tol = Math.max((atr ?? 0) * 0.25, close * 0.0015)
    // The pattern can span up to 3 bars — use its most extreme wick
    const from = Math.max(0, i - 2)
    const test = bull ? Math.min(...l.slice(from, i + 1)) : Math.max(...h.slice(from, i + 1))
    const hitsLevel = p => p != null && isFinite(p) && (bull
      ? test <= p + tol && close >= p - tol
      : test >= p - tol && close <= p + tol)
    const hitsZone = z => (bull
      ? test <= z.top + tol && close >= z.bot - tol
      : test >= z.bot - tol && close <= z.top + tol)

    const reasons = []
    if (i >= fibFromIdx) {
      const f = fibLevels.find(fl => hitsLevel(fl.price))
      if (f) reasons.push(`Fib ${f.label}`)
    }
    const ema = [[15, e15[i]], [30, e30[i]], [65, e65[i]]].find(([, val]) => hitsLevel(val))
    if (ema) reasons.push(`EMA ${ema[0]}`)
    // Zones / levels count only once they existed (fromI = the bar they were confirmed on)
    const live = z => z.fromI == null || i > z.fromI
    const zone = zones.find(z => live(z) && (z.kind == null || z.kind === (bull ? 'bull' : 'bear')) && hitsZone(z))
      ?? levels.find(lv => live(lv) && hitsLevel(lv.p))
      ?? (hitsLevel(vwap[i]) ? { name: 'VWAP' } : null)
    if (zone) reasons.push(zone.name)

    if (reasons.length >= 2) {
      seen.add(i)
      spots.push({ barI: i, kind: r.kind, pattern: r.name, reasons, price: test })
    }
  }
  // One marker per test: back-to-back pattern bars at the same level are the same spot —
  // keep the first one of each cluster (same direction, within MIN_GAP bars)
  const MIN_GAP = 5
  const lastKept = {}
  return spots.sort((a, b) => a.barI - b.barI).filter(sp => {
    const prev = lastKept[sp.kind]
    if (prev != null && sp.barI - prev < MIN_GAP) return false
    lastKept[sp.kind] = sp.barI
    return true
  })
}

/**
 * Unfilled fair value gaps worth drawing: never filled, inside the visible price range,
 * newest first, at most `perSide` per direction.
 */
export function activeFvgs(fvgs = [], priceMin, priceMax, perSide = 3) {
  const open = fvgs.filter(g => g.endI == null && g.top > priceMin && g.bot < priceMax)
  const pick = kind => open.filter(g => g.kind === kind).slice(-perSide)
  return [...pick('bull'), ...pick('bear')]
}
