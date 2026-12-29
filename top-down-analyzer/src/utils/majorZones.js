// Major buy / sell zones (demand / supply), detected on real OHLC for each timeframe.
//
// A zone is the last "base" candle before a strong move away from it:
//   BUY zone  (demand) — base candle, then a bullish push that runs ≥ 1.5 × ATR past the base high.
//                        Zone = base low … top of the base body.
//   SELL zone (supply) — base candle, then a bearish push that runs ≥ 1.5 × ATR below the base low.
//                        Zone = bottom of the base body … base high.
// A zone is BROKEN (dropped) once a bar closes through its far edge.
// Every return into the zone is a "test"; a zone tested 3+ times is used up and dropped.
//
// The multi-timeframe map pools the W / D / 4H / 1H zones (weighted like the confluence score),
// merges overlapping ones, and picks the two nearest SELL zones above price (Zone 1, Zone 2) and
// the two nearest BUY zones below (Zone 1, Zone 2). The same map is drawn on every timeframe.

export const ZONE_TFS  = ['W', 'D', '4H', '1H', '15M', '5M']
export const MAJOR_TFS = ['W', 'D', '4H', '1H']
export const TF_WEIGHT = { W: 8, D: 6, '4H': 3, '1H': 2, '15M': 1, '5M': 1 }

export const ZONE_RULES = {
  atrPeriod:     14,
  minMoveAtr:    1.5,   // push must run this far past the base, in ATRs
  minFirstBody:  0.6,   // first push candle body, in ATRs
  maxBaseBody:   0.5,   // base candle body (in the push direction), in ATRs — a big push candle is not a base
  legBars:       3,     // push measured over up to this many candles after the base
  maxHeightAtr:  1.0,   // zones are capped to this thickness (proximal edge kept)
  minHeightAtr:  0.15,
  maxTests:      2,     // tested more often than this = used up
  perSide:       4,     // zones kept per side per timeframe
  minBars:       20,
}

const num = v => v != null && isFinite(v)

/** Simple-average true range; ATR[i] uses bars up to and including i. */
export function atrSeries(h, l, c, period = ZONE_RULES.atrPeriod) {
  const n = c.length, out = new Array(n).fill(null)
  const tr = new Array(n).fill(null)
  for (let i = 0; i < n; i++) {
    if (!num(h[i]) || !num(l[i])) continue
    const pc = i > 0 && num(c[i - 1]) ? c[i - 1] : null
    tr[i] = pc == null ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - pc), Math.abs(l[i] - pc))
  }
  for (let i = 0; i < n; i++) {
    let sum = 0, k = 0
    for (let j = Math.max(0, i - period + 1); j <= i; j++) if (tr[j] != null) { sum += tr[j]; k++ }
    out[i] = k ? sum / k : null
  }
  return out
}

/** Mean volume of the `period` bars BEFORE i (null when there is no volume). */
function priorVolAvg(v, i, period = 20) {
  let sum = 0, k = 0
  for (let j = Math.max(0, i - period); j < i; j++) if (num(v[j]) && v[j] > 0) { sum += v[j]; k++ }
  return k ? sum / k : null
}

const overlaps = (a, b) => a.bot < b.top && b.bot < a.top

/**
 * Detect live BUY / SELL zones on one timeframe.
 * @returns zones [{ id, tf, kind:'buy'|'sell', top, bot, i, t, endI, strength, tests, atr }]
 *          strongest first, at most `perSide` per kind.
 */
export function detectZones(bars, tf = 'D', rules = ZONE_RULES) {
  const o = bars?.opens, h = bars?.highs, l = bars?.lows, c = bars?.closes
  if (!o || !h || !l || !c) return []
  const n = c.length
  if (n < rules.minBars) return []
  const v = bars.volumes ?? [], ts = bars.timestamps ?? []
  const atr = atrSeries(h, l, c, rules.atrPeriod)
  const cand = []

  for (let j = 1; j < n - 1; j++) {
    const a = atr[j]
    if (!num(a) || a <= 0 || !num(o[j]) || !num(c[j]) || !num(h[j]) || !num(l[j])) continue
    const f = j + 1
    if (!num(o[f]) || !num(c[f])) continue
    const firstBody = c[f] - o[f]
    const baseBody  = c[j] - o[j]
    const last = Math.min(n - 1, j + rules.legBars)

    for (const kind of ['buy', 'sell']) {
      const up = kind === 'buy'
      if (up ? firstBody < rules.minFirstBody * a : -firstBody < rules.minFirstBody * a) continue
      if (up ? baseBody > rules.maxBaseBody * a : -baseBody > rules.maxBaseBody * a) continue
      // Run the push while candles keep closing in its direction
      let ext = up ? -Infinity : Infinity, endI = f
      for (let k = f; k <= last; k++) {
        if (!num(c[k]) || !num(o[k])) break
        if (k > f && (up ? c[k] < o[k] : c[k] > o[k])) break
        ext = up ? Math.max(ext, c[k]) : Math.min(ext, c[k])
        endI = k
      }
      const move = up ? ext - h[j] : l[j] - ext
      if (!(move >= rules.minMoveAtr * a)) continue

      let top, bot
      if (up) { top = Math.max(o[j], c[j]); bot = l[j]; bot = Math.max(bot, top - rules.maxHeightAtr * a); if (top - bot < rules.minHeightAtr * a) bot = top - rules.minHeightAtr * a }
      else    { bot = Math.min(o[j], c[j]); top = h[j]; top = Math.min(top, bot + rules.maxHeightAtr * a); if (top - bot < rules.minHeightAtr * a) top = bot + rules.minHeightAtr * a }

      const va = priorVolAvg(v, f)
      let pushVol = 0, pk = 0
      for (let k = f; k <= endI; k++) if (num(v[k]) && v[k] > 0) { pushVol += v[k]; pk++ }
      const volF = va && pk ? Math.min(3, Math.max(0.5, pushVol / pk / va)) : 1

      cand.push({ kind, top, bot, i: j, endI, t: ts[j] ?? null, atr: a, move: move / a, volF,
        strength: (move / a) * Math.sqrt(volF) })
    }
  }

  // Walk forward from the end of each push: broken on a close through the far edge,
  // a test each time price comes back into the zone after leaving it.
  const live = []
  for (const z of cand) {
    let tests = 0, out = true, broken = false
    for (let k = z.endI + 1; k < n; k++) {
      if (!num(c[k])) continue
      if (z.kind === 'buy' ? c[k] < z.bot : c[k] > z.top) { broken = true; break }
      const inside = z.kind === 'buy' ? l[k] <= z.top : h[k] >= z.bot
      if (inside && out) tests++
      out = !inside
    }
    if (broken || tests > rules.maxTests) continue
    live.push({ ...z, tests, strength: z.strength / (1 + 0.35 * tests) })
  }

  // One zone per price area: the stronger of two overlapping zones wins
  live.sort((a, b) => b.strength - a.strength)
  const kept = []
  for (const z of live) {
    if (kept.some(k => k.kind === z.kind && overlaps(k, z))) continue
    kept.push(z)
  }
  const pick = kind => kept.filter(z => z.kind === kind).slice(0, rules.perSide)
  return [...pick('buy'), ...pick('sell')].map(z => ({
    id: `${tf}-${z.kind}-${z.t ?? z.i}`, tf, kind: z.kind, top: z.top, bot: z.bot, i: z.i, t: z.t,
    endI: z.endI, strength: Math.round(z.strength * 100) / 100, tests: z.tests, atr: z.atr,
  }))
}

/**
 * Multi-timeframe zone map.
 * @param tfBars { W, D, '4H', '1H', ... } bar sets
 * @param price  live price
 * @returns { up:[zone1, zone2] (SELL zones above), down:[zone1, zone2] (BUY zones below),
 *            inside: zones price is in now, all } or null
 *   Each merged zone: { id, kind, top, bot, tfs:['D','4H'], tf (strongest), score, tests, t }
 */
export function buildZoneMap(tfBars, price, { tfs = MAJOR_TFS } = {}) {
  if (!tfBars || !num(price) || price <= 0) return null
  const pool = []
  for (const tf of tfs) {
    for (const z of detectZones(tfBars[tf], tf)) pool.push({ ...z, score: z.strength * (TF_WEIGHT[tf] ?? 1) })
  }
  if (!pool.length) return null
  pool.sort((a, b) => b.score - a.score)
  // Merge overlapping same-kind zones across timeframes; the strongest one keeps its bounds
  const merged = []
  for (const z of pool) {
    const m = merged.find(k => k.kind === z.kind && overlaps(k, z))
    if (m) {
      if (!m.tfs.includes(z.tf)) m.tfs.push(z.tf)
      m.score += z.score * 0.5
      continue
    }
    merged.push({ id: z.id, kind: z.kind, top: z.top, bot: z.bot, tf: z.tf, tfs: [z.tf], score: z.score, tests: z.tests, t: z.t })
  }
  const order = tf => ZONE_TFS.indexOf(tf)
  merged.forEach(m => { m.tfs.sort((a, b) => order(a) - order(b)); m.score = Math.round(m.score * 10) / 10 })

  merged.forEach(m => { m.inside = price >= m.bot && price <= m.top })
  // A zone price is inside stays a target (it keeps its number) until price clears it
  const up   = merged.filter(z => z.kind === 'sell' && z.top > price).sort((a, b) => a.bot - b.bot).slice(0, 2)
  const down = merged.filter(z => z.kind === 'buy'  && z.bot < price).sort((a, b) => b.top - a.top).slice(0, 2)
  up.forEach((z, k) => { z.rank = k + 1; z.side = 'up' })
  down.forEach((z, k) => { z.rank = k + 1; z.side = 'down' })
  return { price, up, down, inside: merged.filter(z => z.inside), all: merged }
}

/** Label used on the chart and in alerts: "SELL ZONE 1" / "BUY ZONE 2". */
export const zoneLabel = z => `${z.kind === 'sell' ? 'SELL' : 'BUY'} ZONE ${z.rank ?? ''}`.trim()

/**
 * Which watched target zones has price reached? A SELL zone above is reached once price is at or
 * above its bottom edge, a BUY zone below once price is at or below its top edge — so a gap
 * straight through a zone still counts.
 */
export function zonesHit(zones, price) {
  if (!zones?.length || !num(price)) return []
  return zones.filter(z => (z.kind === 'sell' ? price >= z.bot : price <= z.top))
}

/** "D+4H" style timeframe tag. */
export const tfTag = z => (z?.tfs?.length ? z.tfs.join('+') : z?.tf ?? '')

/**
 * Power candles — the big pushes: body ≥ 1.2 × ATR, or body ≥ 0.7 × ATR on ≥ 1.8 × average volume.
 * @returns Map(index → 'bull'|'bear') over the full bar arrays
 */
export function powerCandles(bars) {
  const o = bars?.opens, h = bars?.highs, l = bars?.lows, c = bars?.closes
  const out = new Map()
  if (!o || !h || !l || !c || c.length < 15) return out
  const v = bars.volumes ?? []
  const atr = atrSeries(h, l, c)
  for (let i = 14; i < c.length; i++) {
    const a = atr[i - 1]
    if (!num(a) || a <= 0 || !num(o[i]) || !num(c[i])) continue
    const body = Math.abs(c[i] - o[i])
    const va = priorVolAvg(v, i)
    const loud = va && num(v[i]) && v[i] >= 1.8 * va
    if (body >= 1.2 * a || (loud && body >= 0.7 * a)) out.set(i, c[i] > o[i] ? 'bull' : 'bear')
  }
  return out
}
