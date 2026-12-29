import { useMemo, useState, useRef, useEffect, useId } from 'react'
import { calcSMC, fibKeyLevels, calcMACDSeries } from '../utils/indicators'
import { chartPullback, findConfluenceSpots, pressureHeat, heatHighlights } from '../utils/chartSetups'
import { detectZones, powerCandles, zoneLabel, tfTag } from '../utils/majorZones'
import { entryBias, entryBiasText } from '../utils/entryBias'
import { useEmaNames } from '../utils/emaNames'
import { FAST_EMA } from '../utils/fastEma'
import { withEmaWarmup } from '../utils/emaWarmup'
import { getMarketSession, barSession } from '../utils/marketHours'
import './PriceChart.css'

// SVG layout constants
const VW    = 900
const PH    = 290   // price area height
const VH    = 55    // volume area height
const GAP   = 10    // gap between price and volume
const RSI_H   = 50
const RSI_GAP = 6
const RSI_Y   = PH + GAP + VH + RSI_GAP
const MACD_GAP = 6
const MACD_H   = 58
const MACD_Y   = RSI_Y + RSI_H + MACD_GAP
// SVG height depends on whether the MACD panel is shown (see panelBottom in the component)
// Right side, left → right: price axis column (AXW), buy/sell heat strip (HEAT_COL), volume profile (PROF_COL)
const AXW      = 82            // right price-axis column width (price, EMA and level tags)
const HEAT_COL = 20            // buy/sell pressure heat strip, right next to the volume profile
const PROF_COL = 78            // volume-profile column width
const PL = 44, PR = AXW + HEAT_COL + PROF_COL, PT = 8
const AX_X = VW - PR           // left edge of the price axis = right edge of the plot

// Static starfield for the price-area background. Seeded PRNG so stars never move between
// renders or reloads. Kept dim and tiny on purpose — atmosphere only, never competes with candles.
const STARFIELD = (() => {
  let seed = 20261226
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const tints = ['#ffffff', '#cbd5ff', '#a5b4fc', '#e0e7ff']
  return Array.from({ length: 70 }, () => {
    const bright = rnd() < 0.12
    return {
      x: +(PL + 2 + rnd() * (AX_X - PL - 4)).toFixed(1),
      y: +(PT + 2 + rnd() * (PH - PT - 4)).toFixed(1),
      r: bright ? 0.75 : 0.35 + rnd() * 0.3,
      o: bright ? 0.32 : 0.1 + rnd() * 0.14,
      c: tints[Math.floor(rnd() * tints.length)],
    }
  })
})()

// Right-side volume profile geometry
const PROF_X = VW - PROF_COL + 2   // left edge of profile column
const PROF_W = 70                  // profile bar width
const HEAT_X = VW - PROF_COL - HEAT_COL + 1   // left edge of the heat strip
const HEAT_W = HEAT_COL - 3

// Thermal heat palette — buying runs ember → red → orange → yellow → white-hot,
// selling runs deep indigo → blue → cyan → icy white. ±60% net pressure = the brightest end.
const HOT_STOPS  = [[0, [88, 18, 18]], [0.35, [190, 30, 30]], [0.65, [249, 115, 22]], [0.85, [250, 204, 21]], [1, [255, 245, 200]]]
const COLD_STOPS = [[0, [20, 20, 70]], [0.35, [55, 48, 163]], [0.65, [37, 99, 235]], [0.85, [34, 211, 238]], [1, [215, 250, 255]]]
// Temperature = imbalance strength × volume weight, so white-hot / icy-white only appears where a
// strong imbalance happened on heavy volume (a lopsided but thin row stays a darker red/blue).
const heatT = (delta, share = 1) => Math.min(1, Math.abs(delta) / 0.6) * (0.45 + 0.55 * Math.sqrt(Math.max(0, share)))
function heatColor(delta, share = 1) {
  const t = heatT(delta, share)
  if (t < 0.08) return 'rgb(71,85,105)'                    // balanced row — neutral slate
  const stops = delta > 0 ? HOT_STOPS : COLD_STOPS
  let k = 1; while (k < stops.length - 1 && t > stops[k][0]) k++
  const [t0, c0] = stops[k - 1], [t1, c1] = stops[k]
  const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)))
  return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`
}

// Empty bar slots on the right so the last candle never looks "cut off"
const FUTURE_BARS  = 6

function calcEMA(prices, period) {
  const warmed = withEmaWarmup(prices, period, calcEMA)   // full-history accuracy
  if (warmed) return warmed
  if (prices.length < period) return prices.map(() => null)
  const k = 2 / (period + 1)
  const result = new Array(period - 1).fill(null)
  let e = prices.slice(0, period).reduce((a, b) => a + b, 0) / period
  result.push(e)
  for (let i = period; i < prices.length; i++) {
    e = prices[i] * k + e * (1 - k)
    result.push(e)
  }
  return result
}

function calcHeikinAshi(opens, highs, lows, closes) {
  const n   = closes.length
  const haO = new Float64Array(n)
  const haH = new Float64Array(n)
  const haL = new Float64Array(n)
  const haC = new Float64Array(n)
  haC[0] = (opens[0] + highs[0] + lows[0] + closes[0]) / 4
  haO[0] = (opens[0] + closes[0]) / 2
  haH[0] = highs[0]
  haL[0] = lows[0]
  for (let i = 1; i < n; i++) {
    haC[i] = (opens[i] + highs[i] + lows[i] + closes[i]) / 4
    haO[i] = (haO[i - 1] + haC[i - 1]) / 2
    haH[i] = Math.max(highs[i], haO[i], haC[i])
    haL[i] = Math.min(lows[i], haO[i], haC[i])
  }
  return { haO, haH, haL, haC }
}

// Detect pullbacks vs retracements within a trend (price relative to EMA 65).
//   PULLBACK   — shallow counter-trend move that stays above EMA 15 (23–38% depth).
//                Brief pause. Low-risk add-to-position opportunity in the trend direction.
//   RETRACE    — deeper counter-trend move that reaches/crosses EMA 15 (38–62% depth).
//                More significant pause. Still within the trend but requires patience.
//   REVERSAL   — NOT detected here. Would be price breaking EMA 65 and staying there.
// Requires 2+ consecutive counter-trend bars to filter single-bar noise.
function detectPullbacksRetracements(c, h, l, e5, e15, e65) {
  const results = []
  const n = c.length
  let inCounter = false
  let counterBars = 0
  let counterExtreme = null
  let counterExtremeIdx = -1
  let trendKind = null

  for (let i = 1; i < n; i++) {
    if (e5[i] == null || e15[i] == null || e65[i] == null) { inCounter = false; counterBars = 0; continue }
    const isBull = c[i] > e65[i]
    const isBear = c[i] < e65[i]

    if (isBull) {
      const isCounter = c[i] < e5[i]
      if (isCounter) {
        if (!inCounter || trendKind !== 'bull') {
          inCounter = true; trendKind = 'bull'; counterBars = 1
          counterExtreme = l[i]; counterExtremeIdx = i
        } else {
          counterBars++
          if (l[i] < counterExtreme) { counterExtreme = l[i]; counterExtremeIdx = i }
        }
      } else if (inCounter && trendKind === 'bull') {
        if (counterBars >= 2) {
          const kind = counterExtreme <= e15[counterExtremeIdx] ? 'retrace' : 'pullback'
          results.push({ kind, trend: 'bull', idx: counterExtremeIdx })
        }
        inCounter = false; counterBars = 0
      } else { inCounter = false; counterBars = 0 }
    } else if (isBear) {
      const isCounter = c[i] > e5[i]
      if (isCounter) {
        if (!inCounter || trendKind !== 'bear') {
          inCounter = true; trendKind = 'bear'; counterBars = 1
          counterExtreme = h[i]; counterExtremeIdx = i
        } else {
          counterBars++
          if (h[i] > counterExtreme) { counterExtreme = h[i]; counterExtremeIdx = i }
        }
      } else if (inCounter && trendKind === 'bear') {
        if (counterBars >= 2) {
          const kind = counterExtreme >= e15[counterExtremeIdx] ? 'retrace' : 'pullback'
          results.push({ kind, trend: 'bear', idx: counterExtremeIdx })
        }
        inCounter = false; counterBars = 0
      } else { inCounter = false; counterBars = 0 }
    } else { inCounter = false; counterBars = 0 }
  }
  return results
}

function calcRSI(prices, period = 14) {
  const result = new Array(prices.length).fill(null)
  if (prices.length < period + 1) return result
  let gainSum = 0, lossSum = 0
  for (let i = 1; i <= period; i++) {
    const d = prices[i] - prices[i - 1]
    if (d > 0) gainSum += d; else lossSum -= d
  }
  let avgGain = gainSum / period
  let avgLoss = lossSum / period
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  for (let i = period + 1; i < prices.length; i++) {
    const d = prices[i] - prices[i - 1]
    const g = d > 0 ? d : 0
    const l = d < 0 ? -d : 0
    avgGain = (avgGain * (period - 1) + g) / period
    avgLoss = (avgLoss * (period - 1) + l) / period
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  }
  return result
}

function fmtVol(v) {
  if (!v) return '—'
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`
  return v.toString()
}

// ── Price-axis helpers ──────────────────────────────────────────────────────
// Round "nice" tick step (1 / 2 / 2.5 / 5 × 10^k) giving ~targetTicks labels
function niceStep(range, targetTicks = 7) {
  if (!(range > 0)) return 1
  const rough = range / targetTicks
  const mag   = Math.pow(10, Math.floor(Math.log10(rough)))
  const n     = rough / mag
  return (n < 1.5 ? 1 : n < 2.25 ? 2 : n < 3.5 ? 2.5 : n < 7.5 ? 5 : 10) * mag
}
function stepDecimals(step) {
  for (let d = 0; d <= 6; d++) { const x = step * Math.pow(10, d); if (Math.abs(x - Math.round(x)) < 1e-7) return d }
  return 6
}
// Full-precision price for axis tags: 1,234.56 · 714.44 · 0.4321
function fmtTag(p) {
  if (p == null || !isFinite(p)) return '—'
  const dec = Math.abs(p) < 1 ? 4 : 2
  return p.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}
const TF_SEC = { '4H': 14400, '1H': 3600, '15M': 900, '5M': 300 }

// Live countdown to the current bar's close — its own 1s timer so the chart doesn't re-render
function BarCountdown({ closeMs, x, y, fill }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const left = Math.floor((closeMs - now) / 1000)
  if (!(left > 0)) return null
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), sec = left % 60
  const txt = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
  return (
    <text x={x} y={y} textAnchor="middle" fontSize="8.5" fill={fill} fontWeight="700"
      fontFamily="monospace" pointerEvents="none">
      <title>Time until this bar closes</title>
      {txt}
    </text>
  )
}

const EMA_STYLE = {          // line weight: 8 boldest (trigger), 65/200 heavy (trend), 15/30 lighter
  8:   { col: '#f472b6', w: 1.8 },
  15:  { col: '#84cc16', w: 1.0 },
  30:  { col: '#06b6d4', w: 1.15 },
  65:  { col: '#a855f7', w: 1.55 },
  200: { col: '#eab308', w: 1.7 },
}
const HIDDEN_EMA_KEY = 'tdsa-chart-hidden-emas'

function fmtPx(p) {
  if (!p && p !== 0) return '—'
  if (p >= 1000) return `${(p / 1000).toFixed(2)}K`
  if (p < 1)     return p.toFixed(3)
  return p.toFixed(2)
}

const PAT_DESC = {
  // Adam & Eve Double Tops
  'Adam & Adam Top':       'Two sharp-spike peaks at the same resistance — both breakout attempts were instantly rejected. Powerful bearish reversal; the sharpness of both peaks signals decisive seller control.',
  'Adam & Eve Top':        'Sharp spike first peak, then a rounded broad distribution top — the classic double top. Institutional selling detected on the second, wider top. High-conviction bearish reversal on neckline break.',
  'Eve & Adam Top':        'Rounded first peak followed by a sharp rejection spike — sellers aggressively defended resistance on the second test. Bearish reversal; the spike confirms the level is defended.',
  'Eve & Eve Top':         'Both peaks are broad and rounded — a prolonged distribution zone. Slower to resolve but confirms a ceiling. Bearish on neckline break with volume.',
  // Adam & Eve Double Bottoms
  'Adam & Adam Bottom':    'Two sharp V-shaped spike lows at the same support — sellers tried twice and buyers crushed them both times. Explosive bullish reversal potential, especially on capitulation volume.',
  'Adam & Eve Bottom':     'Sharp spike first low, then a broad rounded accumulation base — the textbook double bottom. Buyers absorbed all supply on the second, wider bottom. High-conviction bullish reversal on neckline break.',
  'Eve & Adam Bottom':     'Rounded first trough, then a sharp downward rejection — buyers aggressively defended support on the second test. Bullish reversal; the spike signals institutional buying at the level.',
  'Eve & Eve Bottom':      'Both troughs are broad and rounded — a long accumulation base. The longer the base, the stronger the eventual breakout. Bullish on neckline break; patience rewarded.',
  'Head & Shoulders':      'Three peaks: left shoulder, higher head, lower right shoulder. Classic bearish top — bearish if neckline breaks.',
  'Inv. Head & Shoulders': 'Three troughs: left shoulder, lower head, higher right shoulder. Classic bullish bottom — bullish on neckline break.',
  'Ascending Triangle':    'Flat resistance with rising support — buyers pressing up into a decision point. Bullish breakout expected.',
  'Descending Triangle':   'Flat support with falling resistance — sellers pressing down into a decision point. Bearish breakdown expected.',
  'Symmetrical Triangle':  'Converging trendlines with no directional bias — expect a breakout in the direction of the prior trend.',
  'Rising Wedge':          'Both highs and lows rising but converging — buyers weakening. Typically resolves with a sharp bearish breakdown.',
  'Falling Wedge':         'Both highs and lows falling but converging — sellers weakening. Typically resolves with a bullish breakout.',
  'Rectangle':             'Price consolidating in a horizontal band — neither side in control. Breakout direction usually continues prior trend.',
  'Bull Pennant':          'Sharp pole up then tight triangular consolidation — momentum pause before continuation. Expect breakout higher.',
  'Bear Pennant':          'Sharp pole down then tight triangular consolidation — momentum pause before continuation. Expect breakdown lower.',
}

const TF_DEFAULT_BARS = { W: 52, D: 80, '4H': 60, '1H': 30, '15M': 40, '5M': 48 }

// ── Chart Playbook — your top-down routine, per timeframe, auto-filled ────────
// Weekly: reversal levels + HTF trend · Daily: price vs 200/65 MA ·
// 4H: trend + structure (BOS/CHoCH tops & bottoms) · 15M: momentum + rejection
// candles · 5M: entry. Reads only data the chart already computes.
function PBStat({ label, value, color }) {
  return (
    <span className="pc-pb-stat">
      <span className="pc-pb-stat-lbl">{label}</span>
      <span className="pc-pb-stat-val" style={color ? { color } : undefined}>{value}</span>
    </span>
  )
}

function ChartPlaybook({ timeframe, closes, highs, lows, opens, volumes, bos, choch, reversals, zoneMap }) {
  if (!closes || closes.length < 30) return null
  const n   = closes.length
  const px  = closes[n - 1]
  const pf  = v => v != null && isFinite(v) ? (+v).toFixed(2) : '—'
  const e5  = calcEMA(closes, FAST_EMA)[n - 1]
  const e15 = calcEMA(closes, 15)[n - 1]
  const e30 = calcEMA(closes, 30)[n - 1]
  const e65 = calcEMA(closes, 65)[n - 1]
  const e200 = calcEMA(closes, 200)[n - 1]
  const rsiArr = calcRSI(closes)
  const rsi     = rsiArr[rsiArr.length - 1]
  const rsiPrev = rsiArr[rsiArr.length - 4]

  const stackBull = e5 > e15 && e15 > e30 && px > e30
  const stackBear = e5 < e15 && e15 < e30 && px < e30
  const trend = stackBull ? { t: 'UPTREND', c: 'var(--clr-bull)' }
    : stackBear ? { t: 'DOWNTREND', c: 'var(--clr-bear)' }
    : { t: 'RANGE / MIXED', c: 'var(--clr-warn)' }

  const evts = [
    ...(bos ?? []).map(b => ({ ...b, type: 'BOS' })),
    ...(choch ?? []).map(c => ({ ...c, type: 'CHoCH' })),
  ].sort((a, b) => b.i - a.i)
  const lastEvt = evts[0] ?? null
  const evtArrow = e => e.kind === 'bull' ? '↑' : '↓'

  // ── Entry bias — EMA 8 side + MACD + room between the buy / sell zones + power candles ──
  // 4H follows the 4H EMA 8 rule: 2 CLOSED bars (the forming bar is left out while the market is open)
  const bias = (() => {
    const closedOnly = timeframe === '4H' && getMarketSession().session === 'open'
    const end = closedOnly ? n - 1 : n
    const e8s  = calcEMA(closes, FAST_EMA).slice(0, end)
    const md   = calcMACDSeries(closes)
    const pw   = powerCandles({ opens, highs, lows, closes, volumes })
    let powerDir = null
    for (let i = end - 1; i >= Math.max(0, end - 3); i--) if (pw.has(i)) { powerDir = pw.get(i); break }
    return entryBias({
      closes: closes.slice(0, end), ema8: e8s, hist: md.hist[end - 1], prevHist: md.hist[end - 2],
      zoneMap, powerDir, needCloses: timeframe === '4H' ? 2 : 1,
    })
  })()
  const biasCol = !bias ? 'var(--text-muted)' : bias.side === 'LONG' ? 'var(--clr-bull)' : bias.side === 'SHORT' ? 'var(--clr-bear)' : 'var(--clr-warn)'
  const biasStat = <PBStat label="ENTRY BIAS" value={entryBiasText(bias)} color={biasCol} />

  const title = { W: 'WEEKLY', D: 'DAILY', '4H': '4-HOUR', '1H': '1-HOUR', '15M': '15-MIN', '5M': '5-MIN' }[timeframe] ?? timeframe

  let look, body
  if (timeframe === 'W') {
    look = 'reversal levels + the high-timeframe trend'
    const hi = Math.max(...highs.slice(-30))
    const lo = Math.min(...lows.slice(-30))
    body = <>
      {biasStat}
      <PBStat label="HTF TREND" value={trend.t} color={trend.c} />
      {lastEvt && <PBStat label="LAST STRUCTURE" value={`${lastEvt.type} ${evtArrow(lastEvt)} $${pf(lastEvt.level)}`} color={lastEvt.type === 'CHoCH' ? 'var(--clr-warn)' : trend.c} />}
      <PBStat label="REVERSAL ZONE" value={`$${pf(lo)} – $${pf(hi)}`} />
    </>
  } else if (timeframe === 'D') {
    look = 'price above or below the 200-day & 65-day MAs'
    const a200 = px > e200, a65 = px > e65
    body = <>
      {biasStat}
      <PBStat label="200 MA" value={`$${pf(e200)} · ${a200 ? 'ABOVE ✓' : 'BELOW ✗'}`} color={a200 ? 'var(--clr-bull)' : 'var(--clr-bear)'} />
      <PBStat label="65 MA" value={`$${pf(e65)} · ${a65 ? 'ABOVE ✓' : 'BELOW ✗'}`} color={a65 ? 'var(--clr-bull)' : 'var(--clr-bear)'} />
    </>
  } else if (timeframe === '4H') {
    look = 'current trend + market structure (tops & bottoms)'
    const intact = lastEvt ? lastEvt.type === 'BOS' : null
    body = <>
      {biasStat}
      <PBStat label="TREND" value={trend.t} color={trend.c} />
      {lastEvt
        ? <PBStat label="STRUCTURE" value={`last break ${lastEvt.type} ${evtArrow(lastEvt)} $${pf(lastEvt.level)} — ${intact ? 'trend intact ✓' : 'trend flipped ⚠'}`} color={intact ? 'var(--clr-bull)' : 'var(--clr-warn)'} />
        : <PBStat label="STRUCTURE" value="no break yet — ranging" color="var(--clr-warn)" />}
      <span className="pc-pb-hint">tops &amp; bottoms marked on the chart below</span>
    </>
  } else if (timeframe === '15M') {
    look = 'momentum + rejection candles'
    const mo = rsi != null && rsiPrev != null ? (rsi > rsiPrev ? 'RISING' : rsi < rsiPrev ? 'FALLING' : 'FLAT') : '—'
    const rej = (reversals ?? []).filter(r => r.candles === 1).slice(-3)
    body = <>
      {biasStat}
      <PBStat label="MOMENTUM" value={`RSI ${rsi != null ? Math.round(rsi) : '—'} · ${mo}`} color={mo === 'RISING' ? 'var(--clr-bull)' : mo === 'FALLING' ? 'var(--clr-bear)' : 'var(--clr-warn)'} />
      <PBStat label="REJECTIONS" value={rej.length ? rej.map(r => r.label).join('  ') : 'none in view'} color={rej.length ? 'var(--accent)' : 'var(--text-muted)'} />
    </>
  } else if (timeframe === '5M') {
    look = 'your entry trigger'
    const aboveE5 = px > e5
    // Trigger level: EMA 8, or the Zone 1 on the side you'd buy / sell from
    const z = aboveE5 ? zoneMap?.down?.[0] : zoneMap?.up?.[0]
    const zTxt = z ? ` or ${aboveE5 ? 'BUY' : 'SELL'} Z1 $${pf(aboveE5 ? z.top : z.bot)}` : ''
    body = <>
      {biasStat}
      <PBStat label="TRIGGER" value={`5M rejection ${aboveE5 ? 'off' : 'under'} EMA 8 $${pf(e5)}${zTxt}`} />
    </>
  } else {
    look = 'trend + structure'
    body = <>
      {biasStat}
      <PBStat label="TREND" value={trend.t} color={trend.c} />
      {lastEvt && <PBStat label="STRUCTURE" value={`${lastEvt.type} ${evtArrow(lastEvt)} $${pf(lastEvt.level)}`} color={lastEvt.type === 'CHoCH' ? 'var(--clr-warn)' : trend.c} />}
    </>
  }

  return (
    <div className="pc-playbook">
      <div className="pc-pb-head">
        <span className="pc-pb-tf">{title}</span>
        <span className="pc-pb-look">you look for: {look}</span>
      </div>
      <div className="pc-pb-body">{body}</div>
    </div>
  )
}

export default function PriceChart({
  closes, highs, lows, opens, volumes, timestamps,
  orbHigh, orbLow, fibLevels, title, timeframe = 'D',
  showPreMarket = false,
  showAfterHours = false,  // after-hours bars (close → close+4h) are in the data and should be marked
  sessionClose = null,     // { day, close } — official regular-session close from the daily bar
  volumeProfile = null,   // shared profile (same as Volume Profile card / Brief / Exit Plan)
  prevDayClose = null,
  swingTargets = [],
  gammaFlip = null,
  callWall = null,
  putWall = null,
  maxPain = null,
  spyCloses = null,
  compareCloses = null,
  compareLabel = null,
  tfAlignment = null,
  vixData = null,
  verdict = null,
  flowSentiment = null,
  gapClass = null,
  zoneMap = null,          // multi-timeframe buy / sell zones (Zone 1 / Zone 2 each side), same on every TF
}) {
  const emaNames = useEmaNames()
  const priceClipId = `pc-clip-${useId().replace(/:/g, '')}`   // keeps EMA lines inside the price area

  const [barCount,   setBarCount]   = useState(() => TF_DEFAULT_BARS[timeframe] ?? 80)
  const [panOffset,  setPanOffset]  = useState(0)
  const [crosshair,  setCrosshair]  = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [tooltip,    setTooltip]    = useState(null)
  const [drawTool,      setDrawTool]      = useState('none')  // 'none'|'hline'|'trend'|'erase'
  const [drawings,      setDrawings]      = useState({})       // keyed by `${title}-${timeframe}`
  const [draftLine,     setDraftLine]     = useState(null)     // in-progress trendline {x1,y1,x2,y2}
  const [showEntryEmas, setShowEntryEmas] = useState(true)     // EMA 8, 15, 30
  const [showTrendEmas, setShowTrendEmas] = useState(true)     // EMA 65, 200
  // Per-line show/hide from the legend (click an EMA name) — remembered across sessions
  const [hiddenEmas, setHiddenEmas] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_EMA_KEY) ?? '[]')) } catch { return new Set() }
  })
  const toggleEma = p => setHiddenEmas(prev => {
    const next = new Set(prev)
    if (next.has(p)) next.delete(p); else next.add(p)
    try { localStorage.setItem(HIDDEN_EMA_KEY, JSON.stringify([...next])) } catch { /* ignore */ }
    return next
  })
  const [showFib,       setShowFib]       = useState(true)     // Fibonacci levels
  const [showRSI,         setShowRSI]         = useState(true)     // RSI sub-panel
  const [showMACD,        setShowMACD]        = useState(true)     // MACD sub-panel (under the RSI)
  const [showAllPatterns, setShowAllPatterns] = useState(true)     // all patterns vs. ≥75% win-rate only
  const [useHA,         setUseHA]         = useState(true)   // Heikin-Ashi candles by default (display only)
  const [anchoredVwaps, setAnchoredVwaps] = useState([])  // [{anchorIdx, color, label}]
  const [showRS,        setShowRS]        = useState(false)
  const [showSweeps,    setShowSweeps]    = useState(false)
  const [showOBs,       setShowOBs]       = useState(false)
  const [showDepth,     setShowDepth]     = useState(true)    // pullback-depth strip + entry-zone band
  const [showSpots,     setShowSpots]     = useState(true)    // A+ confluence markers
  const [showZones,     setShowZones]     = useState(true)    // major buy / sell zones (replaces fair value gaps)
  const [showPower,     setShowPower]     = useState(true)    // power candles — the big pushes, filled + glow
  const [showTools,     setShowTools]     = useState(false)
  const toolsRef = useRef(null)
  // Chart tools panel: Escape or a click anywhere outside it closes the panel
  useEffect(() => {
    if (!showTools) return
    const onKey  = e => { if (e.key === 'Escape') setShowTools(false) }
    const onDown = e => { if (toolsRef.current && !toolsRef.current.contains(e.target)) setShowTools(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [showTools])

  // Bottom of the lowest sub-panel; the date axis sits under it
  const panelBottom = showMACD ? MACD_Y + MACD_H : RSI_Y + RSI_H
  const TOTAL_H     = panelBottom + 24
  // MACD 12·26·9 on real closes over the full history (sliced to the view when drawn)
  const macdAll = useMemo(() => calcMACDSeries(closes ?? []), [closes])

  // This timeframe's own buy / sell zones + power candles — real OHLC over the full history
  const ownZones = useMemo(() => detectZones({ opens, highs, lows, closes, volumes, timestamps }, timeframe),
    [opens, highs, lows, closes, volumes, timestamps, timeframe])
  const powerMap = useMemo(() => powerCandles({ opens, highs, lows, closes, volumes }),
    [opens, highs, lows, closes, volumes])

  const svgRef         = useRef(null)
  const userClosedRSI  = useRef(false)
  const barCountRef    = useRef(TF_DEFAULT_BARS[timeframe] ?? 80)
  const totalBarsRef   = useRef(0)
  const dragFracRef    = useRef(0)
  const wheelAccRef    = useRef(0)
  const wheelRafRef    = useRef(null)
  const panAccRef      = useRef(0)
  const panRafRef      = useRef(null)

  // Design system — 3 font sizes, 2 stroke weights, semantic color palette
  const DS = {
    fs:  { sm: 7, md: 8.5, lg: 10.5 },
    sw:  { thin: 0.8, thick: 1.8 },
    col: {
      bull:    '#10b981',   // green — bullish signals ONLY
      bear:    '#ef4444',   // red — bearish signals ONLY
      caution: '#f59e0b',   // amber — caution/confluence/neutral ONLY
      info:    '#60a5fa',   // blue — informational/price labels
      dim:     '#2a4060',   // muted — watermarks, secondary labels
      grid:    '#0b1c2e',
      bg:      '#040b16',
    },
  }

  useEffect(() => { barCountRef.current = barCount }, [barCount])

  const totalBars = closes?.length ?? 0
  useEffect(() => { totalBarsRef.current = totalBars }, [totalBars])

  // When pre-market is enabled, widen the bar window so today's early bars are visible.
  // Only expands — never shrinks — so a user who already zoomed out keeps their view.
  const PM_BAR_COUNTS = { '5M': 150, '15M': 55, '1H': 30 }
  useEffect(() => {
    if (!showPreMarket) return
    const target = PM_BAR_COUNTS[timeframe]
    if (!target) return
    setBarCount(prev => Math.max(prev, target))
    setPanOffset(0)
  }, [showPreMarket, timeframe])

  // Non-passive wheel — rAF-throttled so trackpad fires one setState per frame
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      wheelAccRef.current += e.deltaY
      if (wheelRafRef.current) return
      wheelRafRef.current = requestAnimationFrame(() => {
        wheelRafRef.current = null
        const acc   = wheelAccRef.current
        wheelAccRef.current = 0
        const curr  = barCountRef.current
        const total = totalBarsRef.current
        // 5% per 100 deltaY, capped at 12% per frame so fast scrolls stay controlled
        const gestureUnits = Math.abs(acc) / 100
        const step = Math.max(1, Math.min(
          Math.ceil(curr * 0.12),
          Math.ceil(gestureUnits * curr * 0.05)
        ))
        setBarCount(acc < 0
          ? Math.max(15, curr - step)
          : Math.min(total, curr + step)
        )
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (wheelRafRef.current) cancelAnimationFrame(wheelRafRef.current)
    }
  }, [])

  const curKey   = `${title}-${timeframe}`
  const curLines = drawings[curKey] ?? []

  const d = useMemo(() => {
    if (!closes?.length || !highs?.length || !lows?.length || !opens?.length) return null
    const n      = closes.length
    const clamp  = Math.max(0, Math.min(panOffset, Math.max(0, n - barCount)))
    const endIdx = n - clamp
    const s      = Math.max(0, endIdx - barCount)
    const nb     = endIdx - s
    if (nb < 2) return null

    // Heikin-Ashi — computed from full history so HA open is properly seeded
    const ha = calcHeikinAshi(opens, highs, lows, closes)
    // Real OHLCV — used for EVERY signal, level and marker regardless of display mode
    // (EMA 2-bar crosses, 5M sniper, VWAP crosses, pullbacks, order blocks, divergences,
    // pre-market H/L, volume profile, patterns). HA smoothing would shift all of them.
    const rc = Array.from(closes.slice(s, endIdx))
    const rh = Array.from(highs.slice(s, endIdx))
    const rl = Array.from(lows.slice(s, endIdx))
    const ro = Array.from(opens.slice(s, endIdx))
    const c = rc, h = rh, l = rl, o = ro
    // Display candles — Heikin-Ashi when enabled. DRAWING ONLY (candle bodies, wicks, volume colour).
    const candleC = useHA ? Array.from(ha.haC.slice(s, endIdx)) : rc
    const candleH = useHA ? Array.from(ha.haH.slice(s, endIdx)) : rh
    const candleL = useHA ? Array.from(ha.haL.slice(s, endIdx)) : rl
    const candleO = useHA ? Array.from(ha.haO.slice(s, endIdx)) : ro
    const v  = (volumes    ?? []).slice(s, endIdx)
    const ts = (timestamps ?? []).slice(s, endIdx)

    // EMAs seeded from full history so values are stable regardless of zoom window
    const e5   = calcEMA(closes, FAST_EMA).slice(s, endIdx)
    const e15  = calcEMA(closes, 15).slice(s, endIdx)
    const e30  = calcEMA(closes, 30).slice(s, endIdx)
    const e65  = calcEMA(closes, 65).slice(s, endIdx)
    const e200 = calcEMA(closes, 200).slice(s, endIdx)

    // Range with ATR-based padding so candles never crowd the top/bottom edges
    const rawMin = Math.min(...candleL)
    const rawMax = Math.max(...candleH)
    const atrPad = (rawMax - rawMin) * 0.07
    const priceMin = rawMin - atrPad
    const priceMax = rawMax + atrPad
    const volMax   = Math.max(...v, 1)

    const pw = VW - PL - PR
    const ph = PH - PT

    // totalSlots includes FUTURE_BARS so the last candle has breathing room on the right
    const totalSlots = nb + FUTURE_BARS
    const xOf = i => PL + (i + 0.5) / totalSlots * pw
    const yOf = p => PT + (1 - (p - priceMin) / (priceMax - priceMin)) * ph
    const cyOf = y => Math.max(PT, Math.min(PH, y))
    const bw   = Math.max(1.5, pw / totalSlots * 0.60)

    // Null-safe: breaks the array into continuous segments, skipping any null/NaN values.
    // A single polyline that includes NaN coords renders them as y=0, creating spurious
    // "shoots to bottom/top then levels out" artifacts on EMA warm-up bars.
    const toSegments = arr => {
      const segs = [], cur = []
      for (let i = 0; i < arr.length; i++) {
        const v = arr[i]
        if (v == null || !isFinite(v)) {
          if (cur.length > 1) segs.push(cur.join(' '))
          cur.length = 0
        } else {
          cur.push(`${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
        }
      }
      if (cur.length > 1) segs.push(cur.join(' '))
      return segs
    }
    // Legacy alias — kept for any callers; same null-safe logic, returns flat string of first segment only
    const toPoints = arr => toSegments(arr)[0] ?? ''

    // Y-axis ticks — round "nice" prices (e.g. 712.50, 715.00) instead of arbitrary fractions
    const tickStep = niceStep(priceMax - priceMin, 7)
    const tickDec  = Math.max(stepDecimals(tickStep), priceMax < 1000 ? 2 : 0)
    const yTicks = []
    for (let p = Math.ceil(priceMin / tickStep) * tickStep; p <= priceMax + 1e-9 && yTicks.length < 20; p += tickStep) {
      const pr = +p.toFixed(tickDec + 2)
      yTicks.push({ p: pr, y: yOf(pr), label: pr.toLocaleString('en-US', { minimumFractionDigits: tickDec, maximumFractionDigits: tickDec }) })
    }

    // X-axis labels — strategy varies by timeframe
    const isIntraday = timeframe === '4H' || timeframe === '1H' || timeframe === '15M' || timeframe === '5M'
    const isHighFreq = timeframe === '15M' || timeframe === '5M'

    // Minimum pixel gap between label centers (prevents stacking at any zoom level)
    const MIN_LABEL_PX = 54

    // Extended-hours bar detection — used for overlays, dimming and session-correct levels.
    // Session per bar from marketHours.barSession (DST + early-close aware).
    const preMarketSet  = new Set()
    const afterHoursSet = new Set()
    const sessionOpens  = []  // first regular-session bar per day (9:30 AM ET)
    const sessionCloses = []  // first after-hours bar per day (the closing bell)
    if (isIntraday) {
      let prevDayKey = null, sessionOpenFound = false, closeFound = false
      ts.forEach((t, i) => {
        if (!t) return
        const dk  = new Date(t * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
        if (dk !== prevDayKey) { prevDayKey = dk; sessionOpenFound = false; closeFound = false }
        const ses = barSession(t)
        if (ses === 'pre') {
          preMarketSet.add(i)
        } else if (ses === 'after') {
          afterHoursSet.add(i)
          if (!closeFound) { sessionCloses.push({ i, x: xOf(i) }); closeFound = true }
        } else if (!sessionOpenFound) {
          sessionOpens.push({ i, x: xOf(i) })
          sessionOpenFound = true
        }
      })
    }
    const isExtBar = i => preMarketSet.has(i) || afterHoursSet.has(i)

    // Build raw candidate labels, then filter to MIN_LABEL_PX spacing
    const xLabelCandidates = []

    if (!isIntraday) {
      // Daily / Weekly: month boundaries; year boundaries get "Jan '25" style
      let lastMonth = -1, lastYear = -1
      ts.forEach((t, i) => {
        if (!t || i === 0 || i >= nb - 1) return
        const dt = new Date(t * 1000)
        const mo = dt.getUTCMonth(), yr = dt.getUTCFullYear()
        if (mo !== lastMonth) {
          const isNewYear = yr !== lastYear
          const label = isNewYear
            ? dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
            : dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
          xLabelCandidates.push({ x: xOf(i), label, isPrimary: isNewYear || mo === 0 })
          lastMonth = mo
          if (isNewYear) lastYear = yr
        }
      })
    } else if (isHighFreq) {
      // 15M / 5M: day boundaries show date ("Mon Dec 5"), hour boundaries show time ("10:00")
      const hasPre = preMarketSet.size > 0
      const etFmtT = new Intl.DateTimeFormat('en-US', {
        hour: '2-digit', minute: '2-digit', hour12: false,
        timeZone: 'America/New_York',
      })
      const etFmtD = new Intl.DateTimeFormat('en-US', {
        weekday: 'short', month: 'short', day: 'numeric',
        timeZone: 'America/New_York',
      })
      let lastHourKey = null, lastDayKey = null
      ts.forEach((t, i) => {
        if (!t || i === 0 || i >= nb - 1) return
        const d      = new Date(t * 1000)
        const parts  = etFmtT.formatToParts(d)
        const rawH   = parseInt(parts.find(p => p.type === 'hour').value, 10)
        const m      = parseInt(parts.find(p => p.type === 'minute').value, 10)
        const etH    = rawH === 24 ? 0 : rawH
        const etMin  = etH * 60 + m
        const minMn  = hasPre ? 240 : 570
        if (etMin < minMn || etMin >= (afterHoursSet.size ? 1200 : 960)) return
        const dk     = d.toLocaleDateString('en-US', { timeZone: 'America/New_York' })
        const hKey   = `${dk}-${etH}`
        const newDay = dk !== lastDayKey
        if (newDay) {
          xLabelCandidates.push({ x: xOf(i), label: etFmtD.format(d), isPrimary: true })
          lastDayKey = dk; lastHourKey = hKey
        } else if (hKey !== lastHourKey) {
          xLabelCandidates.push({ x: xOf(i), label: `${etH}:${m.toString().padStart(2, '0')}`, isPrimary: false })
          lastHourKey = hKey
        }
      })
    } else {
      // 4H / 1H: day boundaries; month transitions show full "Dec 5", others show day number only
      let lastDay = -1, lastMonth = -1
      ts.forEach((t, i) => {
        if (!t || i === 0 || i >= nb - 1) return
        const dt  = new Date(t * 1000)
        const day = dt.getDate(), mo = dt.getMonth()
        if (day !== lastDay) {
          const isNewMonth = mo !== lastMonth
          const label = isNewMonth
            ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            : String(day)
          xLabelCandidates.push({ x: xOf(i), label, isPrimary: isNewMonth })
          lastDay = day
          if (isNewMonth) lastMonth = mo
        }
      })
    }

    // Filter candidates: enforce minimum pixel gap between accepted labels
    const xLabels = []
    let lastAcceptedX = -Infinity
    for (const c of xLabelCandidates) {
      if (c.x - lastAcceptedX >= MIN_LABEL_PX) {
        xLabels.push(c)
        lastAcceptedX = c.x
      }
    }

    // Separator lines — week boundaries for daily/weekly, day boundaries for intraday
    const weekSeps = []
    if (!isIntraday) {
      ts.forEach((t, i) => {
        if (!t || i === 0) return
        const day     = new Date(t * 1000).getDay()
        const prevDay = new Date(ts[i - 1] * 1000).getDay()
        if (day <= prevDay) weekSeps.push(xOf(i) - pw / totalSlots / 2)
      })
    } else {
      ts.forEach((t, i) => {
        if (!t || i === 0) return
        const d0 = new Date(t * 1000).getDate()
        const d1 = new Date(ts[i - 1] * 1000).getDate()
        if (d0 !== d1) weekSeps.push(xOf(i) - pw / totalSlots / 2)
      })
    }

    // Volume SMA-20 points for the average line
    const VOL_SMA = 20
    const volAvgPoints = v.map((_, i) => {
      const start = Math.max(0, i - VOL_SMA + 1)
      const slice = v.slice(start, i + 1)
      const avg   = slice.reduce((a, b) => a + b, 0) / slice.length
      const barH  = (avg / volMax) * VH
      return `${xOf(i).toFixed(1)},${(PH + GAP + VH - barH).toFixed(1)}`
    })
    // Numeric volume average per bar — gates all candlestick signal callouts
    const volAvgArr = v.map((_, i) => {
      const start = Math.max(0, i - VOL_SMA + 1)
      const slice = v.slice(start, i + 1)
      return slice.reduce((a, b) => a + b, 0) / slice.length
    })

    // ── VWAP (typical price × volume weighted) ────────────────────────────────
    // Resets each ET calendar day on intraday timeframes; cumulative on D/W
    const vwapArr = new Array(nb).fill(null)
    {
      let cumTPV = 0, cumVol = 0, lastDayKey = null
      for (let i = 0; i < nb; i++) {
        if (isIntraday && ts[i]) {
          const dk = new Date(ts[i] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
          if (dk !== lastDayKey) { cumTPV = 0; cumVol = 0; lastDayKey = dk }
        }
        if (afterHoursSet.has(i)) { vwapArr[i] = null; continue }   // VWAP stops at the closing bell
        const tp = (highs[s + i] + lows[s + i] + closes[s + i]) / 3   // real OHLC, not HA
        cumTPV += tp * (v[i] || 0)
        cumVol += v[i] || 0
        vwapArr[i] = cumVol > 0 ? cumTPV / cumVol : null
      }
    }
    // Pre-compute VWAP as SVG polyline segments (each intraday day = its own segment)
    const vwapSegments = []
    {
      let seg = []
      for (let i = 0; i < nb; i++) {
        const val = vwapArr[i]
        if (val == null || val < priceMin || val > priceMax) {
          if (seg.length > 1) vwapSegments.push(seg.join(' '))
          seg = []; continue
        }
        if (isIntraday && i > 0 && ts[i] && ts[i - 1]) {
          const dk0 = new Date(ts[i - 1] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
          const dk1 = new Date(ts[i]     * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
          if (dk0 !== dk1) { if (seg.length > 1) vwapSegments.push(seg.join(' ')); seg = [] }
        }
        seg.push(`${xOf(i).toFixed(1)},${yOf(val).toFixed(1)}`)
      }
      if (seg.length > 1) vwapSegments.push(seg.join(' '))
    }

    // Detect if the last bar is today
    const today = new Date()
    const lastTs = ts[nb - 1]
    const isToday = lastTs
      ? new Date(lastTs * 1000).toDateString() === today.toDateString()
      : false

    // ── Reversal patterns — always use real OHLCV (rc/rh/rl/ro) ─────────────
    // HA-smoothed c/h/l/o distort body sizes and wick ratios, producing false
    // pattern shapes. Real prices give accurate classic candlestick signals.
    const pxRange   = priceMax - priceMin
    const bodyOf    = i => Math.abs(rc[i] - ro[i])
    const midOf     = i => (rc[i] + ro[i]) / 2
    const isBull    = i => rc[i] >= ro[i]
    const upShadow  = i => isBull(i) ? rh[i] - rc[i] : rh[i] - ro[i]
    const dnShadow  = i => isBull(i) ? ro[i] - rl[i] : rc[i] - rl[i]
    const barRange  = i => rh[i] - rl[i]

    const rawReversals = []
    for (let i = 1; i < nb - 1; i++) {
      // Volume gate — no signal without at least 1.2× the 20-bar average volume
      if (volAvgArr[i] > 0 && v[i] < volAvgArr[i] * 1.2) continue
      const b0 = bodyOf(i), b1 = bodyOf(i - 1)
      const r0 = barRange(i), r1 = barRange(i - 1)
      const us0 = upShadow(i), ds0 = dnShadow(i)
      const lb = Math.max(0, i - 6)
      const prevLows  = rl.slice(lb, i - 1)
      const prevHighs = rh.slice(lb, i - 1)
      const recentLow  = prevLows.length  ? Math.min(...prevLows)  : rl[i - 1]
      const recentHigh = prevHighs.length ? Math.max(...prevHighs) : rh[i - 1]

      // ── Two-bar patterns ──────────────────────────────────────────────────
      // Bullish Engulfing
      if (!isBull(i - 1) && isBull(i) && ro[i] <= rc[i - 1] && rc[i] >= ro[i - 1] &&
          b0 >= b1 * 0.8 && rl[i - 1] <= recentLow * 1.012) {
        rawReversals.push({ kind: 'bull', label: '↑Eng', name: 'Bullish Engulfing', candles: 2, rate: 63,
          desc: 'A large green candle fully engulfs the prior red candle — sellers are exhausted and bulls seize control. Strongest near a key support level after a downtrend.',
          x: xOf(i), yMark: yOf(Math.min(rl[i], rl[i - 1])) + 10 })
      }
      // Bearish Engulfing
      if (isBull(i - 1) && !isBull(i) && ro[i] >= rc[i - 1] && rc[i] <= ro[i - 1] &&
          b0 >= b1 * 0.8 && rh[i - 1] >= recentHigh * 0.988) {
        rawReversals.push({ kind: 'bear', label: '↓Eng', name: 'Bearish Engulfing', candles: 2, rate: 63,
          desc: 'A large red candle fully engulfs the prior green candle — buyers exhausted and bears take over. Most reliable near resistance after an uptrend.',
          x: xOf(i), yMark: yOf(Math.max(rh[i], rh[i - 1])) - 10 })
      }
      // Bullish Harami (inside bar, bull)
      if (!isBull(i - 1) && isBull(i) && b1 > 0 && b0 < b1 * 0.6 &&
          Math.min(ro[i], rc[i]) > Math.min(ro[i - 1], rc[i - 1]) &&
          Math.max(ro[i], rc[i]) < Math.max(ro[i - 1], rc[i - 1]) &&
          rl[i - 1] <= recentLow * 1.012) {
        rawReversals.push({ kind: 'bull', label: '↑Hrm', name: 'Bullish Harami', candles: 2, rate: 53,
          desc: 'A small bullish candle forms completely inside the body of the prior bearish candle — indecision after a downtrend. Watch for the next candle to confirm direction.',
          x: xOf(i), yMark: yOf(Math.min(rl[i], rl[i - 1])) + 10 })
      }
      // Bearish Harami (inside bar, bear)
      if (isBull(i - 1) && !isBull(i) && b1 > 0 && b0 < b1 * 0.6 &&
          Math.min(ro[i], rc[i]) > Math.min(ro[i - 1], rc[i - 1]) &&
          Math.max(ro[i], rc[i]) < Math.max(ro[i - 1], rc[i - 1]) &&
          rh[i - 1] >= recentHigh * 0.988) {
        rawReversals.push({ kind: 'bear', label: '↓Hrm', name: 'Bearish Harami', candles: 2, rate: 53,
          desc: 'A small bearish candle forms completely inside the prior bullish candle — buyers losing momentum near resistance. Needs bearish confirmation next bar.',
          x: xOf(i), yMark: yOf(Math.max(rh[i], rh[i - 1])) - 10 })
      }
      // Tweezer Bottom
      if (Math.abs(rl[i] - rl[i - 1]) < pxRange * 0.004 && !isBull(i - 1) && isBull(i) &&
          rl[i - 1] <= recentLow * 1.01 && r0 > 0 && r1 > 0) {
        rawReversals.push({ kind: 'bull', label: '↑Twz', name: 'Tweezer Bottom', candles: 2, rate: 58,
          desc: 'Two candles with nearly identical lows — sellers tried twice to push lower and failed both times. Strong support signal, especially after a trend.',
          x: xOf(i), yMark: yOf(Math.min(rl[i], rl[i - 1])) + 10 })
      }
      // Tweezer Top
      if (Math.abs(rh[i] - rh[i - 1]) < pxRange * 0.004 && isBull(i - 1) && !isBull(i) &&
          rh[i - 1] >= recentHigh * 0.99 && r0 > 0 && r1 > 0) {
        rawReversals.push({ kind: 'bear', label: '↓Twz', name: 'Tweezer Top', candles: 2, rate: 58,
          desc: 'Two candles with nearly identical highs — buyers tried twice to break through and failed both times. Strong resistance signal after an uptrend.',
          x: xOf(i), yMark: yOf(Math.max(rh[i], rh[i - 1])) - 10 })
      }
      // Dark Cloud Cover
      if (isBull(i - 1) && !isBull(i) && b1 > pxRange * 0.005 &&
          ro[i] > rh[i - 1] && rc[i] < midOf(i - 1) && rc[i] > rl[i - 1] &&
          rh[i - 1] >= recentHigh * 0.988) {
        rawReversals.push({ kind: 'bear', label: '↓DC', name: 'Dark Cloud Cover', candles: 2, rate: 66,
          desc: 'Bearish candle gaps up above prior high but closes below the prior bull midpoint — bulls trapped at the top, sellers take control.',
          x: xOf(i), yMark: yOf(Math.max(rh[i], rh[i - 1])) - 10 })
      }
      // Piercing Line
      if (!isBull(i - 1) && isBull(i) && b1 > pxRange * 0.005 &&
          ro[i] < rl[i - 1] && rc[i] > midOf(i - 1) && rc[i] < ro[i - 1] &&
          rl[i - 1] <= recentLow * 1.012) {
        rawReversals.push({ kind: 'bull', label: '↑PL', name: 'Piercing Line', candles: 2, rate: 66,
          desc: 'Bullish candle gaps down below prior low but closes above the prior bear midpoint — bears trapped at the bottom, buyers take control.',
          x: xOf(i), yMark: yOf(Math.min(rl[i], rl[i - 1])) + 10 })
      }

      // ── Single-bar patterns ───────────────────────────────────────────────
      // Hammer (at lows) / Hanging Man (at highs)
      if (r0 > pxRange * 0.002 && b0 > 0 && ds0 >= 2 * b0 && us0 <= 0.5 * b0) {
        if (rl[i] <= recentLow * 1.01) {
          rawReversals.push({ kind: 'bull', label: '↑Ham', name: 'Hammer', candles: 1, rate: 60,
            desc: 'Long lower wick with small body near the top — buyers pushed back strongly after sellers drove price down. A classic bullish reversal signal at support.',
            x: xOf(i), yMark: yOf(rl[i]) + 10 })
        } else if (rh[i] >= recentHigh * 0.99) {
          rawReversals.push({ kind: 'bear', label: '↓HM', name: 'Hanging Man', candles: 1, rate: 56,
            desc: 'Hammer shape at the top of an uptrend — intraday selling pressure appeared and was recovered. A warning that momentum may be weakening. Needs bearish confirmation.',
            x: xOf(i), yMark: yOf(rh[i]) - 10 })
        }
      }
      // Inverted Hammer (at lows) / Shooting Star (at highs)
      if (r0 > pxRange * 0.002 && b0 > 0 && us0 >= 2 * b0 && ds0 <= 0.5 * b0) {
        if (rl[i] <= recentLow * 1.01) {
          rawReversals.push({ kind: 'bull', label: '↑IH', name: 'Inverted Hammer', candles: 1, rate: 55,
            desc: 'Long upper wick with small body near the bottom — buyers showed intraday strength at lows. Needs bullish confirmation next bar.',
            x: xOf(i), yMark: yOf(rl[i]) + 10 })
        } else if (rh[i] >= recentHigh * 0.99) {
          rawReversals.push({ kind: 'bear', label: '↓SS', name: 'Shooting Star', candles: 1, rate: 59,
            desc: 'Long upper wick with small body near the bottom after an uptrend — buyers pushed high but sellers dominated the close. Strong bearish reversal signal near resistance.',
            x: xOf(i), yMark: yOf(rh[i]) - 10 })
        }
      }
      // Doji variants
      if (r0 > pxRange * 0.002 && b0 <= r0 * 0.06) {
        if (ds0 >= r0 * 0.6 && us0 <= r0 * 0.1 && rl[i] <= recentLow * 1.01) {
          rawReversals.push({ kind: 'bull', label: '↑DD', name: 'Dragonfly Doji', candles: 1, rate: 61,
            desc: 'Open, high, and close all near the top of the range — sellers drove price down hard but buyers recovered everything. Strong bullish reversal signal at support.',
            x: xOf(i), yMark: yOf(rl[i]) + 10 })
        } else if (us0 >= r0 * 0.6 && ds0 <= r0 * 0.1 && rh[i] >= recentHigh * 0.99) {
          rawReversals.push({ kind: 'bear', label: '↓GD', name: 'Gravestone Doji', candles: 1, rate: 61,
            desc: 'Open, low, and close all near the bottom of the range — buyers pushed price high but sellers took back everything. Strong bearish reversal signal at resistance.',
            x: xOf(i), yMark: yOf(rh[i]) - 10 })
        } else if (us0 >= r0 * 0.2 && ds0 >= r0 * 0.2) {
          const lb3 = Math.max(0, i - 3)
          const prior3bull = rc[i - 1] > rc[Math.max(0, i - 2)] && rc[i - 1] > rc[lb3]
          const prior3bear = rc[i - 1] < rc[Math.max(0, i - 2)] && rc[i - 1] < rc[lb3]
          if (prior3bull && rh[i] >= recentHigh * 0.99) {
            rawReversals.push({ kind: 'bear', label: '↓Doji', name: 'Doji', candles: 1, rate: 54,
              desc: 'Open and close almost equal after an uptrend — buyers and sellers are balanced. Indecision at a high is a warning sign. Watch the next candle for direction.',
              x: xOf(i), yMark: yOf(rh[i]) - 10 })
          } else if (prior3bear && rl[i] <= recentLow * 1.01) {
            rawReversals.push({ kind: 'bull', label: '↑Doji', name: 'Doji', candles: 1, rate: 54,
              desc: 'Open and close almost equal after a downtrend — buyers stepped in to match sellers. Indecision at a low suggests the decline may be exhausting.',
              x: xOf(i), yMark: yOf(rl[i]) + 10 })
          }
        }
      }

      // ── Three-bar patterns ────────────────────────────────────────────────
      if (i >= 2) {
        const b2 = bodyOf(i - 2), range2 = rh[i - 2] - rl[i - 2]
        const lb2 = Math.max(0, i - 8)
        const farLow  = rl.slice(lb2, i - 2).length ? Math.min(...rl.slice(lb2, i - 2)) : rl[i - 2]
        const farHigh = rh.slice(lb2, i - 2).length ? Math.max(...rh.slice(lb2, i - 2)) : rh[i - 2]

        // Morning Star
        const bigBody = b2 > range2 * 0.45
        const doji    = bodyOf(i - 1) <= b2 * 0.45
        if (!isBull(i - 2) && bigBody && doji && isBull(i) && rc[i] > midOf(i - 2) && rl[i - 2] <= farLow * 1.015) {
          rawReversals.push({ kind: 'bull', label: '↑Morn', name: 'Morning Star', candles: 3, rate: 78,
            desc: 'Strong bearish candle → indecision → bullish close above midpoint. A three-candle bottom: fear peaks, uncertainty appears, then buyers confirm the reversal.',
            x: xOf(i - 1), yMark: Math.max(yOf(rl[i - 2]), yOf(rl[i - 1]), yOf(rl[i])) + 10 })
        }
        // Evening Star
        if (isBull(i - 2) && bigBody && doji && !isBull(i) && rc[i] < midOf(i - 2) && rh[i - 2] >= farHigh * 0.985) {
          rawReversals.push({ kind: 'bear', label: '↓Eve', name: 'Evening Star', candles: 3, rate: 78,
            desc: 'Strong bullish candle → indecision → bearish close below midpoint. A three-candle top: euphoria peaks, uncertainty appears, then sellers confirm the reversal.',
            x: xOf(i - 1), yMark: Math.min(yOf(rh[i - 2]), yOf(rh[i - 1]), yOf(rh[i])) - 10 })
        }
        // Three White Soldiers
        if (isBull(i) && isBull(i - 1) && isBull(i - 2) &&
            rc[i] > rc[i - 1] && rc[i - 1] > rc[i - 2] &&
            ro[i] >= rl[i - 1] && ro[i] <= rh[i - 1] &&
            b0 > pxRange * 0.004 && b1 > pxRange * 0.004 && b2 > pxRange * 0.004) {
          rawReversals.push({ kind: 'bull', label: '↑3W', name: 'Three White Soldiers', candles: 3, rate: 83,
            desc: 'Three consecutive large bullish candles, each closing higher — a powerful show of sustained buying pressure. One of the strongest bullish momentum signals.',
            x: xOf(i - 1), yMark: Math.max(yOf(rl[i - 2]), yOf(rl[i - 1]), yOf(rl[i])) + 10 })
        }
        // Three Black Crows
        if (!isBull(i) && !isBull(i - 1) && !isBull(i - 2) &&
            rc[i] < rc[i - 1] && rc[i - 1] < rc[i - 2] &&
            ro[i] <= rh[i - 1] && ro[i] >= rl[i - 1] &&
            b0 > pxRange * 0.004 && b1 > pxRange * 0.004 && b2 > pxRange * 0.004) {
          rawReversals.push({ kind: 'bear', label: '↓3C', name: 'Three Black Crows', candles: 3, rate: 83,
            desc: 'Three consecutive large bearish candles, each closing lower — a powerful show of sustained selling pressure. One of the strongest bearish momentum signals.',
            x: xOf(i - 1), yMark: Math.min(yOf(rh[i - 2]), yOf(rh[i - 1]), yOf(rh[i])) - 10 })
        }
      }
    }

    // Dedup: if multiple patterns land on the same x, keep the highest-rated one
    const xBestMap = new Map()
    for (const r of rawReversals) {
      const key = `${r.kind}:${r.x.toFixed(1)}`
      if (!xBestMap.has(key) || r.rate > xBestMap.get(key).rate) xBestMap.set(key, r)
    }
    const reversals = Array.from(xBestMap.values())
    // Annotate each reversal with its bar index and volume ratio (for visual intensity)
    reversals.forEach(r => {
      r.barI = Math.max(0, Math.min(nb - 1, Math.round((r.x - PL) * totalSlots / pw - 0.5)))
      r.volRatio = volAvgArr[r.barI] > 0 ? +(v[r.barI] / volAvgArr[r.barI]).toFixed(1) : 1
    })
    const signalBarSet = new Set(reversals.map(r => r.barI))

    // ── Gap bands (unfilled) — use REAL OHLCV, not HA (HA smooths away true gaps) ──
    const gapBands = []
    for (let i = 1; i < nb; i++) {
      const rL  = lows[s + i],      rH  = highs[s + i]
      const prL = lows[s + i - 1],  prH = highs[s + i - 1]
      if (rL > prH) {   // gap up: today's low above yesterday's high
        const realLows = lows.slice(s + i + 1, s + nb)
        const filled   = realLows.some(lv => lv <= prH)
        if (!filled) {
          const y1 = yOf(rL), y2 = yOf(prH)
          if (y1 > PT && y2 < PH)
            gapBands.push({ type: 'up', gapTop: rL, gapBot: prH, y1, y2, size: rL - prH })
        }
      }
      if (rH < prL) {   // gap down: today's high below yesterday's low
        const realHighs = highs.slice(s + i + 1, s + nb)
        const filled    = realHighs.some(hv => hv >= prL)
        if (!filled) {
          const y1 = yOf(prL), y2 = yOf(rH)
          if (y1 > PT && y2 < PH)
            gapBands.push({ type: 'down', gapTop: prL, gapBot: rH, y1, y2, size: prL - rH })
        }
      }
    }

    // ── EMA 8 two-bar cross signals — entry & exit markers ───────────────────
    const ema5Crosses = []
    for (let i = 2; i < nb; i++) {
      const aboveCurr = c[i]     > e5[i]
      const abovePrev = c[i - 1] > e5[i - 1]
      const above2    = c[i - 2] > e5[i - 2]
      // Require confirming bar to have at least average volume
      const crossVolOk = volAvgArr[i] <= 0 || v[i] >= volAvgArr[i]

      if (aboveCurr && abovePrev && !above2 && crossVolOk) {
        // 2-bar confirmed bull: both bars above EMA 8, previous was below → ENTRY
        const yBase = yOf(Math.min(l[i - 1], l[i]))
        ema5Crosses.push({
          kind: 'bull', i,
          xa: xOf(i - 1), xb: xOf(i),
          ya: yOf(l[i - 1]), yb: yOf(l[i]),
          label: 'ENTRY ↑',
          labelY: Math.min(yBase + 22, PH - 2),
        })
      } else if (!aboveCurr && !abovePrev && above2 && crossVolOk) {
        // 2-bar confirmed bear: both bars below EMA 8, previous was above → EXIT
        const yBase = yOf(Math.max(h[i - 1], h[i]))
        ema5Crosses.push({
          kind: 'bear', i,
          xa: xOf(i - 1), xb: xOf(i),
          ya: yOf(h[i - 1]), yb: yOf(h[i]),
          label: 'EXIT ↓',
          labelY: Math.max(yBase - 12, PT + 2),
        })
      }
    }

    // ── Pullback / Retracement markers ──────────────────────────────────────
    const pullbackMarkers = detectPullbacksRetracements(c, h, l, e5, e15, e65)

    // ── Golden Cross / Death Cross (EMA 65 × EMA 200) ────────────────────────
    const goldDeathCrosses = []
    for (let i = 1; i < nb; i++) {
      if (!e65[i] || !e200[i] || !e65[i - 1] || !e200[i - 1]) continue
      const aboveNow  = e65[i]     > e200[i]
      const abovePrev = e65[i - 1] > e200[i - 1]
      if (!abovePrev && aboveNow) {
        const cy = yOf((e65[i] + e200[i]) / 2)
        goldDeathCrosses.push({ kind: 'golden', i, x: xOf(i), crossY: Math.max(PT + 4, Math.min(PH - 4, cy)) })
      } else if (abovePrev && !aboveNow) {
        const cy = yOf((e65[i] + e200[i]) / 2)
        goldDeathCrosses.push({ kind: 'death', i, x: xOf(i), crossY: Math.max(PT + 4, Math.min(PH - 4, cy)) })
      }
    }

    // ── Trend strength from current EMA alignment ────────────────────────────
    const te5 = e5[nb - 1], te15 = e15[nb - 1], te30 = e30[nb - 1], te65 = e65[nb - 1], te200 = e200[nb - 1]
    let alignScore = 0
    if (te5  && te15  && te5  > te15)  alignScore++
    if (te15 && te30  && te15 > te30)  alignScore++
    if (te30 && te65  && te30 > te65)  alignScore++
    if (te65 && te200 && te65 > te200) alignScore++
    const trendState = {
      isGolden: !!(te65 && te200 && te65 > te200),
      hasCross: !!(te65 && te200),   // EMA 200 needs enough bars — no cross label without it
      alignScore,
      label: alignScore === 4 ? 'STRONG BULL' : alignScore === 3 ? 'BULL TREND'
           : alignScore === 0 ? 'STRONG BEAR' : alignScore === 1 ? 'BEAR TREND' : 'NEUTRAL',
      col: alignScore >= 3 ? '#10b981' : alignScore === 0 ? '#ef4444' : alignScore <= 1 ? '#ef4444' : '#60a5fa',
    }

    // ── Volume spike markers (≥2× the 20-bar average) ────────────────────────
    const VOL_SPIKE_MULT = 2.0
    const volSpikes = []
    for (let i = 1; i < nb; i++) {
      const start = Math.max(0, i - 20)
      const slice = v.slice(start, i)
      const avg   = slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : 0
      if (avg > 0 && v[i] >= avg * VOL_SPIKE_MULT) {
        const barH = (v[i] / volMax) * VH
        volSpikes.push({ i, x: xOf(i), vol: v[i], mult: +(v[i] / avg).toFixed(1),
          vy: PH + GAP + VH - barH })
      }
    }

    // ── VWAP cross signals (intraday only — 2-bar cross: last 2 closes on same side, prev on other) ───
    const vwapCrosses = []
    if (isIntraday) {
      for (let i = 2; i < nb; i++) {
        const vwMinus2 = vwapArr[i - 2], vw0 = vwapArr[i - 1], vw1 = vwapArr[i]
        if (!vwMinus2 || !vw0 || !vw1) continue
        // Volume gate: require at least average volume on the confirming bar
        if (volAvgArr[i] > 0 && v[i] < volAvgArr[i] * 0.85) continue
        const prevPrevAbove = c[i - 2] > vwMinus2
        const prevAbove     = c[i - 1] > vw0
        const currAbove     = c[i]     > vw1
        // 2-bar bull cross: bar[i-2] below, bar[i-1] and bar[i] both above
        if (!prevPrevAbove && prevAbove && currAbove) {
          vwapCrosses.push({ kind: 'bull', i, x: xOf(i), y: cyOf(yOf(vw1)), label: '▲ VWAP' })
        // 2-bar bear cross: bar[i-2] above, bar[i-1] and bar[i] both below
        } else if (prevPrevAbove && !prevAbove && !currAbove) {
          vwapCrosses.push({ kind: 'bear', i, x: xOf(i), y: cyOf(yOf(vw1)), label: '▼ VWAP' })
        }
      }
    }

    // ── Prior Day High/Low (intraday timeframes only) ─────────────────────────
    let prevDayH = null, prevDayL = null
    const isIntraTF = ['15M', '5M', '1H', '4H'].includes(timeframe)
    if (isIntraTF && ts.length > 1) {
      const dayGroups = {}
      ts.forEach((t, i) => {
        if (!t) return
        const dk = new Date(t * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
        if (!dayGroups[dk]) dayGroups[dk] = []
        dayGroups[dk].push(i)
      })
      const days = Object.keys(dayGroups)
      if (days.length >= 2) {
        // Regular session only — pre-market / after-hours prints are not the prior day's high / low
        const allPrev  = dayGroups[days[days.length - 2]]
        const regPrev  = allPrev.filter(i => !isExtBar(i))
        const prevIdxs = regPrev.length ? regPrev : allPrev
        const pdh = Math.max(...prevIdxs.map(i => highs[s + i]))   // real high, not HA
        const pdl = Math.min(...prevIdxs.map(i => lows[s + i]))    // real low, not HA
        if (pdh > priceMin && pdh < priceMax) prevDayH = pdh
        if (pdl > priceMin && pdl < priceMax) prevDayL = pdl
      }
    }

    // ── Smart Money Concepts (BOS, CHoCH, Sweeps, FVGs) ─────────────────────
    const rH = highs.slice(s, endIdx)
    const rL = lows.slice(s, endIdx)
    const rC = closes.slice(s, endIdx)
    const smcData = calcSMC(rH, rL, rC, timeframe)

    // ── ATR 14 (Wilder's smoothing) — real OHLCV, not Heikin-Ashi ─────────────
    const ATR_P = 14
    let atr14 = null
    if (nb >= ATR_P + 2) {
      let atrVal = 0
      for (let i = 1; i <= ATR_P; i++) {
        atrVal += Math.max(rH[i] - rL[i], Math.abs(rH[i] - rC[i - 1]), Math.abs(rL[i] - rC[i - 1]))
      }
      atrVal /= ATR_P
      for (let i = ATR_P + 1; i < nb; i++) {
        const tr = Math.max(rH[i] - rL[i], Math.abs(rH[i] - rC[i - 1]), Math.abs(rL[i] - rC[i - 1]))
        atrVal = (atrVal * (ATR_P - 1) + tr) / ATR_P
      }
      atr14 = atrVal
    }

    // ── Major S/R Zones (4H and 1H only — pivot clusters tested 2+ times) ──────
    const srZones = []
    if ((timeframe === '4H' || timeframe === '1H') && rH.length >= 15) {
      const win = 5
      const tol = 0.003
      const pivH = [], pivL = []
      for (let i = win; i < rH.length - win; i++) {
        if (rH.slice(i - win, i).every(v => v <= rH[i]) && rH.slice(i + 1, i + win + 1).every(v => v <= rH[i]))
          pivH.push(rH[i])
        if (rL.slice(i - win, i).every(v => v >= rL[i]) && rL.slice(i + 1, i + win + 1).every(v => v >= rL[i]))
          pivL.push(rL[i])
      }
      const clusterPivots = (pivots, kind) => {
        const sorted = [...pivots].sort((a, b) => a - b)
        let grp = []
        const flush = () => {
          if (grp.length >= 2) {
            const avg = grp.reduce((s, x) => s + x, 0) / grp.length
            const spread = Math.max(grp[grp.length - 1] - grp[0], avg * tol * 1.5)
            srZones.push({ kind, price: avg, top: avg + spread / 2, bot: avg - spread / 2, touches: grp.length })
          }
          grp = []
        }
        for (let i = 0; i < sorted.length; i++) {
          if (grp.length === 0 || Math.abs(sorted[i] - grp[0]) / grp[0] < tol * 4) grp.push(sorted[i])
          else { flush(); grp = [sorted[i]] }
        }
        flush()
      }
      clusterPivots(pivH, 'resistance')
      clusterPivots(pivL, 'support')
      srZones.sort((a, b) => b.touches - a.touches)
      srZones.splice(6)
    }

    // Volume profile: drawn from the shared `volumeProfile` prop (calcVolumeProfile), not
    // computed here, so the chart's POC/VAH/VAL match the card, Brief and Exit Plan exactly.

    // ── RSI 14 (seeded from full history so values are stable regardless of zoom) ────
    const rsiArr = calcRSI(closes).slice(s, endIdx)

    // ── EMA ribbon segments (shaded fill between E8 and E30) ──────────────────
    const ribbonSegs = []
    {
      let segFrom = null, segKind = null
      for (let i = 0; i < nb; i++) {
        if (e5[i] == null || e15[i] == null || e30[i] == null) {
          if (segFrom !== null) { ribbonSegs.push({ from: segFrom, to: i - 1, kind: segKind }); segFrom = null }
          continue
        }
        const k = (e5[i] > e15[i] && e15[i] > e30[i]) ? 'bull'
                : (e5[i] < e15[i] && e15[i] < e30[i]) ? 'bear' : 'neutral'
        if (segFrom === null) { segFrom = i; segKind = k }
        else if (k !== segKind) {
          ribbonSegs.push({ from: segFrom, to: i - 1, kind: segKind })
          segFrom = i; segKind = k
        }
      }
      if (segFrom !== null) ribbonSegs.push({ from: segFrom, to: nb - 1, kind: segKind })
    }

    // ── Pre-market High / Low (only when pre-market bars are visible) ─────────
    // Latest session only (a 5-day 15M view would otherwise mix several days)
    const latestHL = set => {
      if (!set.size) return [null, null]
      const idx = [...set].filter(i => i >= 0 && i < nb).sort((a, b) => a - b)
      if (!idx.length) return [null, null]
      const dk = i => new Date(ts[i] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
      const day = dk(idx[idx.length - 1])
      let hi = null, lo = null
      for (const i of idx) {
        if (dk(i) !== day) continue
        if (hi == null || h[i] > hi) hi = h[i]
        if (lo == null || l[i] < lo) lo = l[i]
      }
      return [hi, lo]
    }
    const [pmHigh, pmLow] = latestHL(preMarketSet)
    const [ahHigh, ahLow] = latestHL(afterHoursSet)

    // ── Order Blocks (SMC completion) ─────────────────────────────────────────
    // Bullish OB: last bearish candle before a strong bullish impulse (≥1.5× avg range)
    // Bearish OB: last bullish candle before a strong bearish impulse
    const orderBlocks = []
    if (nb >= 5) {
      const avgRange = Array.from({length: nb}, (_, i) => h[i] - l[i])
        .reduce((a, b) => a + b, 0) / nb
      for (let i = 1; i < nb - 2; i++) {
        const impulseH = Math.max(h[i+1], h[i+2])
        const impulseL = Math.min(l[i+1], l[i+2])
        const impulseRange = impulseH - impulseL
        if (impulseRange < avgRange * 1.5) continue
        const isBullImpulse = c[i+2] > c[i]   // strong up move after bar i
        const isBearImpulse = c[i+2] < c[i]   // strong down move after bar i
        const isBarBear = c[i] < o[i]          // bar i is bearish
        const isBarBull = c[i] >= o[i]         // bar i is bullish
        if (isBullImpulse && isBarBear) {
          // Bullish OB: bearish bar before big up move
          const topP  = Math.max(o[i], c[i])
          const botP  = Math.min(o[i], c[i])
          if (topP > priceMin && botP < priceMax) {
            orderBlocks.push({ kind: 'bull', i, top: topP, bot: botP, x: xOf(i) })
          }
        } else if (isBearImpulse && isBarBull) {
          // Bearish OB: bullish bar before big down move
          const topP  = Math.max(o[i], c[i])
          const botP  = Math.min(o[i], c[i])
          if (topP > priceMin && botP < priceMax) {
            orderBlocks.push({ kind: 'bear', i, top: topP, bot: botP, x: xOf(i) })
          }
        }
      }
    }

    // ── RSI Divergences ────────────────────────────────────────────────────────
    // Bull div: price makes lower low, RSI makes higher low (upside reversal signal)
    // Bear div: price makes higher high, RSI makes lower high (downside reversal signal)
    const rsiDivs = []
    const lookback = 8
    if (nb > lookback * 2) {
      // Find local swing highs/lows in price and RSI
      for (let i = lookback; i < nb - 1; i++) {
        const rsiV = rsiArr[i]
        if (rsiV == null) continue
        // Bear divergence: price higher high, RSI lower high
        const isHigh = h[i] >= Math.max(...h.slice(Math.max(0,i-4), i), ...h.slice(i+1, Math.min(nb,i+4)))
        if (isHigh) {
          for (let j = Math.max(lookback, i - 30); j < i - lookback; j++) {
            const rsiJ = rsiArr[j]
            if (rsiJ == null) continue
            const isHighJ = h[j] >= Math.max(...h.slice(Math.max(0,j-4), j), ...h.slice(j+1, Math.min(nb,j+4)))
            if (!isHighJ) continue
            if (h[i] > h[j] && rsiV < rsiJ - 3) {
              rsiDivs.push({ kind: 'bear', iA: j, iB: i, pA: h[j], pB: h[i], rsiA: rsiJ, rsiB: rsiV })
              break
            }
          }
        }
        // Bull divergence: price lower low, RSI higher low
        const isLow = l[i] <= Math.min(...l.slice(Math.max(0,i-4), i), ...l.slice(i+1, Math.min(nb,i+4)))
        if (isLow) {
          for (let j = Math.max(lookback, i - 30); j < i - lookback; j++) {
            const rsiJ = rsiArr[j]
            if (rsiJ == null) continue
            const isLowJ = l[j] <= Math.min(...l.slice(Math.max(0,j-4), j), ...l.slice(j+1, Math.min(nb,j+4)))
            if (!isLowJ) continue
            if (l[i] < l[j] && rsiV > rsiJ + 3) {
              rsiDivs.push({ kind: 'bull', iA: j, iB: i, pA: l[j], pB: l[i], rsiA: rsiJ, rsiB: rsiV })
              break
            }
          }
        }
      }
    }

    // ── RS Line (vs SPY, daily only) ──────────────────────────────────────────
    // Normalized to 100 at the start of the visible window. Secondary axis on RSI scale.
    const rsLinePoints = []
    if (spyCloses?.length && (timeframe === 'D' || timeframe === 'W')) {
      const spySlice = spyCloses.slice(s, endIdx)
      const firstTicker = c[0], firstSpy = spySlice[0]
      if (firstTicker && firstSpy) {
        // Map to the right side (mini overlay on volume area), normalized
        for (let i = 0; i < nb; i++) {
          const spy = spySlice[i]
          if (!spy || !c[i]) continue
          const rel = (c[i] / firstTicker) / (spy / firstSpy)
          // Normalize to fit in volume area: rel ~1.0 is mid, ±20% spans the area
          const relClamped = Math.max(0.75, Math.min(1.25, rel))
          const ry = PH + GAP + VH - ((relClamped - 0.75) / 0.50) * VH
          rsLinePoints.push(`${xOf(i).toFixed(1)},${ry.toFixed(1)}`)
        }
      }
    }

    // ── Comparison overlay — normalized to main ticker's price scale ─────────
    // Anchor: find the first bar where BOTH series have a valid value so both
    // lines start at the same Y position (prevents a "leaping-from-wrong-level" artifact).
    // Draws as segments so mid-series gaps don't create diagonal bridging lines.
    const compareSegments = []
    let compareDir = null  // 'converging' | 'diverging'
    if (compareCloses?.length) {
      const cmpSlice = compareCloses.slice(s, endIdx)
      let anchorIdx = -1
      for (let i = 0; i < nb; i++) {
        if (c[i] != null && cmpSlice[i] != null) { anchorIdx = i; break }
      }
      if (anchorIdx >= 0) {
        const firstMain = c[anchorIdx]
        const firstCmp  = cmpSlice[anchorIdx]
        const normPts = [], cur = []
        for (let i = 0; i < nb; i++) {
          if (!c[i] || !cmpSlice[i]) {
            if (cur.length > 1) compareSegments.push(cur.join(' '))
            cur.length = 0
            continue
          }
          const normPrice = (cmpSlice[i] / firstCmp) * firstMain
          cur.push(`${xOf(i).toFixed(1)},${yOf(normPrice).toFixed(1)}`)
          normPts.push({ main: c[i], cmp: normPrice })
        }
        if (cur.length > 1) compareSegments.push(cur.join(' '))
        if (normPts.length >= 20) {
          const spreadOf = p => Math.abs(p.main - p.cmp)
          const early = normPts.slice(0, 10).reduce((a, p) => a + spreadOf(p), 0) / 10
          const late  = normPts.slice(-10).reduce((a, p) => a + spreadOf(p), 0) / 10
          const delta = (late - early) / (early || 1)
          if (delta < -0.08) compareDir = 'converging'
          else if (delta > 0.08) compareDir = 'diverging'
        }
      }
    }

    // ── Key Level Confluence Zones ────────────────────────────────────────────
    // When 3+ levels cluster within 0.3% of each other, flag the zone
    const confluenceZones = []
    {
      const allLevels = []
      const tol = 0.003
      // Collect all active levels with names
      if (orbHigh != null) allLevels.push({ p: orbHigh, name: 'ORH' })
      if (orbLow  != null) allLevels.push({ p: orbLow,  name: 'ORL' })
      if (prevDayH != null) allLevels.push({ p: prevDayH, name: 'PDH' })
      if (prevDayL != null) allLevels.push({ p: prevDayL, name: 'PDL' })
      if (gammaFlip != null) allLevels.push({ p: gammaFlip, name: 'γFlip' })
      if (callWall  != null) allLevels.push({ p: callWall,  name: 'CWall' })
      if (putWall   != null) allLevels.push({ p: putWall,   name: 'PWall' })
      if (maxPain   != null) allLevels.push({ p: maxPain,   name: 'MaxP' })
      // Add EMA levels
      const lastE65  = e65[nb-1],  lastE200 = e200[nb-1]
      const lastVwap = vwapArr[nb-1]
      if (lastE65  != null) allLevels.push({ p: lastE65,  name: 'E65'  })
      if (lastE200 != null) allLevels.push({ p: lastE200, name: 'E200' })
      if (lastVwap != null) allLevels.push({ p: lastVwap, name: 'VWAP' })
      // Fibonacci levels
      fibKeyLevels(fibLevels).forEach(l => allLevels.push({ p: l.price, name: `Fib ${l.label}` }))
      // S/R zones
      srZones.forEach(z => allLevels.push({ p: z.price, name: z.kind === 'resistance' ? 'Res' : 'Sup' }))

      // Cluster: find groups within tol
      const used = new Set()
      for (let i = 0; i < allLevels.length; i++) {
        if (used.has(i)) continue
        const group = [allLevels[i]]
        used.add(i)
        for (let j = i + 1; j < allLevels.length; j++) {
          if (used.has(j)) continue
          if (Math.abs(allLevels[j].p - allLevels[i].p) / allLevels[i].p < tol * 4) {
            group.push(allLevels[j])
            used.add(j)
          }
        }
        if (group.length >= 3) {
          const avgP = group.reduce((s, x) => s + x.p, 0) / group.length
          if (avgP > priceMin && avgP < priceMax) {
            confluenceZones.push({
              price: avgP,
              names: group.map(g => g.name).join(' · '),
              count: group.length,
              y: yOf(avgP),
            })
          }
        }
      }
    }

    // ── Anchored VWAPs ────────────────────────────────────────────────────────
    const anchoredVwapLines = anchoredVwaps.map(({ anchorIdx }) => {
      const pts = []
      let cumTPV = 0, cumVol = 0
      for (let i = anchorIdx; i < nb; i++) {
        const ri = s + i
        const tp = (highs[ri] + lows[ri] + closes[ri]) / 3
        cumTPV += tp * (v[i] || 0)
        cumVol += v[i] || 0
        if (cumVol > 0) {
          const avwap = cumTPV / cumVol
          if (avwap > priceMin && avwap < priceMax) {
            pts.push(`${xOf(i).toFixed(1)},${yOf(avwap).toFixed(1)}`)
          }
        }
      }
      return pts.length > 1 ? pts.join(' ') : null
    })

    return { c, h, l, o, candleC, candleH, candleL, candleO, v, ts, nb, s, e5, e15, e30, e65, e200, vwapArr, vwapSegments,
      priceMin, priceMax, volMax, pw, ph, xOf, yOf, bw, toPoints, toSegments,
      yTicks, xLabels, weekSeps, reversals, gapBands, smcData, isToday, totalSlots,
      volAvgPoints, volAvgArr, ema5Crosses,
      volSpikes, prevDayH, prevDayL, vwapCrosses,
      goldDeathCrosses, trendState,
      preMarketSet, sessionOpens, rsiArr, srZones, atr14, pmHigh, pmLow,
      afterHoursSet, sessionCloses, ahHigh, ahLow,
      orderBlocks, rsiDivs, rsLinePoints, confluenceZones, anchoredVwapLines,
      compareSegments, compareDir }
  }, [closes, highs, lows, opens, volumes, timestamps, barCount, panOffset, timeframe, useHA, spyCloses, anchoredVwaps, compareCloses])

  // RSI auto-open: when divergences are detected and user hasn't manually closed RSI
  useEffect(() => {
    if (!d?.rsiDivs?.length) return
    if (!userClosedRSI.current) {
      setShowRSI(true)
    }
  }, [d?.rsiDivs?.length])  // eslint-disable-line react-hooks/exhaustive-deps

  // Pullback depth for THIS chart's latest swing (Move Classifier bands) — real OHLC, full history
  const pullback = useMemo(() => {
    try { return chartPullback({ highs, lows, closes, volumes }) } catch { return null }
  }, [closes, highs, lows, volumes])

  // Buy/sell pressure heat — same rows + bar window as the shared volume profile (real OHLC)
  const heatRows = useMemo(() => {
    if (!volumeProfile?.profile?.length) return []
    try {
      return pressureHeat({ highs, lows, closes, volumes, rows: volumeProfile.profile, lookback: volumeProfile.lookback })
    } catch { return [] }
  }, [volumeProfile, highs, lows, closes, volumes])

  // ── Mouse handlers ────────────────────────────────────────────────────────
  function svgCoords(e) {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return null
    return {
      x: (e.clientX - rect.left) * (VW / rect.width),
      y: (e.clientY - rect.top)  * (TOTAL_H / rect.height),
    }
  }

  function yToPrice(y) {
    if (!d) return null
    return d.priceMin + (PH - y) / (PH - PT) * (d.priceMax - d.priceMin)
  }

  function handleChartClick(e) {
    if (!d || drawTool === 'none' || drawTool === 'trend') return
    const pos = svgCoords(e)
    if (!pos) return

    if (drawTool === 'hline') {
      const price = yToPrice(pos.y)
      if (price == null || price < d.priceMin || price > d.priceMax) return
      setDrawings(prev => ({
        ...prev,
        [curKey]: [...(prev[curKey] ?? []), { type: 'hline', price, color: '#60a5fa' }]
      }))
    }

    if (drawTool === 'erase') {
      const tol = 8
      setDrawings(prev => {
        const lines = prev[curKey] ?? []
        const yClick = pos.y
        const xClick = pos.x
        const idx = lines.findIndex(ln => {
          if (ln.type === 'hline') {
            const ly = d.yOf(ln.price)
            return Math.abs(ly - yClick) < tol
          }
          if (ln.type === 'trend') {
            const dx = ln.x2 - ln.x1, dy = ln.y2 - ln.y1
            const len2 = dx * dx + dy * dy
            if (len2 === 0) return false
            const t = Math.max(0, Math.min(1, ((xClick - ln.x1) * dx + (yClick - ln.y1) * dy) / len2))
            const px = ln.x1 + t * dx, py = ln.y1 + t * dy
            return Math.hypot(xClick - px, yClick - py) < tol
          }
          return false
        })
        if (idx === -1) return prev
        return { ...prev, [curKey]: lines.filter((_, i) => i !== idx) }
      })
    }
  }

  function handleMouseMove(e) {
    if (!d || !svgRef.current) return

    if (drawTool === 'trend' && draftLine) {
      const pos = svgCoords(e)
      if (pos) setDraftLine(prev => prev ? { ...prev, x2: pos.x, y2: pos.y } : null)
      return
    }

    const rect = svgRef.current.getBoundingClientRect()

    if (isDragging) {
      const pwScreen = rect.width * ((VW - PL - PR) / VW)
      const barPx    = pwScreen / d.nb
      dragFracRef.current += -e.movementX / barPx
      const delta = Math.trunc(dragFracRef.current)
      if (delta !== 0) {
        dragFracRef.current -= delta
        panAccRef.current += delta
        if (!panRafRef.current) {
          panRafRef.current = requestAnimationFrame(() => {
            panRafRef.current = null
            const acc = panAccRef.current
            panAccRef.current = 0
            if (acc !== 0) {
              const maxPan = Math.max(0, totalBarsRef.current - barCountRef.current)
              setPanOffset(p => Math.max(0, Math.min(p + acc, maxPan)))
            }
          })
        }
      }
      return
    }

    const sx = (e.clientX - rect.left) * (VW / rect.width)
    const sy = (e.clientY - rect.top)  * (TOTAL_H / rect.height)

    if (sx >= PL && sx <= VW - PR && sy >= PT && sy <= PH) {
      const raw = (sx - PL) / d.pw * d.totalSlots - 0.5
      const bi  = Math.max(0, Math.min(Math.round(raw), d.nb - 1))
      setCrosshair({ bi, sx: d.xOf(bi), sy })
    } else {
      setCrosshair(null)
    }
  }

  function handleMouseDown(e) {
    if (e.button !== 0) return

    // Shift+click: anchor a VWAP from this bar
    if (e.shiftKey && drawTool === 'none') {
      const pos = svgCoords(e)
      if (pos && d) {
        const raw = (pos.x - PL) / d.pw * d.totalSlots - 0.5
        const bi  = Math.max(0, Math.min(Math.round(raw), d.nb - 1))
        const AVWAP_COLORS = ['#a78bfa', '#38bdf8', '#f472b6', '#34d399', '#fb923c']
        setAnchoredVwaps(prev => {
          if (prev.length >= 5) return prev  // max 5 anchors
          return [...prev, { anchorIdx: bi, color: AVWAP_COLORS[prev.length % AVWAP_COLORS.length] }]
        })
      }
      e.preventDefault()
      return
    }

    if (drawTool === 'trend') {
      const pos = svgCoords(e)
      if (!pos) return
      setDraftLine({ x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y })
      e.preventDefault()
      return
    }
    if (drawTool === 'hline' || drawTool === 'erase') {
      // onClick handles these; don't initiate a pan drag
      e.preventDefault()
      return
    }
    dragFracRef.current = 0
    setIsDragging(true)
    e.preventDefault()
  }

  function handleMouseUp(e) {
    if (drawTool === 'trend' && draftLine) {
      const pos = svgCoords(e)
      if (pos) {
        const dist = Math.hypot(pos.x - draftLine.x1, pos.y - draftLine.y1)
        if (dist > 10) {
          setDrawings(prev => ({
            ...prev,
            [curKey]: [...(prev[curKey] ?? []), {
              type: 'trend', x1: draftLine.x1, y1: draftLine.y1,
              x2: pos.x, y2: pos.y, color: '#60a5fa'
            }]
          }))
        }
      }
      setDraftLine(null)
      return
    }
    setIsDragging(false)
    dragFracRef.current = 0
    panAccRef.current   = 0
    if (panRafRef.current) { cancelAnimationFrame(panRafRef.current); panRafRef.current = null }
  }
  function handleMouseLeave() {
    setCrosshair(null)
    setIsDragging(false)
    setDraftLine(null)
    dragFracRef.current = 0
    panAccRef.current   = 0
    if (panRafRef.current) { cancelAnimationFrame(panRafRef.current); panRafRef.current = null }
  }

  // ── Zoom helpers ──────────────────────────────────────────────────────────
  const zoomIn    = () => setBarCount(p => Math.max(15, Math.round(p * 0.65)))
  const zoomOut   = () => setBarCount(p => Math.min(totalBars, Math.round(p * 1.5)))
  const zoomReset = () => { setBarCount(TF_DEFAULT_BARS[timeframe] ?? 80); setPanOffset(0) }
  const goLive    = () => setPanOffset(0)

  if (!closes?.length) return (
    <div className="pc-wrap pc-empty">Load a ticker to see the price chart.</div>
  )
  if (!d) return <div className="pc-wrap pc-empty">Not enough price bars to render chart.</div>

  const { h, l, v, ts, nb, e5, e15, e30, e65, e200, vwapArr, vwapSegments,
    xOf, yOf, bw, toPoints, toSegments, yTicks, xLabels, weekSeps, reversals, gapBands, smcData, isToday,
    volAvgPoints, ema5Crosses,
    volSpikes, prevDayH, prevDayL, vwapCrosses,
    goldDeathCrosses, trendState,
    preMarketSet, sessionOpens, rsiArr, atr14, pmHigh, pmLow,
    afterHoursSet, sessionCloses, ahHigh, ahLow,
    orderBlocks, rsiDivs, rsLinePoints, confluenceZones, anchoredVwapLines,
    compareSegments, compareDir, candleC, candleH, candleL, candleO } = d

  // High-confidence filter: show only patterns with ≥75% win rate by default
  const displayReversals = showAllPatterns ? reversals : reversals.filter(r => r.rate >= 75)
  const signalBarSet = new Set(displayReversals.map(r => r.barI))

  // Use real closes (not Heikin-Ashi) for the price label and day-change % so the chart
  // topbar matches the app header and trading platforms. HA prices (candleC/H/L/O) are only for drawing.
  const isIntraTf  = ['4H', '1H', '15M', '5M'].includes(timeframe)
  const endIdx     = d.s + nb
  const lastClose  = closes[endIdx - 1]    // real close of the last visible bar (for chart line position)
  // Topbar price always shows the most recent close in the dataset (not affected by scroll/pan)
  const topClose   = closes[closes.length - 1]
  // Weekly: change vs the prior week's close (stray same-week bars are merged at fetch — utils/weeklyBars.js)
  const topBase    = (isIntraTf && prevDayClose != null)
    ? prevDayClose
    : (closes.length >= 2 ? closes[closes.length - 2] : null)
  const chgLabel   = timeframe === 'W' ? 'Week chg' : 'Day chg'
  const chgTitle   = timeframe === 'W' ? "Change vs the prior week's close" : 'Change vs the prior session close'
  // After-hours: the day change stays the regular session's (4:00 PM close vs prior close);
  // the move since the close is shown separately as "AH ±x%", like a broker quote.
  const ahNow = (() => {
    if (!showAfterHours || !timestamps?.length || barSession(timestamps[timestamps.length - 1]) !== 'after') return null
    let k = timestamps.length - 1
    while (k >= 0 && barSession(timestamps[k]) === 'after') k--
    // Official close (daily bar) when it is for the same day; else the last regular intraday bar
    const ahDay = new Date(timestamps[timestamps.length - 1] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
    const regClose = sessionClose?.day === ahDay && sessionClose.close != null ? sessionClose.close : (k >= 0 ? closes[k] : null)
    return regClose ? { regClose, pct: (topClose - regClose) / regClose * 100 } : null
  })()
  const dayChange  = topBase ? (((ahNow ? ahNow.regClose : topClose) - topBase) / topBase * 100) : 0
  const priceColor = dayChange >= 0 ? '#00c77a' : '#ff4d4d'
  const lastCloseY = yOf(lastClose)
  const lastBarX   = xOf(nb - 1)

  const hov = crosshair && crosshair.bi >= 0 && crosshair.bi < nb ? (() => {
    const i  = crosshair.bi
    const ri = d.s + i   // index into the full (non-sliced) real OHLCV arrays
    // Show real OHLCV (not Heikin-Ashi) so hover prices match broker data
    const rO = opens[ri],  rH = highs[ri],  rL = lows[ri],  rC = closes[ri]
    const bull = rC >= rO
    const chg  = ri > 0 ? (rC - closes[ri - 1]) / closes[ri - 1] * 100 : 0
    return {
      i, o: rO, h: rH, l: rL, c: rC, v: v[i], ts: ts[i], bull, chg,
      e5:   e5[i]      ?? null,
      e15:  e15[i]     ?? null,
      e30:  e30[i]     ?? null,
      e65:  e65[i]     ?? null,
      e200: e200[i]    ?? null,
      vwap: vwapArr[i] ?? null,
      rsi:  rsiArr[i]  ?? null,
    }
  })() : null

  const crosshairPx = crosshair
    ? d.priceMin + (1 - (crosshair.sy - PT) / d.ph) * (d.priceMax - d.priceMin)
    : null

  const fibLines = fibKeyLevels(fibLevels)
    .filter(l => l.price > d.priceMin && l.price < d.priceMax)
    .map(l => ({ label: `Fib ${l.label}`, p: l.price, y: yOf(l.price) }))

  const { bos, choch, sweeps } = smcData ?? { bos: [], choch: [], sweeps: [] }
  const showSMC = ['4H', '1H', '15M', '5M'].includes(timeframe)
  const isLive   = panOffset === 0

  // ── Pullback zone, A+ confluence spots, open FVGs (logic in utils/chartSetups.js) ──
  const pbStart  = pullback ? pullback.extremeIdx - d.s : null   // window index of the swing extreme
  const pbZoneOn = !!(showDepth && pullback && isIntraTf && pbStart < nb
    && !['TRENDING', 'REVERSAL'].includes(pullback.type))
  const confluenceSpots = showSpots ? (() => {
    // Prior-day high/low only exist for bars of the current session
    let todayStart = Infinity
    if (isIntraTf && ts[nb - 1]) {
      const dk = t => new Date(t * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
      const last = dk(ts[nb - 1])
      todayStart = nb - 1
      while (todayStart > 0 && ts[todayStart - 1] && dk(ts[todayStart - 1]) === last) todayStart--
    }
    const levels = []
    if (prevDayH != null) levels.push({ p: prevDayH, name: 'Prior-day high', fromI: todayStart - 1 })
    if (prevDayL != null) levels.push({ p: prevDayL, name: 'Prior-day low',  fromI: todayStart - 1 })
    return findConfluenceSpots({
      h, l, c: d.c, reversals: displayReversals, e15, e30, e65, vwap: vwapArr,
      fibLevels: pullback ? [['38.2%', pullback.fib.ret382], ['50%', pullback.fib.ret500], ['61.8%', pullback.fib.ret618]]
        .map(([label, price]) => ({ label, price })) : [],
      fibFromIdx: pbStart ?? Infinity,
      zones: orderBlocks.map(ob => ({ kind: ob.kind, top: ob.top, bot: ob.bot, name: 'Order block', fromI: ob.i + 2 })),
      levels, atr: atr14,
    }).slice(-4)
  })() : []
  // ── Major buy / sell zones ───────────────────────────────────────────────────
  // Zone 1 / Zone 2 targets come from the W / D / 4H / 1H map (App) and are the same on every chart.
  // This timeframe's own zones are drawn faintly, only where no target zone already sits.
  const ZONE_COL  = { sell: '#fb7185', buy: '#2dd4bf' }
  const ZONE_FILL = { sell: '#1a0509', buy: '#02130f' }
  const zoneX0 = t => {   // x of the zone's base candle, or the left edge when it is older than the view
    if (t == null || !ts.length || t <= ts[0]) return PL
    let lo = 0, hi = nb - 1
    while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] >= t) hi = m; else lo = m + 1 }
    return Math.max(PL, xOf(lo) - bw / 2)
  }
  const targetZones = showZones && zoneMap
    ? [...zoneMap.up, ...zoneMap.down].map(z => ({
        ...z, col: ZONE_COL[z.kind], label: zoneLabel(z), edgePx: z.kind === 'sell' ? z.bot : z.top,
        vis: z.top > d.priceMin && z.bot < d.priceMax, x0: zoneX0(z.t),
      }))
    : []
  const ownZonesVis = (() => {
    if (!showZones) return []
    const px = closes[closes.length - 1]
    const free = ownZones.filter(z => z.top > d.priceMin && z.bot < d.priceMax
      && !targetZones.some(t => t.bot < z.top && z.bot < t.top))
    const near = kind => free.filter(z => z.kind === kind)
      .sort((a, b) => Math.abs((a.top + a.bot) / 2 - px) - Math.abs((b.top + b.bot) / 2 - px)).slice(0, 2)
    return [...near('sell'), ...near('buy')]
  })()

  // OHLCV display — uses hovered bar when crosshair is active, otherwise the last visible bar
  const dispO    = hov ? hov.o : opens[endIdx - 1]
  const dispH    = hov ? hov.h : highs[endIdx - 1]
  const dispL    = hov ? hov.l : lows[endIdx - 1]
  const dispC    = hov ? hov.c : closes[endIdx - 1]
  const dispV    = hov ? hov.v : d.v[nb - 1]
  const dispBull = dispC >= dispO
  const dispChg  = hov ? hov.chg : dayChange
  const dispTs   = hov ? hov.ts : ts[nb - 1]
  const dispTimeLabel = dispTs
    ? (() => {
        const dt = new Date(dispTs * 1000)
        return isIntraTf
          ? dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
          : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit', timeZone: 'America/New_York' })
      })()
    : null

  // ── Label collision guard ─────────────────────────────────────────────────────
  // Registers all horizontal price-level labels in priority order.
  // Lower-priority labels whose Y falls within 9px of a claimed slot are suppressed
  // (the line still renders; only the text pill is hidden).
  const labelGuard = (() => {
    const GAP = 9
    const claimed = []
    const tryAdd = y => {
      if (y < PT || y > PH) return false
      if (claimed.some(cy => Math.abs(cy - y) < GAP)) return false
      claimed.push(y)
      return true
    }
    // P1 — ORB (intraday anchor — always wins)
    if (orbHigh != null) tryAdd(yOf(orbHigh))
    if (orbLow  != null) tryAdd(yOf(orbLow))
    // P2 — Swing targets
    swingTargets?.forEach(p => { if (p != null) tryAdd(yOf(p)) })
    // P3 — GEX options levels
    ;[gammaFlip, callWall, putWall, maxPain].forEach(p => { if (p != null) tryAdd(yOf(p)) })
    // P4 — Prior-day / pre-market levels
    ;[prevDayH, prevDayL, pmHigh, pmLow, ahHigh, ahLow].forEach(p => { if (p != null) tryAdd(yOf(p)) })
    // P6 — Fibonacci retracements
    fibLines.forEach(f => tryAdd(f.y))
    // P7 — Confluence zone markers
    confluenceZones.forEach(z => tryAdd(z.y))
    // P8 — Gap band labels (lowest priority — informational only)
    gapBands.forEach(g => tryAdd((g.y1 + g.y2) / 2))
    const claimedSet = new Set(claimed.map(y => (+y).toFixed(1)))
    return y => claimedSet.has((+y).toFixed(1))
  })()

  // ── Right-edge label lane ─────────────────────────────────────────────────────
  // ORH/ORL, T1–T5, PDH/PDL, PMH/PML and NEXT WALL pills share one column at the right edge.
  // Lines stay at their true price; only the pills are spread apart so they never stack.
  // A short leader connects a nudged pill back to its line.
  const nextWall = (() => {
    if (!volumeProfile?.profile?.length) return null
    const curPx = closes[closes.length - 1] ?? 0
    const refPx = orbHigh != null ? Math.max(orbHigh, curPx) : curPx
    if (refPx <= 0) return null
    const wall = volumeProfile.profile.find(p => p.isHVN && p.price > refPx)   // lowest HVN above
    if (!wall) return null
    const y = yOf(wall.price)
    return y < PT + 2 || y > PH - 2 ? null : { price: wall.price, y }
  })()
  // ── Price targets, grouped ────────────────────────────────────────────────────
  // Targets closer than TGT_MERGE_PX on screen share one line + one pill ("T1–T3 $a–b").
  // Targets beyond the visible range are listed in one edge pill (▲ above / ▼ below).
  const TGT_COLORS = ['#10b981', '#34d399', '#6ee7b7', '#a7f3d0', '#86efac']
  const TGT_MERGE_PX = 10
  const targetInfo = (() => {
    const all = (swingTargets ?? []).slice(0, 5)
      .map((px, idx) => ({ px, idx }))
      .filter(t => t.px != null && isFinite(t.px))
    const vis = all.filter(t => t.px > d.priceMin && t.px < d.priceMax)
      .map(t => ({ ...t, y: yOf(t.px) }))
      .sort((a, b) => a.y - b.y)
    const groups = []
    vis.forEach(t => {
      const g = groups[groups.length - 1]
      if (g && t.y - g.items[g.items.length - 1].y < TGT_MERGE_PX) g.items.push(t)
      else groups.push({ items: [t] })
    })
    const label = items => {
      const byIdx = [...items].sort((a, b) => a.idx - b.idx)
      const first = byIdx[0], last = byIdx[byIdx.length - 1]
      if (byIdx.length === 1) return `T${first.idx + 1}  $${fmtPx(first.px)}`
      const lo = Math.min(...byIdx.map(t => t.px)), hi = Math.max(...byIdx.map(t => t.px))
      const names = byIdx.length === 2 ? `T${first.idx + 1}·T${last.idx + 1}` : `T${first.idx + 1}–T${last.idx + 1}`
      return `${names}  $${fmtPx(lo)}–${fmtPx(hi)}`
    }
    const tip = items => [...items].sort((a, b) => a.idx - b.idx).map(t => `T${t.idx + 1}  $${fmtPx(t.px)}`).join('\n')
    const out = groups.map(g => {
      const lead = g.items.reduce((m, t) => (t.idx < m.idx ? t : m), g.items[0])   // lowest T number leads
      return { ...g, lead, y: lead.y, yTop: g.items[0].y, yBot: g.items[g.items.length - 1].y,
        text: label(g.items), tip: tip(g.items), col: TGT_COLORS[lead.idx] }
    })
    const above = all.filter(t => t.px >= d.priceMax), below = all.filter(t => t.px <= d.priceMin)
    const edge = (items, dir) => items.length ? { items, dir, text: `${dir === 'up' ? '▲' : '▼'} ${label(items)}`, tip: tip(items), col: TGT_COLORS[Math.min(...items.map(t => t.idx))] } : null
    return { groups: out, above: edge(above, 'up'), below: edge(below, 'down') }
  })()
  // ── Level tags on the price axis ─────────────────────────────────────────────
  // Targets, zones, walls, PDH/PDL, ORH/ORL, PMH/PML and options levels no longer draw full-width
  // lines + pills over the candles. The chart keeps a short stub right of the last candle and the
  // label sits on the price axis at that price, stacked around the live price tag.
  // prio: lower = more important. When the axis runs out of room the least important go first.
  const railLevels = (() => {
    const out = []
    const inRange = px => px != null && isFinite(px) && px > d.priceMin && px < d.priceMax
    const add = (key, px, label, col, prio, extra = {}) => {
      if (inRange(px)) out.push({ key, px, y: yOf(px), label, val: fmtPx(px), col, prio, ...extra })
    }
    const edge = (key, up, label, px, col, prio, extra = {}) =>
      out.push({ key, px, y: up ? PT : PH, edge: up ? 'up' : 'down', label: `${up ? '▲' : '▼'} ${label}`, val: fmtPx(px), col, prio, ...extra })
    // ORH / ORL keep their full-width lines (entry trigger) — only the label moves
    add('orh', orbHigh, 'ORH', '#f59e0b', 1, { stub: false })
    add('orl', orbLow,  'ORL', '#f59e0b', 1, { stub: false })
    targetZones.forEach(z => {
      const sell = z.kind === 'sell', prio = z.rank === 1 ? 1 : 4
      const name = `${sell ? 'SELL' : 'BUY'} Z${z.rank}`
      const tip  = `${z.label} (${tfTag(z)})\n$${fmtPx(z.bot)} – $${fmtPx(z.top)}${z.inside ? '\nPrice is inside this zone now' : ''}`
      const extra = { tip, stub: false }   // the zone band already marks the level
      if (inRange(z.edgePx)) add(`z-${z.id}`, z.edgePx, z.inside ? `IN ${name}` : name, z.col, prio, { ...extra, val: z.inside ? '' : fmtPx(z.edgePx) })
      else edge(`z-${z.id}`, sell, name, z.edgePx, z.col, prio, extra)
    })
    const tName = items => {
      const s2 = [...items].sort((a, b) => a.idx - b.idx), f = s2[0].idx + 1, l = s2[s2.length - 1].idx + 1
      return s2.length === 1 ? `T${f}` : s2.length === 2 ? `T${f}·T${l}` : `T${f}–T${l}`
    }
    targetInfo.groups.forEach(g => add(`t${g.lead.idx}`, g.lead.px, tName(g.items), g.col, g.lead.idx === 0 ? 2 : 4,
      { tip: g.tip, stubYs: g.items.map(t => t.y) }))
    if (targetInfo.above) edge('t-up', true,  tName(targetInfo.above.items), Math.min(...targetInfo.above.items.map(t => t.px)), targetInfo.above.col, 4, { tip: targetInfo.above.tip })
    if (targetInfo.below) edge('t-dn', false, tName(targetInfo.below.items), Math.max(...targetInfo.below.items.map(t => t.px)), targetInfo.below.col, 4, { tip: targetInfo.below.tip })
    add('pdh', prevDayH, 'PDH', '#f97316', 2)
    add('pdl', prevDayL, 'PDL', '#38bdf8', 2)
    if (nextWall) add('wall', nextWall.price, 'WALL', '#22a6c4', 4, { tip: 'Next high-volume node above price' })
    add('gflip', gammaFlip, 'γ FLIP',  '#f59e0b', 5, { tip: 'Gamma flip (options)' })
    add('cwall', callWall,  'C WALL',  '#ef4444', 5, { tip: 'Call wall (options)' })
    add('pwall', putWall,   'P WALL',  '#10b981', 5, { tip: 'Put wall (options)' })
    add('mpain', maxPain,   'MAX PAIN', '#a855f7', 5, { tip: 'Max pain (options)' })
    if (showPreMarket) {
      add('pmh', pmHigh, 'PMH', '#60a5fa', 4, { tip: 'Pre-market high (latest session)' })
      add('pml', pmLow,  'PML', '#93c5fd', 4, { tip: 'Pre-market low (latest session)' })
    }
    if (showAfterHours) {
      add('ahh', ahHigh, 'AHH', '#a78bfa', 4, { tip: 'After-hours high (latest session)' })
      add('ahl', ahLow,  'AHL', '#c4b5fd', 4, { tip: 'After-hours low (latest session)' })
    }
    return out
  })()
  // Stubs start just right of the last candle (in the empty space before the axis)
  const stubX0 = Math.min(AX_X - 18, isLive ? xOf(nb - 1) + bw / 2 + 4 : AX_X - 30)
  const laneLeft = AX_X - 4   // in-chart pills clamp before the axis

  return (
    <div className="pc-wrap" style={{ position: 'relative' }}>

      {/* ── Chart Playbook — your top-down routine for this timeframe ── */}
      <ChartPlaybook
        timeframe={timeframe}
        closes={closes}
        highs={highs}
        lows={lows}
        opens={opens}
        volumes={volumes}
        bos={bos}
        choch={choch}
        reversals={reversals}
        zoneMap={zoneMap}
      />

      {/* ── Command Bar ── single row replacing topbar + OHLCV */}
      <div className="pc-topbar" style={{ padding: '6px 12px', minHeight: 38, gap: 6, rowGap: 6, flexWrap: 'wrap' }}>
        <span className="pc-title">
          {title || 'Chart'}{' '}
          <span className="pc-tf-badge">{timeframe}</span>
          {showPreMarket && preMarketSet?.has(nb - 1) && (
            <span style={{ fontSize: 9, fontWeight: 800, color: '#3b82f6', background: '#0a1e36',
              border: '1px solid #1e3a5f', borderRadius: 3, padding: '1px 4px', marginLeft: 4,
              letterSpacing: '0.4px', verticalAlign: 'middle' }}>PRE</span>
          )}
          {ahNow && (
            <span style={{ fontSize: 9, fontWeight: 800, color: '#a78bfa', background: '#160d2e',
              border: '1px solid #3b2a6b', borderRadius: 3, padding: '1px 4px', marginLeft: 4,
              letterSpacing: '0.4px', verticalAlign: 'middle' }}>AFTER HOURS</span>
          )}
        </span>

        <span className="pc-price" style={{ color: priceColor }}>${fmtPx(topClose)}</span>
        <span className={`pc-chg${dayChange >= 0 ? ' pc-green' : ' pc-red'}`}
          title={showPreMarket && preMarketSet?.has(nb - 1)
            ? 'Pre-market change vs prior session close'
            : chgTitle}>
          {dayChange >= 0 ? '+' : ''}{dayChange.toFixed(2)}%
        </span>
        {ahNow && (
          <span title={`After-hours move since the $${fmtPx(ahNow.regClose)} close`} style={{
            fontSize: 11, fontWeight: 800, fontFamily: 'monospace', borderRadius: 4, padding: '1px 6px',
            color: ahNow.pct >= 0 ? '#00c77a' : '#ff4d4d', background: '#120a24', border: '1px solid #3b2a6b',
          }}>
            <span style={{ color: '#a78bfa', marginRight: 4 }}>AH</span>{ahNow.pct >= 0 ? '+' : ''}{ahNow.pct.toFixed(2)}%
          </span>
        )}

        {/* Trend verdict — EMA alignment strength + golden/death cross (moved up from the chart corner) */}
        <div title={`EMA stack alignment: ${trendState.alignScore} of 4 pairs in bullish order (8>15, 15>30, 30>65, 65>200)`}
          style={{
          display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
          padding: '3px 9px', borderRadius: 5,
          background: `${trendState.col}1a`, border: `1px solid ${trendState.col}55`,
          boxShadow: `0 0 10px ${trendState.col}22`,
        }}>
          <span style={{ fontSize: 11, fontWeight: 900, color: trendState.col, letterSpacing: '0.4px' }}>
            {trendState.label}
          </span>
          <span style={{ display: 'inline-flex', gap: 2 }} aria-label={`${trendState.alignScore} of 4`}>
            {[0, 1, 2, 3].map(n => (
              <span key={n} style={{ width: 6, height: 6, borderRadius: 1.5,
                background: n < trendState.alignScore ? trendState.col : '#1e3456' }} />
            ))}
          </span>
          {trendState.hasCross && (
            <>
              <span style={{ color: '#1a3050', fontSize: 8 }}>·</span>
              <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.2px',
                color: trendState.isGolden ? '#facc15' : '#f87171' }}
                title="EMA 65 vs EMA 200">
                {trendState.isGolden ? '★ GOLDEN' : '✖ DEATH'}
              </span>
            </>
          )}
          {verdict && (() => {
            const regCol = verdict === 'FAVORABLE' || verdict === 'LEANING BULLISH' ? '#10b981'
              : verdict === 'HOSTILE' || verdict === 'BEARISH' ? '#ef4444'
              : verdict === 'HIGH VIX' ? '#f59e0b' : '#60a5fa'
            return (
              <>
                <span style={{ color: '#1a3050', fontSize: 8 }}>·</span>
                <span style={{ fontSize: 9, color: regCol, fontWeight: 700 }}>{verdict}</span>
              </>
            )
          })()}
          {vixData?.vix != null && (
            <>
              <span style={{ color: '#1a3050', fontSize: 8 }}>·</span>
              <span style={{ fontSize: 9, fontWeight: 700,
                color: vixData.vix > 25 ? '#ef4444' : vixData.vix < 18 ? '#10b981' : '#f59e0b' }}>
                VIX {vixData.vix.toFixed(1)}
              </span>
            </>
          )}
        </div>

        {/* Right cluster: compact OHLCV + ⚙ + PRO + zoom */}
        <div className="pc-topbar-right" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: 6 }}>
          {/* OHLC readout — labelled cells; follows the crosshair (real OHLC, not Heikin-Ashi) */}
          <div className={`pc-ohlc${hov ? ' pc-ohlc-hov' : ''}`}
            title={hov ? 'Bar under the cursor (real prices)' : 'Latest bar (real prices)'}>
            {dispTimeLabel && (
              <div className="pc-ohlc-cell">
                <span className="pc-ohlc-lbl">{hov ? 'Cursor' : isIntraTf ? 'Bar' : 'Date'}</span>
                <span className="pc-ohlc-val pc-ohlc-time">{dispTimeLabel}</span>
              </div>
            )}
            {[
              ['Open',  dispO, '#dbe6f5'],
              ['High',  dispH, '#34d399'],
              ['Low',   dispL, '#f87171'],
              ['Close', dispC, dispBull ? '#34d399' : '#f87171'],
            ].map(([lbl, v, col]) => (
              <div key={lbl} className="pc-ohlc-cell">
                <span className="pc-ohlc-lbl">{lbl}</span>
                <span className="pc-ohlc-val" style={{ color: col }}>{v != null ? fmtPx(v) : '—'}</span>
              </div>
            ))}
            <div className="pc-ohlc-cell">
              <span className="pc-ohlc-lbl">Vol</span>
              <span className="pc-ohlc-val" style={{ color: '#a5b4cf' }}>{fmtVol(dispV)}</span>
            </div>
            <div className={`pc-ohlc-chg ${dispChg >= 0 ? 'up' : 'dn'}`}
              title={hov ? 'Change vs the previous bar' : chgTitle}>
              <span className="pc-ohlc-lbl">{hov ? 'Bar chg' : chgLabel}</span>
              <span className="pc-ohlc-val">{dispChg >= 0 ? '▲ +' : '▼ '}{dispChg.toFixed(2)}%</span>
            </div>
          </div>

          <div ref={toolsRef} style={{ position: 'relative', display: 'flex' }}>
          <button title={showTools ? 'Close tools panel' : 'Tools & overlays'}
            onClick={() => setShowTools(v => !v)}
            style={{
              background: showTools ? '#0e1e36' : 'transparent',
              border: `1px solid ${showTools ? '#3b82f6' : '#1e2d45'}`,
              color: showTools ? '#60a5fa' : '#3a5a7a',
              borderRadius: 4, padding: '2px 8px', fontSize: 12, cursor: 'pointer', fontWeight: 700,
            }}>⚙</button>
          {/* ── Floating Tools Panel — shown when ⚙ is active ── */}
          {showTools && (
            <div style={{
              position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 200,
              background: '#020c18', border: '1px solid #1e3a5f', borderRadius: 6,
              padding: '8px 10px', display: 'flex', flexWrap: 'wrap', gap: 5,
              minWidth: 200, maxWidth: 340, boxShadow: '0 8px 24px rgba(0,0,0,0.7)',
            }}>
              <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                <span style={{ fontSize: 9, fontWeight: 800, color: '#3a5a7a', letterSpacing: '0.6px' }}>CHART TOOLS</span>
                <button title="Close (Esc)" aria-label="Close chart tools" onClick={() => setShowTools(false)} style={{
                  background: 'transparent', border: '1px solid #1e2d45', color: '#8ab0cc',
                  borderRadius: 4, padding: '0 7px', fontSize: 12, lineHeight: 1.5, cursor: 'pointer', fontWeight: 700,
                }}>✕</button>
              </div>
              {[
                { id: 'hline', icon: '—', tip: 'Horizontal line — click chart to place' },
                { id: 'trend', icon: '╱', tip: 'Trendline — click + drag' },
                { id: 'erase', icon: '✕', tip: 'Eraser — click a line to delete' },
              ].map(t => (
                <button key={t.id} title={t.tip}
                  onClick={() => setDrawTool(prev => prev === t.id ? 'none' : t.id)}
                  style={{
                    background: drawTool === t.id ? '#1e3a5f' : 'transparent',
                    border: `1px solid ${drawTool === t.id ? '#3b82f6' : '#1e2d45'}`,
                    color: drawTool === t.id ? '#60a5fa' : '#3a5a7a',
                    borderRadius: 4, padding: '2px 8px', fontSize: 13,
                    cursor: 'pointer', fontWeight: 700, lineHeight: 1.4,
                  }}>{t.icon}</button>
              ))}
              <span style={{ width: '100%', height: 1, background: '#0e1e30', margin: '2px 0' }} />
              <button title={`Toggle entry EMAs (${FAST_EMA} · 15 · 30)`} onClick={() => setShowEntryEmas(v => !v)} style={{
                background: showEntryEmas ? '#0c1e10' : 'transparent',
                border: `1px solid ${showEntryEmas ? '#10b981' : '#1e2d45'}`,
                color: showEntryEmas ? '#10b981' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>E-Fast</button>
              <button title="Toggle trend EMAs (65 · 200)" onClick={() => setShowTrendEmas(v => !v)} style={{
                background: showTrendEmas ? '#12100a' : 'transparent',
                border: `1px solid ${showTrendEmas ? '#eab308' : '#1e2d45'}`,
                color: showTrendEmas ? '#eab308' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>E-Trend</button>
              {fibLines.length > 0 && (
                <button title="Toggle Fibonacci levels" onClick={() => setShowFib(v => !v)} style={{
                  background: showFib ? '#110e00' : 'transparent',
                  border: `1px solid ${showFib ? '#c8a830' : '#1e2d45'}`,
                  color: showFib ? '#c8a830' : '#3a5a7a',
                  borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
                }}>Fib</button>
              )}
              <button title="Toggle RSI sub-panel" onClick={() => {
                setShowRSI(v => {
                  if (v) userClosedRSI.current = true
                  else   userClosedRSI.current = false
                  return !v
                })
              }} style={{
                background: showRSI ? '#060d1a' : 'transparent',
                border: `1px solid ${showRSI ? '#60a5fa' : '#1e2d45'}`,
                color: showRSI ? '#60a5fa' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>RSI</button>
              <button title="Toggle MACD sub-panel (12·26·9)" onClick={() => setShowMACD(v => !v)} style={{
                background: showMACD ? '#04101a' : 'transparent',
                border: `1px solid ${showMACD ? '#38bdf8' : '#1e2d45'}`,
                color: showMACD ? '#38bdf8' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>MACD</button>
              <button title={useHA ? 'Heikin-Ashi active — click for OHLC' : 'OHLC active — click for Heikin-Ashi'}
                onClick={() => setUseHA(v => !v)} style={{
                  background: useHA ? '#0a0a1e' : 'transparent',
                  border: `1px solid ${useHA ? '#6366f1' : '#1e2d45'}`,
                  color: useHA ? '#818cf8' : '#3a5a7a',
                  borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
                }}>HA</button>
              {spyCloses?.length > 0 && (
                <button title="Relative Strength vs SPY" onClick={() => setShowRS(v => !v)} style={{
                  background: showRS ? '#0e1205' : 'transparent',
                  border: `1px solid ${showRS ? '#84cc16' : '#1e2d45'}`,
                  color: showRS ? '#a3e635' : '#3a5a7a',
                  borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
                }}>RS</button>
              )}
              {anchoredVwaps.length > 0 && (
                <button title="Clear anchored VWAPs" onClick={() => setAnchoredVwaps([])} style={{
                  background: 'transparent', border: '1px solid #1e2d45', color: '#a78bfa',
                  borderRadius: 4, padding: '2px 8px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
                }}>A-VWAP ✕</button>
              )}
              <button title={showAllPatterns ? 'All patterns — click for ★ only' : 'High-confidence (≥75%) — click for all'}
                onClick={() => setShowAllPatterns(v => !v)} style={{
                  background: showAllPatterns ? '#0e0e1a' : 'transparent',
                  border: `1px solid ${showAllPatterns ? '#a78bfa' : '#1e2d45'}`,
                  color: showAllPatterns ? '#a78bfa' : '#3a5a7a',
                  borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
                }}>Pats {showAllPatterns ? 'All' : '★'}</button>
              <span style={{ width: '100%', height: 1, background: '#0e1e30', margin: '2px 0' }} />
              <button title="SMC liquidity sweeps (on/off)" onClick={() => setShowSweeps(v => !v)} style={{
                background: showSweeps ? '#100e1a' : 'transparent',
                border: `1px solid ${showSweeps ? '#a78bfa' : '#1e2d45'}`,
                color: showSweeps ? '#a78bfa' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>Sweeps</button>
              <button title="SMC order blocks (on/off)" onClick={() => setShowOBs(v => !v)} style={{
                background: showOBs ? '#0a1118' : 'transparent',
                border: `1px solid ${showOBs ? '#22d3ee' : '#1e2d45'}`,
                color: showOBs ? '#22d3ee' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>Blks</button>
              <span style={{ width: '100%', height: 1, background: '#0e1e30', margin: '2px 0' }} />
              <button title="Pullback depth strip + 38.2–50% entry zone (on/off)" onClick={() => setShowDepth(v => !v)} style={{
                background: showDepth ? '#04140c' : 'transparent',
                border: `1px solid ${showDepth ? '#34d399' : '#1e2d45'}`,
                color: showDepth ? '#34d399' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>Depth</button>
              <button title="A+ confluence spots: reversal candle at stacked Fib / EMA / zone, with the trend (on/off)" onClick={() => setShowSpots(v => !v)} style={{
                background: showSpots ? '#140f02' : 'transparent',
                border: `1px solid ${showSpots ? '#fbbf24' : '#1e2d45'}`,
                color: showSpots ? '#fbbf24' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>A+</button>
              <button title="Major buy / sell zones — Zone 1 / Zone 2 from W·D·4H·1H plus this timeframe's own zones (on/off)" onClick={() => setShowZones(v => !v)} style={{
                background: showZones ? '#03130f' : 'transparent',
                border: `1px solid ${showZones ? '#2dd4bf' : '#1e2d45'}`,
                color: showZones ? '#2dd4bf' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>Zones</button>
              <button title="Power candles — the big pushes (body ≥ 1.2× ATR, or ≥ 0.7× ATR on heavy volume) are filled and glow (on/off)" onClick={() => setShowPower(v => !v)} style={{
                background: showPower ? '#03140c' : 'transparent',
                border: `1px solid ${showPower ? '#00ffa3' : '#1e2d45'}`,
                color: showPower ? '#00ffa3' : '#3a5a7a',
                borderRadius: 4, padding: '2px 9px', fontSize: 11, cursor: 'pointer', fontWeight: 800,
              }}>Power</button>
              {curLines.length > 0 && (
                <button onClick={() => setDrawings(prev => ({ ...prev, [curKey]: [] }))} style={{
                  background: 'transparent', border: '1px solid #1e2d45', color: '#3a5a7a',
                  borderRadius: 4, padding: '2px 8px', fontSize: 11, cursor: 'pointer',
                }}>Clear Lines</button>
              )}
              {drawTool !== 'none' && (
                <div style={{ width: '100%', fontSize: 9, color: '#3a5a7a', paddingTop: 3 }}>
                  {drawTool === 'hline' ? 'Click chart to place line' :
                   drawTool === 'trend' ? 'Click + drag to draw trendline' : 'Click line to erase'}
                </div>
              )}
            </div>
          )}

          </div>


          <div className="pc-zoom-ctrl" style={{ marginLeft: 0 }}>
            {!isLive && (
              <button className="pc-zbtn pc-zbtn-live" onClick={goLive}
                title="Jump to most recent bars">LIVE →</button>
            )}
            <button className="pc-zbtn" onClick={zoomIn}  title="Zoom in (or scroll up)">+</button>
            <span className="pc-zcnt">{nb}{timeframe === 'W' ? 'w' : timeframe === 'D' ? 'd' : timeframe === '4H' || timeframe === '1H' ? 'h' : 'm'}</span>
            <button className="pc-zbtn" onClick={zoomOut} title="Zoom out (or scroll down)">−</button>
            <button className="pc-zbtn pc-zbtn-reset" onClick={zoomReset} title="Reset to default view">⟳</button>
          </div>
        </div>
      </div>

      {/* ── EMA legend — which line is which (colours match the chart lines) ── */}
      <div className="pc-emas">
        {[
          { p: FAST_EMA, arr: e5,   col: '#f472b6', on: showEntryEmas, role: 'entry / exit trigger' },
          { p: 15,       arr: e15,  col: '#84cc16', on: showEntryEmas, role: 'momentum · trend slope' },
          { p: 30,       arr: e30,  col: '#06b6d4', on: showEntryEmas, role: 'midfield · final decision' },
          { p: 65,       arr: e65,  col: '#a855f7', on: showTrendEmas, role: 'trend strength' },
          { p: 200,      arr: e200, col: '#eab308', on: showTrendEmas, role: 'outer ring' },
        ].map(({ p, arr, col, on, role }) => {
          const hovVal = hov ? { [FAST_EMA]: hov.e5, 15: hov.e15, 30: hov.e30, 65: hov.e65, 200: hov.e200 }[p] : undefined
          const val = hov ? hovVal : arr?.[nb - 1]
          const shown = on && !hiddenEmas.has(p)
          const ok    = val != null && isFinite(val) && val > 0
          // Where price (the close shown in the OHLC readout) sits versus this EMA
          const dist  = ok && dispC != null ? (dispC - val) / val * 100 : null
          const above = dist != null && dist >= 0
          return (
            <span key={p} role="button" tabIndex={0} className={`pc-ema-chip${shown ? '' : ' off'}`}
              onClick={() => toggleEma(p)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleEma(p) } }}
              title={`EMA ${p} — ${role}${dist != null ? `\nPrice is ${Math.abs(dist).toFixed(2)}% ${above ? 'above' : 'below'} it` : ''}${!on ? '\n(group hidden — turn on in ⚙)' : shown ? '\nClick to hide' : '\nClick to show'}`}
              style={{ background: `${col}12`, borderColor: `${col}40` }}>
              <span className="pc-ema-swatch" style={{ background: col, boxShadow: `0 0 6px ${col}80` }} />
              <span className="pc-ema-name">
                <span className="pc-ema-tag" style={{ color: col }}>EMA {p}</span>
                {emaNames?.[p] && <span className="pc-ema-nick">{emaNames[p]}</span>}
              </span>
              <span className="pc-ema-val">{ok ? fmtTag(val) : '—'}</span>
              {dist != null && (
                <span className={`pc-ema-dist ${above ? 'up' : 'dn'}`}>
                  {above ? '▲' : '▼'} {Math.abs(dist).toFixed(2)}%
                </span>
              )}
            </span>
          )
        })}
        <span className="pc-emas-note">{hov ? 'at cursor · ▲▼ = price vs EMA' : '▲▼ = price vs EMA'}</span>
      </div>

      {/* ── Pullback depth strip — how deep is the pullback on THIS timeframe ── */}
      {showDepth && pullback && (() => {
        const pb   = pullback
        const up   = pb.isUptrend
        const pct  = pb.retracePct
        const pctTxt = pct <= 0 ? '0%' : pct > 100 ? '100%+' : `${Math.round(pct)}%`
        const emaTxt = pb.emaSupport
          ? `${up ? 'holding above' : 'holding below'} EMA ${pb.emaSupport}`
          : `${up ? 'below' : 'back above'} EMA 65 — trend weakening`
        const BANDS = [[0, 23.6, '#10b981'], [23.6, 38.2, '#34d399'], [38.2, 50, '#a3e635'],
          [50, 61.8, '#f59e0b'], [61.8, 78.6, '#f97316'], [78.6, 100, '#ef4444']]
        const mark = Math.max(0, Math.min(100, pct))
        return (
          <div className="pc-depth" title={pb.description}>
            <span className="pc-depth-lbl">PULLBACK</span>
            <span className="pc-depth-meter" aria-hidden="true">
              {BANDS.map(([a, b, col]) => (
                <span key={a} style={{ left: `${a}%`, width: `${b - a}%`, background: col }} />
              ))}
              <i style={{ left: `${mark}%` }} />
            </span>
            <span className="pc-depth-pct" style={{ color: pb.color }}>{pctTxt}</span>
            <span className="pc-depth-sub">retraced</span>
            <span className="pc-depth-type" style={{ color: pb.color }}>{pb.label}</span>
            <span className="pc-depth-dot">·</span>
            <span className="pc-depth-ema">{emaTxt}</span>
            <span className="pc-depth-act" style={{ color: pb.actionColor, borderColor: `${pb.actionColor}55` }}>{pb.actionLabel}</span>
            <span className="pc-depth-swing">
              last swing {up ? 'up' : 'down'} ${fmtPx(up ? pb.trough : pb.peak)} → ${fmtPx(up ? pb.peak : pb.trough)}
            </span>
          </div>
        )
      })()}

      {/* ── Insight banner — surfaces key signals automatically ── */}
      {d?.rsiDivs?.length > 0 && (() => {
        const latest = d.rsiDivs[d.rsiDivs.length - 1]
        const isBull = latest.kind === 'bull'
        const col    = isBull ? '#10b981' : '#ef4444'
        const bg     = isBull ? '#030f09' : '#0f0303'
        return (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '4px 12px', background: bg,
            borderBottom: `1px solid ${col}22`,
          }}>
            <span style={{
              fontSize: 8, fontWeight: 900, color: col,
              letterSpacing: '0.5px', opacity: 0.9,
            }}>
              {isBull ? '↑ RSI BULL DIVERGENCE' : '↓ RSI BEAR DIVERGENCE'}
            </span>
            <span style={{ fontSize: 7.5, color: '#2a4060', fontWeight: 600 }}>
              {isBull
                ? 'Price made a lower low — RSI made a higher low. Potential reversal upward.'
                : 'Price made a higher high — RSI made a lower high. Potential reversal downward.'}
            </span>
            <span style={{
              marginLeft: 'auto', fontSize: 7.5, color: col, fontWeight: 700, opacity: 0.7,
              cursor: 'pointer', padding: '1px 5px',
            }}
              onClick={() => { userClosedRSI.current = true; setShowRSI(false) }}
              title="Dismiss"
            >✕</span>
          </div>
        )
      })()}

      {/* ── SVG chart ── */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VW} ${TOTAL_H}`}
        className="pc-svg"
        style={{ cursor: isDragging ? 'grabbing' : 'crosshair', userSelect: 'none' }}
        onClick={handleChartClick}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
      >
        <defs>
          <clipPath id={priceClipId}>
            <rect x={PL} y={PT} width={VW - PL - PR} height={PH - PT} />
          </clipPath>
          {/* Deep-space sky: faint indigo nebula glow fading to near-black edges */}
          <radialGradient id={`${priceClipId}-sky`} cx="58%" cy="38%" r="75%">
            <stop offset="0%"   stopColor="#0d1433" />
            <stop offset="45%"  stopColor="#070b1f" />
            <stop offset="100%" stopColor="#020309" />
          </radialGradient>
          <filter id={`${priceClipId}-pglow`} x="-100%" y="-50%" width="300%" height="200%">
            <feGaussianBlur stdDeviation="2.2" />
          </filter>
          <radialGradient id={`${priceClipId}-neb`} cx="22%" cy="78%" r="40%">
            <stop offset="0%"   stopColor="#1b0f3a" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#1b0f3a" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Price area background — space sky + nebula + dim static starfield (sits under everything) */}
        <rect x={PL} y={PT} width={VW - PL - PR} height={PH - PT} fill={`url(#${priceClipId}-sky)`} rx="2" />
        <rect x={PL} y={PT} width={VW - PL - PR} height={PH - PT} fill={`url(#${priceClipId}-neb)`} rx="2" />
        <g pointerEvents="none">
          {STARFIELD.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={s.c} opacity={s.o} />
          ))}
        </g>

        {/* HA mode badge — top-left of chart, confirms candle type */}
        {useHA && (
          <g pointerEvents="none">
            <rect x={PL + 4} y={PT + 4} width={22} height={10} rx="3"
              fill="#050e1c" stroke="#1e3a5f" strokeWidth="0.8" opacity="0.88" />
            <text x={PL + 15} y={PT + 11.5} textAnchor="middle"
              fontSize="6" fill="#2a5080" fontWeight="800" letterSpacing="0.4">HA</text>
          </g>
        )}

        {/* Volume area background */}
        <rect x={PL} y={PH + GAP} width={VW - PL - PR} height={VH} fill="#03040c" rx="1" />

        {/* Right price-axis column */}
        <rect x={AX_X} y={PT} width={AXW} height={PH - PT} fill="#03050f" />
        <line x1={AX_X} y1={PT} x2={AX_X} y2={PH} stroke="#16304e" strokeWidth="1" />

        {/* Weekly separator lines */}
        {weekSeps.map((x, i) => (
          <line key={`ws-${i}`}
            x1={x} y1={PT} x2={x} y2={PH + GAP + VH}
            stroke="#0c1d2e" strokeWidth="0.8" />
        ))}

        {/* Horizontal price grid */}
        {yTicks.map(({ p, y, label }) => (
          <g key={p}>
            <line x1={PL} y1={y} x2={VW - PR} y2={y}
              stroke="#0b1c2e" strokeWidth="0.6" />
            {y > PT + 4 && y < PH - 4 && (
              <>
                <line x1={AX_X} y1={y} x2={AX_X + 4} y2={y} stroke="#2a4a6a" strokeWidth="0.8" />
                <text x={AX_X + 7} y={y + 3.6} textAnchor="start" fontSize="10" fill="#6b8bab"
                  fontWeight="600" fontFamily="monospace">
                  {label}
                </text>
              </>
            )}
          </g>
        ))}

        {/* Gap bands — Tier 3 context: faint background only */}
        {gapBands.map((g, i) => {
          const col   = g.type === 'up' ? '#10b981' : '#ef4444'
          const bandH = Math.max(2, g.y2 - g.y1)
          return (
            <g key={`gap-${i}`}>
              <rect x={PL} y={g.y1} width={VW - PL - PR} height={bandH}
                fill={col} opacity="0.03" />
              <line x1={PL} y1={g.y1} x2={VW - PR} y2={g.y1}
                stroke={col} strokeWidth="0.7" strokeDasharray="6,4" opacity="0.38" />
              <line x1={PL} y1={g.y2} x2={VW - PR} y2={g.y2}
                stroke={col} strokeWidth="0.7" strokeDasharray="6,4" opacity="0.38" />
              {labelGuard((g.y1 + g.y2) / 2) && (
                <text x={PL + 6} y={(g.y1 + g.y2) / 2 + 3.5}
                  textAnchor="start" fontSize="7" fill={col} opacity="0.38" fontWeight="700">
                  {`GAP${g.type === 'up' ? '↑' : '↓'} $${g.size.toFixed(2)}`}
                  {gapClass?.type ? `  · ${gapClass.type}` : ''}
                </text>
              )}
            </g>
          )
        })}

        {/* ── Pre-market background + session open separator ── */}
        {showPreMarket && preMarketSet.size > 0 && (() => {
          // Group consecutive pre-market indices into per-day spans
          const spans = []
          let spanStart = null, spanEnd = null, spanDay = null
          const sorted = [...preMarketSet].sort((a, b) => a - b)
          sorted.forEach((i, idx) => {
            const dk = ts[i] ? new Date(ts[i] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' }) : null
            if (spanStart === null || dk !== spanDay) {
              if (spanStart !== null) spans.push({ first: spanStart, last: spanEnd, day: spanDay })
              spanStart = i; spanEnd = i; spanDay = dk
            } else {
              spanEnd = i
            }
            if (idx === sorted.length - 1) spans.push({ first: spanStart, last: spanEnd, day: spanDay })
          })
          return (
            <>
              {spans.map((sp, si) => {
                const x1 = xOf(sp.first) - bw / 2
                const x2 = xOf(sp.last)  + bw / 2
                const w  = Math.max(1, x2 - x1)
                return (
                  <g key={`pm-bg-${si}`} pointerEvents="none">
                    <rect x={x1} y={PT} width={w} height={PH + GAP + VH - PT}
                      fill="#061220" fillOpacity="0.65" />
                    <text x={x1 + w / 2} y={PT + 10}
                      textAnchor="middle" fontSize="6.5" fill="#3b6ea5" fontWeight="800" opacity="0.75">
                      PRE
                    </text>
                  </g>
                )
              })}
              {sessionOpens.map(({ i, x }) => (
                <line key={`so-${i}`}
                  x1={x - bw / 2} y1={PT} x2={x - bw / 2} y2={PH + GAP + VH}
                  stroke="#3b82f6" strokeWidth="0.9" strokeDasharray="4,3" opacity="0.45"
                  pointerEvents="none" />
              ))}
            </>
          )
        })()}

        {/* ── After-hours background + closing-bell separator ── */}
        {showAfterHours && afterHoursSet.size > 0 && (() => {
          const spans = []
          const sorted = [...afterHoursSet].sort((a, b) => a - b)
          const dkOf = i => (ts[i] ? new Date(ts[i] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' }) : null)
          sorted.forEach(i => {
            const last = spans[spans.length - 1]
            if (last && last.day === dkOf(i)) last.last = i
            else spans.push({ first: i, last: i, day: dkOf(i) })
          })
          return (
            <>
              {spans.map((sp, si) => {
                const x1 = xOf(sp.first) - bw / 2
                const x2 = xOf(sp.last)  + bw / 2
                const w  = Math.max(1, x2 - x1)
                return (
                  <g key={`ah-bg-${si}`} pointerEvents="none">
                    <rect x={x1} y={PT} width={w} height={PH + GAP + VH - PT} fill="#120a24" fillOpacity="0.6" />
                    <text x={x1 + w / 2} y={PT + 10} textAnchor="middle" fontSize="6.5" fill="#8b6fd6" fontWeight="800" opacity="0.8">
                      AFTER
                    </text>
                  </g>
                )
              })}
              {sessionCloses.map(({ i, x }) => (
                <line key={`sc-${i}`} x1={x - bw / 2} y1={PT} x2={x - bw / 2} y2={PH + GAP + VH}
                  stroke="#8b5cf6" strokeWidth="0.9" strokeDasharray="4,3" opacity="0.5" pointerEvents="none" />
              ))}
            </>
          )
        })()}

        {/* ── Opening Range time columns (15M & 5M) — behind everything ── */}
        {(timeframe === '15M' || timeframe === '5M') && (() => {
          const etFmt = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York',
            hour: '2-digit', minute: '2-digit', hour12: false,
          })
          const daySpans = {}
          ts.forEach((t, i) => {
            if (!t) return
            const parts = etFmt.formatToParts(new Date(t * 1000))
            const rawH  = parseInt(parts.find(p => p.type === 'hour').value,   10)
            const m     = parseInt(parts.find(p => p.type === 'minute').value, 10)
            const etH   = rawH === 24 ? 0 : rawH
            const etMin = etH * 60 + m
            if (etMin < 570 || etMin >= 600) return  // 9:30–9:59 ET only
            const dayKey = new Date(t * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
            if (!daySpans[dayKey]) daySpans[dayKey] = { first: i, last: i }
            else daySpans[dayKey].last = i
          })
          return Object.values(daySpans).map((span, i) => {
            const x1 = xOf(span.first) - bw / 2
            const x2 = xOf(span.last)  + bw / 2
            return (
              <g key={`or-col-${i}`} pointerEvents="none">
                <rect x={x1} y={PT} width={x2 - x1} height={PH - PT}
                  fill="#f59e0b" fillOpacity="0.05" />
                <rect x={x1} y={PT} width={x2 - x1} height={PH - PT}
                  fill="none" stroke="#f59e0b" strokeWidth="0.6" strokeOpacity="0.25" />
                {/* "OR" label at top of first-day column only */}
                {i === 0 && (
                  <text x={(x1 + x2) / 2} y={PT + 9}
                    textAnchor="middle" fontSize="7" fill="#f59e0b" fontWeight="800" opacity="0.55">
                    OR
                  </text>
                )}
              </g>
            )
          })
        })()}

        {/* Fibonacci levels — Tier 3 context: very thin, muted */}
        {showFib && fibLines.map(({ label, p, y }) => (
          <g key={label}>
            <line x1={PL} y1={y} x2={VW - PR} y2={y}
              stroke="#c8a830" strokeWidth="0.6" strokeDasharray="4,5" opacity="0.35" />
            {labelGuard(y) && (
              <text x={PL + 5} y={y - 2}
                textAnchor="start" fontSize="6.5" fill="#8a6e20" fontWeight="700" opacity="0.40">{label}</text>
            )}
          </g>
        ))}

        {/* Timeframe label watermark inside chart — anchored top-left so it's always readable */}
        <text x={PL + 8} y={PT + 16}
          fontSize="13" fill="#1a3050" fontWeight="900"
          letterSpacing="0.8" opacity="1.0" pointerEvents="none">
          {timeframe}
        </text>

        {/* ── Opening Range — Tier 1: solid bold lines, dominant presence ── */}
        {(() => {
          const hasH = orbHigh != null && orbHigh > d.priceMin && orbHigh < d.priceMax
          const hasL = orbLow  != null && orbLow  > d.priceMin && orbLow  < d.priceMax
          if (!hasH && !hasL) return null
          const yH = hasH ? yOf(orbHigh) : PT
          const yL = hasL ? yOf(orbLow)  : PH
          return (
            <g pointerEvents="none">
              {/* No fill between ORH/ORL — it stacked with FVG/zone fills. Solid amber lines, labels in the right lane. */}
              {hasH && (
                <line x1={PL} y1={yH} x2={VW - PR} y2={yH} stroke="#f59e0b" strokeWidth="1.5" opacity="0.95" />
              )}
              {hasL && (
                <line x1={PL} y1={yL} x2={VW - PR} y2={yL} stroke="#f59e0b" strokeWidth="1.5" opacity="0.95" />
              )}
            </g>
          )
        })()}

        {/* ── Level stubs — targets, PDH/PDL, walls, PMH/PML: a short line right of the last candle.
             The labels live on the price axis so the candles stay clear. ── */}
        <g pointerEvents="none">
          {railLevels.filter(r => !r.edge && r.stub !== false).flatMap(r => (r.stubYs ?? [r.y]).map((y, k) => {
            const strong = r.prio <= 2
            return (
              <g key={`stub-${r.key}-${k}`}>
                <line x1={stubX0} y1={y} x2={AX_X} y2={y} stroke={r.col} strokeWidth={strong ? 1.2 : 0.9}
                  strokeDasharray={r.prio === 5 ? '8,3' : '4,3'} opacity={strong ? 0.9 : 0.6} />
                <circle cx={stubX0} cy={y} r={strong ? 1.8 : 1.4} fill={r.col} opacity={strong ? 0.95 : 0.7} />
              </g>
            )
          }))}
        </g>

        {/* ── 5M Sniper Entry Signals — EMA 8 touch after ORB break ── */}
        {timeframe === '5M' && orbHigh != null && orbLow != null && (() => {
          const lastClose = d.c[nb - 1]
          const isBull = lastClose != null && lastClose > orbHigh
          const signals = []
          let orbBroken = false
          for (let i = 1; i < nb; i++) {
            const e5v = d.e5[i], e5p = d.e5[i - 1]
            if (e5v == null || e5p == null) continue
            if (!orbBroken) {
              if (isBull ? d.c[i] > orbHigh : d.c[i] < orbLow) orbBroken = true
              continue
            }
            if (isBull) {
              // Wick touched within 0.15% of EMA 8, close still above EMA 8 and above ORH
              if (d.l[i] <= e5v * 1.0015 && d.c[i] > e5v && d.c[i] > orbHigh) {
                signals.push({ i, kind: 'bull' })
              }
            } else {
              if (d.h[i] >= e5v * 0.9985 && d.c[i] < e5v && d.c[i] < orbLow) {
                signals.push({ i, kind: 'bear' })
              }
            }
          }
          if (!signals.length) return null
          // Every signal bar keeps its triangle; the "SNIPE" word only marks the first bar of a run
          // (no labelled signal of the same side in the previous 6 bars) so back-to-back touches don't pile up.
          const SNIPE_GAP = 6
          const lastLabelled = {}
          return (
            <g pointerEvents="none">
              {signals.map(({ i, kind }, idx) => {
                const cx  = xOf(i)
                const col = kind === 'bull' ? '#10b981' : '#ef4444'
                const tipY = kind === 'bull' ? yOf(d.l[i]) + 12 : yOf(d.h[i]) - 12
                const pts = kind === 'bull'
                  ? `${cx},${tipY - 6} ${cx - 4},${tipY} ${cx + 4},${tipY}`
                  : `${cx},${tipY + 6} ${cx - 4},${tipY} ${cx + 4},${tipY}`
                const showText = lastLabelled[kind] == null || i - lastLabelled[kind] >= SNIPE_GAP
                if (showText) lastLabelled[kind] = i
                return (
                  <g key={`snp-${idx}`}>
                    <polygon points={pts} fill={col} opacity={showText ? 0.92 : 0.6} />
                    {showText && (
                      <text x={cx} y={kind === 'bull' ? tipY + 9 : tipY - 3}
                        textAnchor="middle" fontSize="6" fill={col} fontWeight="900" letterSpacing="0.2">
                        SNIPE
                      </text>
                    )}
                  </g>
                )
              })}
            </g>
          )
        })()}

        {/* ── This timeframe's own buy / sell zones — faint box from the base candle ── */}
        {ownZonesVis.map(z => {
          const col = ZONE_COL[z.kind], sell = z.kind === 'sell'
          const yT = Math.max(PT, yOf(z.top)), yB = Math.min(PH, yOf(z.bot))
          if (yB - yT <= 0) return null
          const x0 = zoneX0(z.t), zh = Math.max(1.5, yB - yT)
          const lblY = zh >= 9 ? yT + zh / 2 + 2.3 : (sell ? yT - 3 : yB + 8)
          const lblOn = lblY > PT + 7 && lblY < PH - 2
          return (
            <g key={`oz-${z.id}`} pointerEvents="none">
              <rect x={x0} y={yT} width={AX_X - x0} height={zh} fill={col} fillOpacity="0.05" />
              <line x1={x0} y1={sell ? yB : yT} x2={AX_X} y2={sell ? yB : yT} stroke={col} strokeWidth="0.6" strokeDasharray="3,3" opacity="0.5" />
              <rect x={x0} y={yT} width={2} height={zh} fill={col} opacity="0.7" />
              {lblOn && (
                <text x={x0 + (x0 > PL ? bw + 5 : 5)} y={lblY} fontSize="6.5" fontWeight="800" fill={col} opacity="0.75" letterSpacing="0.4">
                  {sell ? 'SELL' : 'BUY'} · {timeframe}
                </text>
              )}
            </g>
          )
        })}

        {/* ── Zone 1 / Zone 2 — major buy / sell zones from W / D / 4H / 1H, same on every timeframe ──
             Band fades in from the base candle; solid glowing line at the edge price reaches first. */}
        {targetZones.some(z => z.vis) && (
          <g pointerEvents="none">
            <defs>
              {['sell', 'buy'].map(k => [1, 2].map(r => (
                <linearGradient key={`${k}${r}`} id={`${priceClipId}-zg-${k}${r}`} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%"   stopColor={ZONE_COL[k]} stopOpacity={r === 1 ? 0.03 : 0.02} />
                  <stop offset="70%"  stopColor={ZONE_COL[k]} stopOpacity={r === 1 ? 0.12 : 0.07} />
                  <stop offset="100%" stopColor={ZONE_COL[k]} stopOpacity={r === 1 ? 0.2 : 0.12} />
                </linearGradient>
              )))}
            </defs>
            {targetZones.filter(z => z.vis).map(z => {
              const sell = z.kind === 'sell', z1 = z.rank === 1
              const yT = Math.max(PT, yOf(z.top)), yB = Math.min(PH, yOf(z.bot))
              const zh = Math.max(2, yB - yT)
              const eY = yOf(z.edgePx), eVis = eY >= PT && eY <= PH
              const fY = sell ? yOf(z.top) : yOf(z.bot), fVis = fY >= PT && fY <= PH
              return (
                <g key={`tz-${z.id}`}>
                  <rect x={z.x0} y={yT} width={AX_X - z.x0} height={zh} fill={`url(#${priceClipId}-zg-${z.kind}${z.rank})`}>
                    {z.inside && <animate attributeName="opacity" values="0.55;1;0.55" dur="1.8s" repeatCount="indefinite" />}
                  </rect>
                  <rect x={z.x0} y={yT} width={z1 ? 2.5 : 2} height={zh} fill={z.col} opacity={z1 ? 0.9 : 0.6} />
                  {eVis && (
                    <>
                      <line x1={z.x0} y1={eY} x2={AX_X} y2={eY} stroke={z.col} strokeWidth="4" opacity={z1 ? 0.14 : 0.08} />
                      <line x1={z.x0} y1={eY} x2={AX_X} y2={eY} stroke={z.col} strokeWidth={z1 ? 1.2 : 0.9} opacity={z1 ? 0.95 : 0.7} />
                    </>
                  )}
                  {fVis && (
                    <line x1={z.x0} y1={fY} x2={AX_X} y2={fY} stroke={z.col} strokeWidth="0.6" strokeDasharray="4,4" opacity={z1 ? 0.45 : 0.3} />
                  )}
                </g>
              )
            })}
          </g>
        )}

        {/* ── Liquidity Sweeps (pro mode only) ── */}
        {showSMC && showSweeps && sweeps.map((sw, i) => {
          if (sw.i < 0 || sw.i >= nb) return null
          const x1   = xOf(Math.max(0, sw.swingI))
          const x2   = xOf(sw.i)
          const y    = yOf(sw.level)
          const col  = sw.kind === 'bull' ? '#a78bfa' : '#a78bfa'
          const lbW  = 38, lbH = 10
          const lbX  = Math.max(PL, Math.min(VW - PR - lbW, x2 - lbW / 2))
          const lbY  = sw.kind === 'bull' ? y - lbH - 3 : y + 3
          return (
            <g key={`sw-${i}`} pointerEvents="none">
              <line x1={x1} y1={y} x2={x2} y2={y}
                stroke={col} strokeWidth="1.4" strokeDasharray="4,3" opacity="0.90" />
              <circle cx={x2} cy={y} r="3" fill={col} opacity="0.95" />
              <rect x={lbX} y={lbY} width={lbW} height={lbH} rx="2"
                fill="#0d0f1a" stroke={col} strokeWidth="0.8" opacity="0.92" />
              <text x={lbX + lbW / 2} y={lbY + lbH - 2} textAnchor="middle"
                fontSize="6.5" fill={col} fontWeight="800" letterSpacing="0.3">SWEEP</text>
            </g>
          )
        })}

        {/* ── BOS (Break of Structure) — last 3 in pro, most recent only in simple ── */}
        {showSMC && bos.slice(-3).map((b, i) => {
          if (b.i < 0 || b.i >= nb) return null
          const x1  = xOf(Math.max(0, b.swingI))
          const x2  = xOf(b.i)
          const y   = yOf(b.level)
          const col = b.kind === 'bull' ? '#10b981' : '#ef4444'
          const lbW = 28, lbH = 10
          const lbX = Math.max(PL, Math.min(VW - PR - lbW, x2 - lbW / 2))
          const lbY = b.kind === 'bull' ? y - lbH - 3 : y + 3
          return (
            <g key={`bos-${i}`} pointerEvents="none">
              <line x1={x1} y1={y} x2={x2} y2={y}
                stroke={col} strokeWidth="1.8" opacity="0.95" />
              <rect x={lbX} y={lbY} width={lbW} height={lbH} rx="2"
                fill="#0d0f1a" stroke={col} strokeWidth="0.9" opacity="0.95" />
              <text x={lbX + lbW / 2} y={lbY + lbH - 2} textAnchor="middle"
                fontSize="6.5" fill={col} fontWeight="900" letterSpacing="0.3">
                {b.kind === 'bull' ? '↑ BOS' : '↓ BOS'}
              </text>
            </g>
          )
        })}

        {/* ── CHoCH (Change of Character) — last 3 in pro, most recent only in simple ── */}
        {showSMC && choch.slice(-3).map((ch, i) => {
          if (ch.i < 0 || ch.i >= nb) return null
          const x1  = xOf(Math.max(0, ch.swingI))
          const x2  = xOf(ch.i)
          const y   = yOf(ch.level)
          const col = ch.kind === 'bull' ? '#10b981' : '#ef4444'
          const lbW = 42, lbH = 10
          const lbX = Math.max(PL, Math.min(VW - PR - lbW, x2 - lbW / 2))
          const lbY = ch.kind === 'bull' ? y - lbH - 3 : y + 3
          return (
            <g key={`choch-${i}`} pointerEvents="none">
              <line x1={x1} y1={y} x2={x2} y2={y}
                stroke={col} strokeWidth="1.4" strokeDasharray="5,3" opacity="0.88" />
              <rect x={lbX} y={lbY} width={lbW} height={lbH} rx="2"
                fill="#0d0f1a" stroke={col} strokeWidth="0.8" opacity="0.92" />
              <text x={lbX + lbW / 2} y={lbY + lbH - 2} textAnchor="middle"
                fontSize="6.5" fill={col} fontWeight="800" letterSpacing="0.3">
                {ch.kind === 'bull' ? '↑ CHoCH' : '↓ CHoCH'}
              </text>
            </g>
          )
        })}


        {/* ── Order Blocks (SMC: institutional footprints — pro mode only) ── */}
        {showSMC && showOBs && (() => {
          const bullOBs = orderBlocks.filter(ob => ob.kind === 'bull').slice(-4)
          const bearOBs = orderBlocks.filter(ob => ob.kind === 'bear').slice(-4)
          return [...bullOBs, ...bearOBs].map((ob, i) => {
            const col  = ob.kind === 'bull' ? '#22d3ee' : '#fb923c'
            const topY = yOf(Math.min(ob.top, d.priceMax))
            const botY = yOf(Math.max(ob.bot, d.priceMin))
            const zH   = Math.max(2, botY - topY)
            if (topY > PH || botY < PT) return null
            return (
              <rect key={`ob-${i}`} x={PL} y={topY} width={VW - PL - PR} height={zH}
                fill={col} fillOpacity="0.05" stroke={col} strokeWidth="0.7"
                strokeDasharray="3,2" opacity="0.55" pointerEvents="none" />
            )
          })
        })()}

        {/* ── Pullback entry zone (38.2–50%) + 61.8% line — intraday, from the swing extreme ── */}
        {pbZoneOn && (() => {
          const up  = pullback.isUptrend
          const col = up ? '#10b981' : '#ef4444'
          const x1  = pbStart > 0 ? xOf(pbStart) : PL
          const x2  = VW - PR
          const yA  = yOf(pullback.zoneHi), yZ = yOf(pullback.zoneLo)
          const top = Math.max(PT, yA), bot = Math.min(PH, yZ)
          const y618 = yOf(pullback.line618)
          return (
            <g pointerEvents="none">
              {bot > top && (
                <>
                  <rect x={x1} y={top} width={x2 - x1} height={bot - top} fill={col} fillOpacity="0.06" />
                  {yA >= PT && <line x1={x1} y1={yA} x2={x2} y2={yA} stroke={col} strokeWidth="0.8" opacity="0.45" />}
                  {yZ <= PH && <line x1={x1} y1={yZ} x2={x2} y2={yZ} stroke={col} strokeWidth="0.8" opacity="0.45" />}
                </>
              )}
              {y618 > PT && y618 < PH && (
                <>
                  <line x1={x1} y1={y618} x2={x2} y2={y618} stroke="#f59e0b" strokeWidth="1" strokeDasharray="6,4" opacity="0.65" />
                </>
              )}
            </g>
          )
        })()}

        {/* ── Confluence zones — all in pro; within 0.5% of price in simple ── */}
        {confluenceZones.filter(z => Math.abs(z.price - topClose) / topClose < 0.02).map((z, i) => {
          const zy = z.y
          if (zy < PT + 2 || zy > PH - 2) return null
          return (
            <g key={`conf-${i}`} pointerEvents="none">
              <line x1={PL} y1={zy} x2={VW - PR} y2={zy}
                stroke="#c07a00" strokeWidth="0.8" strokeDasharray="3,3" opacity="0.30" />
              {labelGuard(zy) && (
                <text x={VW - PR - 3} y={zy - 2} textAnchor="end"
                  fontSize="6" fill="#c07a00" fontWeight="700" opacity="0.50">
                  {z.names}
                </text>
              )}
            </g>
          )
        })}

        {/* EMA 200 — rendered first (bottom layer); always visible in simple mode */}
        {showTrendEmas && !hiddenEmas.has(200) && toSegments(e200).map((pts, i) => (
          <polyline key={`e200-${i}`} points={pts} fill="none" stroke="#eab308"
            clipPath={`url(#${priceClipId})`} strokeWidth={EMA_STYLE[200].w} strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
        ))}

        {/* VWAP — dashed white, one segment per session on intraday */}
        {vwapSegments.map((pts, si) => (
          <polyline key={`vwap-${si}`} points={pts}
            fill="none" stroke="#ffffff" strokeWidth="1.3"
            strokeDasharray="5,3" strokeLinejoin="round" opacity="0.95" />
        ))}

        {/* ── Anchored VWAPs (Shift+click to add) ── */}
        {anchoredVwapLines.map((pts, i) => {
          if (!pts) return null
          const col = anchoredVwaps[i]?.color ?? '#f59e0b'
          return (
            <g key={`avwap-${i}`} pointerEvents="none">
              <polyline points={pts} fill="none" stroke={col}
                strokeWidth="1.6" strokeDasharray="5,3" strokeLinejoin="round" opacity="0.88" />
              <text x={VW - PR - 3} y={parseFloat(pts.split(' ').pop().split(',')[1]) + 4}
                textAnchor="end" fontSize="6.5" fill={col} fontWeight="800" opacity="0.8">
                A-VWAP
              </text>
            </g>
          )
        })}

        {/* ── VWAP cross markers — volume-confirmed price × VWAP crossings ── */}
        {vwapCrosses.map((vc, i) => {
          const col  = vc.kind === 'bull' ? '#10b981' : '#ef4444'
          const badgeW = 40, badgeH = 11
          const raw  = vc.kind === 'bull' ? vc.y - badgeH - 5 : vc.y + 5
          const by   = Math.max(PT + 1, Math.min(PH - badgeH - 1, raw))
          const bx   = Math.max(PL + 1, Math.min(VW - PR - badgeW - 1, vc.x - badgeW / 2))
          return (
            <g key={`vwapx-${i}`} pointerEvents="none">
              <line x1={vc.x} y1={vc.y} x2={vc.x} y2={vc.kind === 'bull' ? by + badgeH : by}
                stroke={col} strokeWidth="1.2" strokeDasharray="2,2" opacity="0.9" />
              <circle cx={vc.x} cy={vc.y} r="3.5"
                fill={col} opacity="0.85" stroke="#ffffff" strokeWidth="0.7" />
              <rect x={bx} y={by} width={badgeW} height={badgeH} rx="2.5"
                fill="#06101e" stroke={col} strokeWidth="0.9" opacity="0.92" />
              <text x={bx + badgeW / 2} y={by + badgeH - 2.5}
                textAnchor="middle" fontSize="6.5" fill={col} fontWeight="800" letterSpacing="0.2">
                {vc.label}
              </text>
            </g>
          )
        })}

        {/* EMA 65 — always visible in simple mode, toggle-gated in pro mode */}
        {showTrendEmas && !hiddenEmas.has(65) && toSegments(e65).map((pts, i) => (
          <polyline key={`e65-${i}`} points={pts} fill="none" stroke="#a855f7"
            clipPath={`url(#${priceClipId})`} strokeWidth={EMA_STYLE[65].w} strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {/* EMA 30 — pro mode only */}
        {showEntryEmas && !hiddenEmas.has(30) && toSegments(e30).map((pts, i) => (
          <polyline key={`e30-${i}`} points={pts} fill="none" stroke="#06b6d4"
            clipPath={`url(#${priceClipId})`} strokeWidth={EMA_STYLE[30].w} strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {/* EMA 15 — pro mode only */}
        {showEntryEmas && !hiddenEmas.has(15) && toSegments(e15).map((pts, i) => (
          <polyline key={`e15-${i}`} points={pts} fill="none" stroke="#84cc16"
            clipPath={`url(#${priceClipId})`} strokeWidth={EMA_STYLE[15].w} strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {/* EMA 8 — pro mode only */}
        {showEntryEmas && !hiddenEmas.has(FAST_EMA) && toSegments(e5).map((pts, i) => (
          <polyline key={`e5-${i}`} points={pts} fill="none" stroke="#f472b6"
            clipPath={`url(#${priceClipId})`} strokeWidth={EMA_STYLE[8].w} strokeLinejoin="round" strokeLinecap="round" />
        ))}

        {/* ── Signal column glows (volume-confirmed reversal bars) ── */}
        {displayReversals.map((r, i) => {
          const col = r.kind === 'bull' ? '#10b981' : '#ef4444'
          const intensity = r.volRatio >= 2.0 ? 0.10 : r.volRatio >= 1.5 ? 0.07 : 0.05
          return (
            <rect key={`sigcol-${i}`}
              x={xOf(r.barI) - bw / 2 - 2} y={PT}
              width={bw + 4} height={PH - PT}
              fill={col} fillOpacity={intensity} rx="1" pointerEvents="none" />
          )
        })}

        {/* ── Pattern arrows — all ≥75% win-rate, recency-first, volume-scaled ── */}
        {(() => {
          // Sort oldest → newest so the most recent renders on top
          const shown = [...displayReversals].sort((a, b) => a.barI - b.barI)
          return shown.map((r, i) => {
            const col   = r.kind === 'bull' ? '#10b981' : '#ef4444'
            const cx    = r.x
            const cy    = Math.max(PT + 20, Math.min(PH - 20, r.yMark))
            // Volume confirmation — scale arrow by conviction
            const scale = r.volRatio >= 2.0 ? 1.45 : r.volRatio >= 1.5 ? 1.2 : r.volRatio < 0.8 ? 0.75 : 1.0
            const sz    = Math.round(7 * scale)   // half-width of triangle base
            const ht    = Math.round(11 * scale)  // triangle height
            const fs    = Math.max(6, Math.round(6.5 * scale))
            const sw    = +(1.5 * scale).toFixed(1)
            const op    = r.volRatio < 0.8 ? 0.50 : 0.95
            // Strip the directional ↑/↓ prefix — shape carries the direction
            const abbr  = r.label.replace(/^[↑↓]/, '')

            if (r.kind === 'bull') {
              const pts = `${cx},${cy - ht} ${cx - sz},${cy} ${cx + sz},${cy}`
              return (
                <g key={`pat-${i}`} style={{ cursor: 'pointer' }}
                  onMouseEnter={(e) => setTooltip({
                    clientX: e.clientX, clientY: e.clientY,
                    name: r.name, kind: r.kind, candles: r.candles,
                    rate: r.rate, desc: r.desc, volRatio: r.volRatio,
                  })}
                  onMouseLeave={() => setTooltip(null)}
                >
                  <polygon points={pts} fill={col} fillOpacity="0.18"
                    stroke={col} strokeWidth={sw} opacity={op} />
                  <text x={cx} y={cy + 9} textAnchor="middle"
                    fontSize={fs} fill={col} fontWeight="900"
                    opacity={op} pointerEvents="none" letterSpacing="0.2">
                    {abbr}
                  </text>
                </g>
              )
            } else {
              const pts = `${cx},${cy + ht} ${cx - sz},${cy} ${cx + sz},${cy}`
              return (
                <g key={`pat-${i}`} style={{ cursor: 'pointer' }}
                  onMouseEnter={(e) => setTooltip({
                    clientX: e.clientX, clientY: e.clientY,
                    name: r.name, kind: r.kind, candles: r.candles,
                    rate: r.rate, desc: r.desc, volRatio: r.volRatio,
                  })}
                  onMouseLeave={() => setTooltip(null)}
                >
                  <polygon points={pts} fill={col} fillOpacity="0.18"
                    stroke={col} strokeWidth={sw} opacity={op} />
                  <text x={cx} y={cy - 4} textAnchor="middle"
                    fontSize={fs} fill={col} fontWeight="900"
                    opacity={op} pointerEvents="none" letterSpacing="0.2">
                    {abbr}
                  </text>
                </g>
              )
            }
          })
        })()}

        {/* ── Candles ── */}
        {candleC.map((cv, i) => {
          const ov      = candleO[i] ?? cv
          const bull    = cv >= ov
          const col     = bull ? '#00c77a' : '#ff4d4d'
          const wickCol = bull ? '#00a865' : '#cc3333'
          const bodyTop = yOf(Math.max(cv, ov))
          const bodyH   = Math.max(1, yOf(Math.min(cv, ov)) - bodyTop)
          const cx      = xOf(i)
          const isPre   = (showPreMarket && preMarketSet.has(i)) || (showAfterHours && afterHoursSet.has(i))
          const op      = isPre ? 0.45 : 1.0
          // Power candle (big push on real OHLC): solid, brighter body with a soft glow
          const pow     = showPower ? powerMap.get(d.s + i) : null
          // Hollow body (outline only). Very narrow bars (zoomed far out) stay solid so they remain visible.
          const solid   = bw < 3
          const sw      = 1
          const bx      = cx - bw / 2 + (solid ? 0 : sw / 2)
          const bwIn    = Math.max(0.5, bw - (solid ? 0 : sw))
          if (pow) {
            const pc = pow === 'bull' ? '#00ffa3' : '#ff3d6e'
            return (
              <g key={i} opacity={op}>
                <rect x={cx - bw / 2 - 1.5} y={bodyTop - 1.5} width={bw + 3} height={bodyH + 3} rx="1.5"
                  fill={pc} opacity="0.35" filter={`url(#${priceClipId}-pglow)`} />
                <line x1={cx} y1={yOf(candleH[i])} x2={cx} y2={yOf(candleL[i])} stroke={pc} strokeWidth="1" />
                <rect x={cx - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={pc} fillOpacity="0.9" rx="0.5" />
              </g>
            )
          }
          return (
            <g key={i} opacity={op}>
              <line x1={cx} y1={yOf(candleH[i])} x2={cx} y2={solid ? yOf(candleL[i]) : bodyTop}
                stroke={wickCol} strokeWidth="1" />
              {!solid && (
                <line x1={cx} y1={bodyTop + bodyH} x2={cx} y2={yOf(candleL[i])}
                  stroke={wickCol} strokeWidth="1" />
              )}
              <rect x={bx} y={bodyTop} width={bwIn} height={bodyH}
                fill={col} fillOpacity={solid ? 1 : 0.1}
                stroke={solid ? 'none' : col} strokeWidth={sw} rx="0.5" />
            </g>
          )
        })}

        {/* ── Volume profile (right column) ──
             Gradient bars (length = volume at that price), value area shaded, POC glowing gold.
             Price labels for POC / VAH / VAL share a spread-out lane with the heat callouts (drawn later). */}
        <rect x={PROF_X} y={PT} width={PROF_W} height={PH - PT} fill="#02030a" />
        <text x={PROF_X + 3} y={PT + 9} fontSize="5.5" fill="#5d6f93" fontWeight="800" letterSpacing="0.5">VOL PROFILE</text>
        {volumeProfile?.lookback != null && (
          <text x={PROF_X + PROF_W - 2} y={PT + 9} textAnchor="end" fontSize="5" fill="#3d4d70" fontWeight="700">
            {volumeProfile.lookback} bars
          </text>
        )}
        {(() => {
          // Shared profile rows → chart Y. Rows outside the visible price range are clipped.
          const vp = volumeProfile
          if (!vp?.profile?.length) return null
          const maxVol = Math.max(...vp.profile.map(p => p.vol), 1)
          const top = PT + 12
          const clipY = y => Math.max(top, Math.min(PH, y))
          const rows = vp.profile.map((p, i) => {
            const yTop = clipY(yOf(p.priceHi)), yBot = clipY(yOf(p.priceLo))
            return { ...p, i, yTop, h: yBot - yTop }
          }).filter(r => r.h > 0)
          const vaT = vp.vah != null ? clipY(yOf(vp.vah)) : null
          const vaB = vp.val != null ? clipY(yOf(vp.val)) : null
          const g = id => `${priceClipId}-vp-${id}`
          return (
            <g>
              <defs>
                <linearGradient id={g('va')} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.95" />
                </linearGradient>
                <linearGradient id={g('out')} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="#1e293b" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="#475569" stopOpacity="0.8" />
                </linearGradient>
                <linearGradient id={g('hvn')} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="#0891b2" stopOpacity="0.7" />
                  <stop offset="100%" stopColor="#67e8f9" stopOpacity="1" />
                </linearGradient>
                <linearGradient id={g('poc')} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="#d97706" />
                  <stop offset="100%" stopColor="#fde047" />
                </linearGradient>
                <filter id={g('glow')} x="-20%" y="-150%" width="140%" height="400%">
                  <feGaussianBlur stdDeviation="1.8" />
                </filter>
              </defs>
              {/* Value area band (70% of volume) */}
              {vaT != null && vaB != null && vaB > vaT && (
                <rect x={PROF_X} y={vaT} width={PROF_W} height={vaB - vaT} fill="#6366f1" fillOpacity="0.07"
                  pointerEvents="none" />
              )}
              {rows.map(r => {
                const w = Math.max(r.isLVN ? 1 : 0.5, (r.vol / maxVol) * (PROF_W - 2))
                const fill = r.isPOC ? g('poc') : r.isHVN ? g('hvn') : r.inVA ? g('va') : g('out')
                const tag = r.isPOC ? 'POC — most traded price' : r.isHVN ? 'High-volume node (shelf)'
                  : r.isLVN ? 'Low-volume node (desert — price moves fast here)' : r.inVA ? 'Inside the value area' : 'Outside the value area'
                return (
                  <g key={`vp-${r.i}`}>
                    {r.isPOC && (
                      <rect x={PROF_X} y={r.yTop - 0.5} width={w} height={Math.max(1.5, r.h + 1)} rx="1"
                        fill="#fbbf24" opacity="0.75" filter={`url(#${g('glow')})`} pointerEvents="none" />
                    )}
                    <rect x={PROF_X} y={r.yTop + 0.35} width={w} height={Math.max(0.5, r.h - 0.7)} rx={Math.min(1.2, r.h / 3)}
                      fill={`url(#${fill})`} opacity={r.isLVN ? 0.45 : 1}>
                      <title>{`$${fmtPx(r.priceLo)}–$${fmtPx(r.priceHi)}\nVolume ${fmtVol(r.vol)} (${Math.round((r.vol / maxVol) * 100)}% of POC)\n${tag}`}</title>
                    </rect>
                  </g>
                )
              })}
              {/* LVN desert bands across main chart — faint red shading */}
              {rows.filter(r => r.isLVN).map(r => (
                <rect key={`lvn-${r.i}`} pointerEvents="none"
                  x={PL} y={r.yTop} width={AX_X - PL} height={Math.max(0.5, r.h)}
                  fill="#300808" opacity="0.12" />
              ))}
            </g>
          )
        })()}

        {/* ── Thermal heat ribbon — right next to the volume profile ──
             Hot (red→orange→yellow→white) = buyers won the bars at that price; cold (indigo→blue→cyan→white) = sellers.
             Brighter = stronger imbalance on more volume. Estimated from where each bar closed in its range (real OHLC). */}
        <rect x={HEAT_X} y={PT} width={HEAT_W} height={PH - PT} fill="#02030a" />
        <text x={HEAT_X + HEAT_W / 2} y={PT + 9} textAnchor="middle" fontSize="5.5"
          fill="#4a5a7a" fontWeight="800" letterSpacing="0.3">HEAT</text>
        {heatRows.length > 0 && (() => {
          const top = PT + 12
          const span = PH - PT
          const off = y => Math.max(0, Math.min(1, (y - PT) / span)).toFixed(4)
          // Rows are stored low → high price; the gradient runs top (high) → bottom (low).
          const ordered = [...heatRows].reverse()
          const stops = [
            { o: off(yOf(ordered[0].priceHi)), c: heatColor(ordered[0].delta, ordered[0].share), a: 0 },
            ...ordered.map(r => ({
              o: off(yOf((r.priceLo + r.priceHi) / 2)),
              c: heatColor(r.delta, r.share),
              a: r.total > 0 ? +(0.05 + Math.sqrt(r.share) * (0.3 + 0.7 * heatT(r.delta, r.share))).toFixed(3) : 0,
            })),
            { o: off(yOf(ordered[ordered.length - 1].priceLo)), c: heatColor(ordered[ordered.length - 1].delta, ordered[ordered.length - 1].share), a: 0 },
          ]
          const gid = `${priceClipId}-heat`, fid = `${priceClipId}-heatglow`
          return (
            <g>
              <defs>
                <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1="0" y1={PT} x2="0" y2={PH}>
                  {stops.map((st, i) => <stop key={i} offset={st.o} stopColor={st.c} stopOpacity={st.a} />)}
                </linearGradient>
                <filter id={fid} x="-80%" y="-2%" width="260%" height="104%">
                  <feGaussianBlur stdDeviation="2.4" />
                </filter>
              </defs>
              {/* Soft glow that bleeds past the edges, then the crisp ribbon on top */}
              <rect x={HEAT_X - 1} y={top} width={HEAT_W + 2} height={PH - top}
                fill={`url(#${gid})`} filter={`url(#${fid})`} opacity="0.85" pointerEvents="none" />
              <rect x={HEAT_X + 2} y={top} width={HEAT_W - 4} height={PH - top} rx="2"
                fill={`url(#${gid})`} pointerEvents="none" />
              {/* Invisible hover rows — native tooltip with the buy/sell split */}
              {heatRows.map((r, i) => {
                if (!(r.total > 0)) return null
                const yT = Math.max(top, yOf(r.priceHi)), yB = Math.min(PH, yOf(r.priceLo))
                if (yB - yT <= 0) return null
                const buyPct = Math.round((r.buy / r.total) * 100)
                return (
                  <rect key={`heat-${i}`} x={HEAT_X} y={yT} width={HEAT_W} height={yB - yT} fill="transparent">
                    <title>{`$${fmtPx(r.priceLo)}–$${fmtPx(r.priceHi)}\n${buyPct}% buying · ${100 - buyPct}% selling\nVolume ${fmtVol(r.total)} (${Math.round(r.share * 100)}% of busiest row)`}</title>
                  </rect>
                )
              })}
            </g>
          )
        })()}

        {/* VAH / VAL / POC — short lines from the last candle into the profile (labels live in the profile lane) */}
        {[
          { key: 'vah', price: volumeProfile?.vah, col: '#10b981', dash: '3,4', w: 1 },
          { key: 'val', price: volumeProfile?.val, col: '#ef4444', dash: '3,4', w: 1 },
          { key: 'poc', price: volumeProfile?.poc, col: '#facc15', dash: '2,5', w: 1.1 },
        ].map(ln => {
          if (ln.price == null || !isFinite(ln.price)) return null
          const y = yOf(ln.price)
          if (y < PT + 2 || y > PH - 2) return null
          return (
            <line key={ln.key} pointerEvents="none" x1={stubX0} y1={y} x2={PROF_X} y2={y}
              stroke={ln.col} strokeWidth={ln.w} strokeDasharray={ln.dash} opacity="0.8" />
          )
        })}

        {/* ── Heat ribbon price notch + profile lane (POC / VAH / VAL, BUYERS / SELLERS) ── */}
        {heatRows.length > 0 && (() => {
          const livePx = closes[closes.length - 1]
          const hl = heatHighlights(heatRows, livePx)
          const top = PT + 12
          const out = []
          // Price notch: white bar across the ribbon with pointers on both sides, plus the state chip
          const ny = livePx != null ? yOf(livePx) : null
          if (ny != null && ny > top && ny < PH) {
            const st = hl.atPrice?.state
            const stCol = st === 'buy' ? '#fb923c' : st === 'sell' ? '#38bdf8' : '#94a3b8'
            const stTxt = st === 'buy' ? 'BUY' : st === 'sell' ? 'SELL' : st === 'even' ? 'EVEN' : null
            const chipY = ny + 13 < PH ? ny + 4 : ny - 13
            out.push(
              <g key="notch" pointerEvents="none">
                <line x1={HEAT_X} y1={ny} x2={HEAT_X + HEAT_W} y2={ny} stroke="#ffffff" strokeWidth="1.4" />
                <polygon points={`${HEAT_X - 3},${ny - 3} ${HEAT_X + 1},${ny} ${HEAT_X - 3},${ny + 3}`} fill="#ffffff" />
                <polygon points={`${HEAT_X + HEAT_W + 3},${ny - 3} ${HEAT_X + HEAT_W - 1},${ny} ${HEAT_X + HEAT_W + 3},${ny + 3}`} fill="#ffffff" />
                {stTxt && (
                  <g>
                    <rect x={HEAT_X + 0.5} y={chipY} width={HEAT_W - 1} height={8.5} rx="1.5"
                      fill="#02030a" fillOpacity="0.92" stroke={stCol} strokeWidth="0.5" />
                    <text x={HEAT_X + HEAT_W / 2} y={chipY + 6.3} textAnchor="middle" fontSize="5"
                      fontWeight="900" fill={stCol} letterSpacing="0.2">{stTxt}</text>
                  </g>
                )}
              </g>
            )
          }
          // Profile lane: POC / VAH / VAL price labels + BUYERS / SELLERS heat callouts, spread so none overlap
          const CW = 62, CH = 10, GAPY = 2
          const items = []
          const vp = volumeProfile
          // When the strongest buying/selling row IS the POC row, show one merged pill instead of two
          const pocRow = vp?.poc != null ? heatRows.find(r => vp.poc >= r.priceLo && vp.poc <= r.priceHi) : null
          const atPoc = h => h && pocRow && h.price >= pocRow.priceLo && h.price <= pocRow.priceHi
          const pocTag = atPoc(hl.buyers) ? '+BUY' : atPoc(hl.sellers) ? '+SELL' : ''
          if (pocTag === '+BUY') hl.buyers = null
          if (pocTag === '+SELL') hl.sellers = null
          if (vp?.poc != null) items.push({ key: 'poc', y: yOf(vp.poc), txt: pocTag ? `POC${pocTag} $${fmtPx(vp.poc)}` : `POC  $${fmtPx(vp.poc)}`,
            col: '#facc15', fill: '#161002', from: pocTag ? HEAT_X + HEAT_W : PROF_X })
          if (vp?.vah != null) items.push({ key: 'vah', y: yOf(vp.vah), txt: `VAH  $${fmtPx(vp.vah)}`, col: '#34d399', fill: '#02140c', from: PROF_X })
          if (vp?.val != null) items.push({ key: 'val', y: yOf(vp.val), txt: `VAL  $${fmtPx(vp.val)}`, col: '#f87171', fill: '#160505', from: PROF_X })
          if (hl.buyers)  items.push({ key: 'buyers',  y: yOf(hl.buyers.price),  txt: `BUYERS $${fmtPx(hl.buyers.price)}`,  col: '#fb923c', fill: '#1a0a02', from: HEAT_X + HEAT_W })
          if (hl.sellers) items.push({ key: 'sellers', y: yOf(hl.sellers.price), txt: `SELLERS $${fmtPx(hl.sellers.price)}`, col: '#38bdf8', fill: '#020c1a', from: HEAT_X + HEAT_W })
          const lo = top + CH / 2 + 4, hi = PH - CH / 2 - 1, step = CH + GAPY
          const lane = items.filter(c => c.y > top && c.y < PH).sort((a, b) => a.y - b.y).map(c => ({ ...c, ly: c.y }))
          lane.forEach((c, i) => { c.ly = Math.max(c.ly, lo, i ? lane[i - 1].ly + step : lo) })
          for (let i = lane.length - 1; i >= 0; i--) lane[i].ly = Math.min(lane[i].ly, i < lane.length - 1 ? lane[i + 1].ly - step : hi)
          const cx = PROF_X + PROF_W - CW
          lane.forEach(c => {
            out.push(
              <g key={c.key} pointerEvents="none">
                {Math.abs(c.ly - c.y) > 1 || c.from < cx ? (
                  <polyline points={`${c.from},${c.y} ${cx - 3},${c.y} ${cx},${c.ly}`} fill="none"
                    stroke={c.col} strokeWidth="0.7" opacity="0.75" />
                ) : null}
                <rect x={cx} y={c.ly - CH / 2} width={CW} height={CH} rx="2.5"
                  fill={c.fill} fillOpacity="0.93" stroke={c.col} strokeWidth="0.7" />
                <text x={cx + CW / 2} y={c.ly + 2} textAnchor="middle" fontSize="5.6" fontWeight="900"
                  fill={c.col} letterSpacing="0.2">{c.txt}</text>
              </g>
            )
          })
                    return out
        })()}

        {/* ── Live price line at last close ── */}
        {lastCloseY > PT && lastCloseY < PH && (
          <g pointerEvents="none">
            <line x1={PL} y1={lastCloseY} x2={VW - PR} y2={lastCloseY}
              stroke={priceColor} strokeWidth="1.2" strokeDasharray="3,4" opacity="0.9" />
            {/* faint continuation across the volume profile so you can see where price sits in it */}
            <line x1={PROF_X} y1={lastCloseY} x2={PROF_X + PROF_W} y2={lastCloseY}
              stroke="#ffffff" strokeWidth="0.8" strokeDasharray="2,3" opacity="0.55" />
          </g>
        )}

        {atr14 != null && (
          <g pointerEvents="none">
            <text x={VW - PR - 3} y={PH - 4}
              textAnchor="end" fontSize="7.5" fill="#475569" fontWeight="700">
              ATR {fmtPx(atr14)}
            </text>
          </g>
        )}

        {/* Reversal column glows — subtle background, no text badges */}

        {/* ── EMA 8 two-bar cross markers (entry/exit signals) ── */}
        {ema5Crosses.map((sig, i) => {
          const col    = sig.kind === 'bull' ? '#10b981' : '#ef4444'
          const shadow = sig.kind === 'bull' ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)'
          const barSpan = Math.abs(sig.xb - sig.xa) + bw * 2.2
          const bandX   = sig.xa - bw * 1.1

          // Circles sit below wick (bull) or above wick (bear), anchored tightly to each bar
          const circleR = 6.5
          const bullYa  = Math.min(sig.ya + circleR + 2, PH - circleR - 1)
          const bullYb  = Math.min(sig.yb + circleR + 2, PH - circleR - 1)
          const bearYa  = Math.max(sig.ya - circleR - 2, PT + circleR + 1)
          const bearYb  = Math.max(sig.yb - circleR - 2, PT + circleR + 1)
          const cya = sig.kind === 'bull' ? bullYa : bearYa
          const cyb = sig.kind === 'bull' ? bullYb : bearYb

          return (
            <g key={`ema5x-${i}`} pointerEvents="none">
              {/* Translucent band behind both bars */}
              <rect x={bandX} y={PT} width={barSpan} height={PH - PT}
                fill={shadow} rx="2" />

              {/* Connector line between the two circles */}
              <line x1={sig.xa} y1={cya} x2={sig.xb} y2={cyb}
                stroke={col} strokeWidth="1.2" strokeDasharray="2,2" opacity="0.5" />

              {/* Setup bar (i-1) — open dashed ring */}
              <circle cx={sig.xa} cy={cya} r={circleR}
                fill="none" stroke={col} strokeWidth="1.4" strokeDasharray="3,2" opacity="0.6" />

              {/* Confirming bar (i) — solid ring + inner dot */}
              <circle cx={sig.xb} cy={cyb} r={circleR}
                fill={col} fillOpacity="0.18" stroke={col} strokeWidth="2" opacity="0.95" />
              <circle cx={sig.xb} cy={cyb} r="2.5" fill={col} opacity="0.9" />

              {/* ENTRY / EXIT label */}
              <text
                x={sig.xb}
                y={sig.kind === 'bull' ? sig.labelY + 2 : sig.labelY - 2}
                textAnchor="middle"
                fontSize="7"
                fontWeight="900"
                fill={col}
                letterSpacing="0.4"
                opacity="0.9"
              >
                {sig.label}
              </text>
            </g>
          )
        })}

        {/* ── Pullback zone labels — pills drawn above the candles so they stay readable ── */}
        {pbZoneOn && (() => {
          const up   = pullback.isUptrend
          const col  = up ? '#10b981' : '#ef4444'
          const lx0  = (pbStart > 0 ? xOf(pbStart) : PL) + 6
          const yA   = yOf(pullback.zoneHi), yZ = yOf(pullback.zoneLo)
          const top  = Math.max(PT, yA), bot = Math.min(PH, yZ)
          const y618 = yOf(pullback.line618)
          const pill = (y, text, c, w, lx = Math.max(PL + 2, Math.min(lx0, laneLeft - 8 - w))) => (
            <g>
              <rect x={lx} y={y - 9} width={w} height={12} rx="2" fill="#050d1a" fillOpacity="0.88"
                stroke={c} strokeWidth="0.6" strokeOpacity="0.6" />
              <text x={lx + 5} y={y} fontSize="7.5" fontWeight="800" fill={c} letterSpacing="0.3">{text}</text>
            </g>
          )
          return (
            <g pointerEvents="none">
              {bot > top && pill(bot - top >= 14 ? top + 11 : top - 3, `${up ? 'CALL' : 'PUT'} ZONE 38.2–50%`, col, 106)}
              {y618 > PT + 10 && y618 < PH - 10 && pill(up ? y618 + 11 : y618 - 3, '61.8% — past here = avoid', '#f59e0b', 124)}
            </g>
          )
        })()}

        {/* ── A+ confluence spots — gold column + "A+" tag next to the pattern arrow ── */}
        {confluenceSpots.map((sp, k) => {
          const r = displayReversals.find(x => x.barI === sp.barI && x.kind === sp.kind)
          if (!r) return null
          const bull  = sp.kind === 'bull'
          const scale = r.volRatio >= 2.0 ? 1.45 : r.volRatio >= 1.5 ? 1.2 : r.volRatio < 0.8 ? 0.75 : 1.0
          const ht    = Math.round(11 * scale)
          const cy    = Math.max(PT + 20, Math.min(PH - 20, r.yMark))   // same anchor as the arrow
          const pw2 = 30, ph2 = 13
          let py = bull ? cy + 13 : cy - 13 - ph2 - 4
          if (bull && py + ph2 > PH) py = cy - ht - ph2 - 4
          if (!bull && py < PT) py = cy + ht + 4
          const px = Math.max(PL, Math.min(VW - PR - pw2, r.x - pw2 / 2))
          return (
            <g key={`spot-${k}`} style={{ cursor: 'pointer' }}
              onMouseEnter={e => setTooltip({ clientX: e.clientX, clientY: e.clientY, spot: sp })}
              onMouseLeave={() => setTooltip(null)}>
              <rect x={xOf(sp.barI) - bw / 2 - 3} y={PT} width={bw + 6} height={PH - PT}
                fill="#fbbf24" fillOpacity="0.05" rx="1" />
              <rect x={px} y={py} width={pw2} height={ph2} rx="3"
                fill="#140f02" stroke="#fbbf24" strokeWidth="1.1" />
              <text x={px + pw2 / 2} y={py + 9.5} textAnchor="middle" fontSize="8" fontWeight="900"
                fill="#fbbf24" letterSpacing="0.3">★ A+</text>
            </g>
          )
        })}

        {/* Pullback/Retracement detection kept for internal use; badges removed for chart clarity */}

        {/* ── Golden Cross / Death Cross — EMA 65 × EMA 200 ── */}
        {goldDeathCrosses.map((gc, i) => {
          const isGolden  = gc.kind === 'golden'
          const lineCol   = isGolden ? '#facc15' : '#ef4444'
          const bgCol     = isGolden ? '#1a1200' : '#1a0505'
          const label     = isGolden ? '★ GOLDEN ×' : '✖ DEATH ×'
          const badgeW    = 70
          const badgeH    = 14
          // Badge: golden at top of chart, death at bottom (so they don't overlap)
          const badgeY    = isGolden ? PT + 2 : PH - badgeH - 2
          const badgeX    = Math.max(PL + 1, Math.min(VW - PR - badgeW - 1, gc.x - badgeW / 2))
          return (
            <g key={`gdc-${i}`} pointerEvents="none">
              {/* Vertical line spanning full price area */}
              <line x1={gc.x} y1={PT} x2={gc.x} y2={PH}
                stroke={lineCol} strokeWidth="1.2" strokeDasharray="4,3" opacity="0.45" />
              {/* Dot at the EMA intersection point */}
              <circle cx={gc.x} cy={gc.crossY} r="4.5"
                fill={lineCol} opacity="0.9" stroke="#000" strokeWidth="0.8" />
              <circle cx={gc.x} cy={gc.crossY} r="2"
                fill="#000" opacity="0.7" />
              {/* Badge label */}
              <rect x={badgeX} y={badgeY} width={badgeW} height={badgeH} rx="3"
                fill={bgCol} stroke={lineCol} strokeWidth="1.1" />
              <text x={badgeX + badgeW / 2} y={badgeY + badgeH - 3.5}
                textAnchor="middle" fontSize="7.8" fill={lineCol} fontWeight="900" letterSpacing="0.3">
                {label}
              </text>
            </g>
          )
        })}

        {/* Trend strength lives in the top bar pill now (was a corner badge that got lost in the candles) */}

        {/* ── Volume Y-axis ticks (max and midpoint) ── */}
        {[1, 0.5].map(frac => {
          const vy  = PH + GAP + VH * (1 - frac)
          const vol = d.volMax * frac
          return (
            <g key={`vtick-${frac}`} pointerEvents="none">
              <line x1={PL - 4} y1={vy} x2={PL} y2={vy} stroke="#1e3456" strokeWidth="0.7" />
              <text x={PL - 6} y={vy + 3.2} textAnchor="end" fontSize="7.5" fill="#2e5070" fontWeight="600">
                {fmtVol(vol)}
              </text>
            </g>
          )
        })}

        {/* ── Volume panel — gradient bars; bars at/above their 20-bar average are bright, quiet bars dim ── */}
        {(() => {
          const vTop = PH + GAP, vBot = PH + GAP + VH
          const gid = k => `${priceClipId}-vol-${k}`
          const avgArr = d.volAvgArr ?? []
          // Latest bar that actually traded (the feed's final bar can carry 0 volume)
          let li = nb - 1
          while (li > 0 && !(v[li] > 0)) li--
          const lastV = v[li], lastAvg = avgArr[li]
          const rvol = lastAvg > 0 && lastV > 0 ? lastV / lastAvg : null
          const rvCol = rvol == null ? '#94a3b8' : rvol >= 1.5 ? '#fbbf24' : rvol >= 1 ? '#e2e8f0' : '#64748b'
          return (
            <g>
              <defs>
                {[['up', '#34d399'], ['dn', '#f87171']].map(([k, c]) => (
                  <linearGradient key={k} id={gid(k)} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={c} stopOpacity="1" />
                    <stop offset="100%" stopColor={c} stopOpacity="0.35" />
                  </linearGradient>
                ))}
                <filter id={gid('glow')} x="-5%" y="-50%" width="110%" height="200%">
                  <feGaussianBlur stdDeviation="1.4" />
                </filter>
              </defs>
              {/* Bars */}
              {v.map((vv, i) => {
                const bull     = candleC[i] >= (candleO[i] ?? candleC[i])
                const barH     = Math.max(1, (vv / d.volMax) * VH)
                const isSignal = signalBarSet.has(i)
                const isPre    = (showPreMarket && preMarketSet.has(i)) || (showAfterHours && afterHoursSet.has(i))
                const strong   = avgArr[i] > 0 && vv >= avgArr[i]
                const op       = isPre ? 0.25 : isSignal ? 1 : strong ? 0.9 : 0.38
                return (
                  <rect key={i}
                    x={xOf(i) - bw / 2} y={vBot - barH}
                    width={bw} height={barH} rx={Math.min(1, bw / 4)}
                    fill={`url(#${gid(bull ? 'up' : 'dn')})`}
                    opacity={op}
                  />
                )
              })}
              {/* 20-bar average — soft glow + crisp line */}
              {d.volAvgPoints.length > 1 && (
                <g pointerEvents="none">
                  <polyline points={d.volAvgPoints.join(' ')} fill="none" stroke="#a78bfa" strokeWidth="2.6"
                    opacity="0.35" filter={`url(#${gid('glow')})`} strokeLinejoin="round" strokeLinecap="round" />
                  <polyline points={d.volAvgPoints.join(' ')} fill="none" stroke="#c4b5fd" strokeWidth="1.2"
                    opacity="0.95" strokeLinejoin="round" strokeLinecap="round" />
                </g>
              )}
              {/* Panel label + legend (dark backing so tall bars never run through it) */}
              <rect x={PL + 2} y={vTop + 1.5} width={104} height={10} rx="2.5" fill="#03040c" fillOpacity="0.85" pointerEvents="none" />
              <text x={PL + 6} y={vTop + 9} fontSize="7" fill="#5d6f93" fontWeight="800" letterSpacing="0.5"
                pointerEvents="none">VOLUME</text>
              <line x1={PL + 46} y1={vTop + 6.5} x2={PL + 58} y2={vTop + 6.5} stroke="#c4b5fd" strokeWidth="1.3" pointerEvents="none" />
              <text x={PL + 61} y={vTop + 9} fontSize="6.5" fill="#7c86a8" fontWeight="700" pointerEvents="none">20-bar avg</text>
              {/* Right axis: average + relative volume of the latest bar */}
              <g pointerEvents="none">
                <rect x={AX_X} y={vTop} width={AXW} height={VH} fill="#03050f" />
                <line x1={AX_X} y1={vTop} x2={AX_X} y2={vBot} stroke="#16304e" strokeWidth="1" />
                <text x={AX_X + 5} y={vTop + 10} fontSize="6" fill="#5d6f93" fontWeight="800" letterSpacing="0.4">AVG</text>
                <text x={AX_X + AXW - 5} y={vTop + 10} textAnchor="end" fontSize="8" fill="#c4b5fd" fontWeight="800">
                  {lastAvg > 0 ? fmtVol(lastAvg) : '—'}
                </text>
                <text x={AX_X + 5} y={vTop + 25} fontSize="6" fill="#5d6f93" fontWeight="800" letterSpacing="0.4">RVOL</text>
                <rect x={AX_X + 4} y={vTop + 29} width={AXW - 8} height={15} rx="3"
                  fill={`${rvCol}22`} stroke={rvCol} strokeWidth="0.7" />
                <text x={AX_X + AXW / 2} y={vTop + 40} textAnchor="middle" fontSize="9.5" fill={rvCol} fontWeight="900">
                  {rvol != null ? `${rvol.toFixed(1)}×` : '—'}
                  <title>Relative volume: latest bar vs its 20-bar average</title>
                </text>
              </g>
            </g>
          )
        })()}

        {/* ── Comparison overlay ── */}
        {compareSegments?.length > 0 && (
          <g pointerEvents="none">
            {compareSegments.map((pts, i) => (
              <polyline key={`cmp-${i}`} points={pts} fill="none"
                stroke="#06b6d4" strokeWidth="1.8" strokeDasharray="6,3"
                strokeLinejoin="round" opacity="0.85" />
            ))}
            <text x={VW - PR - 6} y={PT + 14} textAnchor="end"
              fontSize="8" fill="#06b6d4" fontWeight="800" opacity="0.9">
              {compareLabel}
            </text>
            {compareDir && (
              <text x={VW - PR - 6} y={PT + 25} textAnchor="end"
                fontSize="7" fontWeight="700" opacity="0.9"
                fill={compareDir === 'converging' ? '#10b981' : '#f59e0b'}>
                {compareDir === 'converging' ? '↘ CONVERGING' : '↗ DIVERGING'}
              </text>
            )}
          </g>
        )}

        {/* ── Relative Strength vs SPY (pro mode only) ── */}
        {showRS && rsLinePoints.length > 1 && (
          <g pointerEvents="none">
            <polyline points={rsLinePoints.join(' ')} fill="none"
              stroke="#a3e635" strokeWidth="1.8" strokeLinejoin="round" opacity="0.85" />
            <text x={PL + 6} y={PH + GAP + 20} fontSize="7" fill="#a3e635" fontWeight="800" opacity="0.75">
              RS vs SPY
            </text>
            {/* Zero line (rel = 1.0) */}
            {(() => {
              const zeroY = PH + GAP + VH - (0.25 / 0.50) * VH
              return <line x1={PL} y1={zeroY} x2={VW - PR} y2={zeroY}
                stroke="#a3e635" strokeWidth="0.5" strokeDasharray="3,3" opacity="0.30" />
            })()}
          </g>
        )}

        {/* Volume spike callouts (pro mode only) */}
        {volSpikes.map((sp, i) => (
          <g key={`vspike-${i}`} pointerEvents="none">
            <rect x={sp.x - 11} y={sp.vy - 12} width={22} height={10} rx="5"
              fill="#1a1405" stroke="#fbbf24" strokeWidth="0.7" opacity="0.95" />
            <text x={sp.x} y={sp.vy - 4.4} textAnchor="middle" fontSize="6.5" fill="#fcd34d" fontWeight="900">
              {sp.mult}×
            </text>
          </g>
        ))}

        {/* X-axis separator */}
        <line x1={PL} y1={PH + GAP - 1} x2={VW - PR} y2={PH + GAP - 1}
          stroke="#0e1e30" strokeWidth="0.5" />

        {/* ── RSI sub-panel ── */}
        {showRSI && (() => {
          const yRSI = v => RSI_Y + (1 - Math.max(0, Math.min(100, v)) / 100) * RSI_H
          const y70  = yRSI(70), y30 = yRSI(30)

          // Overbought (RSI > 70) fill segments
          const obPolys = []
          let obSeg = null
          rsiArr.forEach((v, i) => {
            if (v != null && v >= 70) {
              if (!obSeg) obSeg = { xs: [], rsiYs: [] }
              obSeg.xs.push(xOf(i)); obSeg.rsiYs.push(yRSI(v))
            } else if (obSeg) { obPolys.push(obSeg); obSeg = null }
          })
          if (obSeg) obPolys.push(obSeg)

          // Oversold (RSI < 30) fill segments
          const osPolys = []
          let osSeg = null
          rsiArr.forEach((v, i) => {
            if (v != null && v <= 30) {
              if (!osSeg) osSeg = { xs: [], rsiYs: [] }
              osSeg.xs.push(xOf(i)); osSeg.rsiYs.push(yRSI(v))
            } else if (osSeg) { osPolys.push(osSeg); osSeg = null }
          })
          if (osSeg) osPolys.push(osSeg)

          const rsiPts = rsiArr
            .map((v, i) => v != null ? `${xOf(i).toFixed(1)},${yRSI(v).toFixed(1)}` : null)
            .filter(Boolean).join(' ')

          const lastRSI = [...rsiArr].reverse().find(v => v != null)
          const rsiCol = lastRSI == null ? '#60a5fa'
            : lastRSI >= 70 ? '#ef4444' : lastRSI <= 30 ? '#10b981' : '#60a5fa'

          return (
            <>
              {/* Panel background, zone tints (≥70 overbought, ≤30 oversold) and top separator */}
              <rect x={PL} y={RSI_Y} width={VW - PL - PR} height={RSI_H} fill="#03040c" />
              <rect x={PL} y={RSI_Y} width={VW - PL - PR} height={y70 - RSI_Y} fill="#ef4444" fillOpacity="0.045" />
              <rect x={PL} y={y30} width={VW - PL - PR} height={RSI_Y + RSI_H - y30} fill="#10b981" fillOpacity="0.045" />
              <line x1={PL} y1={RSI_Y} x2={VW - PR} y2={RSI_Y} stroke="#10182e" strokeWidth="0.8" />

              {/* Guides at 70 / 50 / 30 */}
              <line x1={PL} y1={y70} x2={VW - PR} y2={y70} stroke="#ef4444" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="4,3" />
              <line x1={PL} y1={yRSI(50)} x2={VW - PR} y2={yRSI(50)} stroke="#64748b" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="2,4" />
              <line x1={PL} y1={y30} x2={VW - PR} y2={y30} stroke="#10b981" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="4,3" />

              {/* Y-axis level labels */}
              {[{ v: 70, col: '#f87171' }, { v: 50, col: '#64748b' }, { v: 30, col: '#34d399' }].map(({ v, col }) => (
                <text key={v} x={PL - 4} y={yRSI(v) + 3} textAnchor="end"
                  fontSize="7" fill={col} fillOpacity="0.75" fontWeight="700">{v}</text>
              ))}

              {/* Overbought fills (RSI line → 70 line, red) */}
              {obPolys.map((seg, i) => {
                const fwd = seg.xs.map((x, j) => `${x.toFixed(1)},${seg.rsiYs[j].toFixed(1)}`).join(' ')
                const rev = [...seg.xs].reverse().map(x => `${x.toFixed(1)},${y70.toFixed(1)}`).join(' ')
                return <polygon key={`ob-${i}`} points={`${fwd} ${rev}`}
                  fill="#ef4444" opacity="0.22" pointerEvents="none" />
              })}

              {/* Oversold fills (30 line → RSI line, green) */}
              {osPolys.map((seg, i) => {
                const fwd = seg.xs.map(x => `${x.toFixed(1)},${y30.toFixed(1)}`).join(' ')
                const rev = [...seg.xs].reverse().map((x, ri) =>
                  `${x.toFixed(1)},${[...seg.rsiYs].reverse()[ri].toFixed(1)}`).join(' ')
                return <polygon key={`os-${i}`} points={`${fwd} ${rev}`}
                  fill="#10b981" opacity="0.22" pointerEvents="none" />
              })}

              {/* RSI line — colour follows the zone it is in (red ≥70, blue between, green ≤30), with a soft glow */}
              {rsiPts && (() => {
                const z70 = ((y70 - RSI_Y) / RSI_H).toFixed(4), z30 = ((y30 - RSI_Y) / RSI_H).toFixed(4)
                const lg = `${priceClipId}-rsi-line`, gl = `${priceClipId}-rsi-glow`
                return (
                  <g pointerEvents="none">
                    <defs>
                      <linearGradient id={lg} gradientUnits="userSpaceOnUse" x1="0" y1={RSI_Y} x2="0" y2={RSI_Y + RSI_H}>
                        <stop offset="0" stopColor="#f87171" /><stop offset={z70} stopColor="#f87171" />
                        <stop offset={z70} stopColor="#60a5fa" /><stop offset={z30} stopColor="#60a5fa" />
                        <stop offset={z30} stopColor="#34d399" /><stop offset="1" stopColor="#34d399" />
                      </linearGradient>
                      <filter id={gl} x="-5%" y="-50%" width="110%" height="200%">
                        <feGaussianBlur stdDeviation="1.3" />
                      </filter>
                    </defs>
                    <polyline points={rsiPts} fill="none" stroke={`url(#${lg})`} strokeWidth="2.6"
                      opacity="0.35" filter={`url(#${gl})`} strokeLinejoin="round" />
                    <polyline points={rsiPts} fill="none" stroke={`url(#${lg})`}
                      strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />
                  </g>
                )
              })()}

              {/* ── RSI Divergences ── */}
              {rsiDivs.map((div, i) => {
                const col   = div.kind === 'bull' ? '#10b981' : '#ef4444'
                const yRSIA = yRSI(div.rsiA), yRSIB = yRSI(div.rsiB)
                const xA = xOf(div.iA), xB = xOf(div.iB)
                const priceYA = yOf(div.kind === 'bull' ? l[div.iA] : h[div.iA])
                const priceYB = yOf(div.kind === 'bull' ? l[div.iB] : h[div.iB])
                const labelY  = div.kind === 'bull' ? yRSIB + 9 : yRSIB - 3
                return (
                  <g key={`rdiv-${i}`} pointerEvents="none">
                    {/* Faint price-area divergence line */}
                    <line x1={xA} y1={priceYA} x2={xB} y2={priceYB}
                      stroke={col} strokeWidth="0.9" strokeDasharray="4,2" opacity="0.30" />
                    {/* RSI-panel divergence line */}
                    <line x1={xA} y1={yRSIA} x2={xB} y2={yRSIB}
                      stroke={col} strokeWidth="1.3" strokeDasharray="4,2" opacity="0.75" />
                    {/* Endpoint dots */}
                    <circle cx={xA} cy={yRSIA} r="2" fill={col} opacity="0.70" />
                    <circle cx={xB} cy={yRSIB} r="2.5" fill={col} stroke="#0d1f33" strokeWidth="0.7" opacity="0.85" />
                    {/* Tiny inline label — no background box */}
                    <text x={xB + 3} y={labelY} fontSize="6" fill={col} fontWeight="700" opacity="0.75">
                      {div.kind === 'bull' ? '↑div' : '↓div'}
                    </text>
                  </g>
                )
              })}

              {/* Panel label + live state */}
              {(() => {
                const st = lastRSI == null ? null
                  : lastRSI >= 70 ? ['OVERBOUGHT', '#f87171'] : lastRSI <= 30 ? ['OVERSOLD', '#34d399']
                  : lastRSI >= 50 ? ['ABOVE 50 · bullish momentum', '#60a5fa'] : ['BELOW 50 · bearish momentum', '#93a3c0']
                const lblW = 34 + (st ? st[0].length * 3.9 + 6 : 0)
                return (
                  <g pointerEvents="none">
                  <rect x={PL + 2} y={RSI_Y + 1.5} width={lblW} height={10} rx="2.5" fill="#03040c" fillOpacity="0.88" />
                  <text x={PL + 6} y={RSI_Y + 9} fontSize="7" fontWeight="800" letterSpacing="0.4">
                    <tspan fill="#5d6f93">RSI 14</tspan>
                    {st && <tspan dx="6" fill={st[1]} fontSize="6.5">{st[0]}</tspan>}
                  </text>
                  </g>
                )
              })()}

              {/* Current RSI value badge on right */}
              {lastRSI != null && (() => {
                const ry = Math.max(RSI_Y + 1, Math.min(RSI_Y + RSI_H - 13, yRSI(lastRSI) - 6))
                return (
                  <g pointerEvents="none">
                    <polygon points={`${AX_X},${ry + 6} ${AX_X + 5},${ry} ${AX_X + 5},${ry + 12}`} fill={rsiCol} />
                    <rect x={AX_X + 4} y={ry} width={AXW - 8} height={12} rx="2.5" fill={rsiCol} />
                    <text x={AX_X + 4 + (AXW - 8) / 2} y={ry + 9}
                      textAnchor="middle" fontSize="8.5" fill="#0b1220" fontWeight="900">
                      {lastRSI.toFixed(1)}
                    </text>
                  </g>
                )
              })()}

              {/* RSI crosshair readout */}
              {crosshair && hov?.rsi != null && (() => {
                const ry  = yRSI(hov.rsi)
                const col = hov.rsi >= 70 ? '#ef4444' : hov.rsi <= 30 ? '#10b981' : '#60a5fa'
                return (
                  <g pointerEvents="none">
                    <circle cx={crosshair.sx} cy={ry} r="3.5"
                      fill={col} stroke="#ffffff" strokeWidth="0.8" opacity="0.9" />
                    <rect x={1} y={ry - 7} width={PL - 3} height={13} rx="2"
                      fill="#0f172a" opacity="0.88" />
                    <text x={PL - 5} y={ry + 3.5} textAnchor="end"
                      fontSize="8" fill={col} fontWeight="700">
                      {hov.rsi.toFixed(1)}
                    </text>
                  </g>
                )
              })()}
            </>
          )
        })()}

        {/* ── MACD sub-panel (12·26·9) — thick gradient histogram, glowing MACD line, signal line ── */}
        {showMACD && (() => {
          const s0 = d.s, W = VW - PL - PR
          const mArr = macdAll.macd.slice(s0, s0 + nb)
          const sArr = macdAll.signal.slice(s0, s0 + nb)
          const hArr = macdAll.hist.slice(s0, s0 + nb)
          const vals = [...mArr, ...sArr, ...hArr].filter(v => v != null && isFinite(v))
          const mx = vals.length ? Math.max(...vals.map(Math.abs)) || 1 : 1
          const mid = MACD_Y + MACD_H / 2, half = MACD_H / 2 - 5
          const yM = v => mid - (v / mx) * half
          // Histogram gets its own scale (same zero line) so the bars stay bold even when the
          // MACD / signal lines swing much wider than their difference
          const hVals = hArr.filter(v => v != null && isFinite(v))
          const hMx = hVals.length ? Math.max(...hVals.map(Math.abs)) || 1 : 1
          const yH = v => mid - (v / hMx) * half * 0.9
          const fmtM = v => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3)
          const seg = arr => {   // null-safe polyline segments
            const out = [], cur = []
            arr.forEach((v, i) => {
              if (v == null || !isFinite(v)) { if (cur.length > 1) out.push(cur.join(' ')); cur.length = 0 }
              else cur.push(`${xOf(i).toFixed(1)},${yM(v).toFixed(1)}`)
            })
            if (cur.length > 1) out.push(cur.join(' '))
            return out
          }
          const id = k => `${priceClipId}-macd-${k}`
          const barW = Math.max(1.2, bw * 0.92)
          // Histogram tone: bright while momentum builds, dim while it fades
          const tone = i => {
            const v = hArr[i], pv = i > 0 ? hArr[i - 1] : null
            if (v == null) return null
            const grow = pv == null || Math.abs(v) >= Math.abs(pv)
            return v >= 0 ? (grow ? 'pu' : 'pd') : (grow ? 'nu' : 'nd')
          }
          // Signal-line crosses in view (last 6)
          const crosses = []
          for (let i = 1; i < nb; i++) {
            const a = hArr[i - 1], b = hArr[i]
            if (a != null && b != null && ((a < 0 && b >= 0) || (a > 0 && b <= 0))) crosses.push({ i, bull: b >= 0 })
          }
          const lastI = (() => { for (let i = nb - 1; i >= 0; i--) if (hArr[i] != null) return i; return -1 })()
          const lastM = lastI >= 0 ? mArr[lastI] : null, lastH = lastI >= 0 ? hArr[lastI] : null
          const prevH = lastI > 0 ? hArr[lastI - 1] : null
          const bullish = lastH != null && lastH >= 0
          const building = lastH != null && prevH != null && Math.abs(lastH) >= Math.abs(prevH)
          const stTxt = lastH == null ? null
            : `${bullish ? 'BULLISH' : 'BEARISH'} · ${building ? 'momentum building' : 'momentum fading'} · ${lastM >= 0 ? 'above 0' : 'below 0'}`
          const stCol = lastH == null ? '#5d6f93' : bullish ? (building ? '#00ffa3' : '#34d399') : (building ? '#ff3d6e' : '#fb7185')
          const badgeCol = bullish ? '#10b981' : '#ef4444'
          const hovI = crosshair && hov ? hov.i : null
          return (
            <g pointerEvents="none">
              <defs>
                {/* Histogram gradients — solid at the tip, fading toward the zero line */}
                <linearGradient id={id('pu')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#00ffa3" stopOpacity="0.95" /><stop offset="1" stopColor="#00ffa3" stopOpacity="0.25" /></linearGradient>
                <linearGradient id={id('pd')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#10b981" stopOpacity="0.55" /><stop offset="1" stopColor="#10b981" stopOpacity="0.12" /></linearGradient>
                <linearGradient id={id('nu')} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff3d6e" stopOpacity="0.95" /><stop offset="1" stopColor="#ff3d6e" stopOpacity="0.25" /></linearGradient>
                <linearGradient id={id('nd')} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ef4444" stopOpacity="0.55" /><stop offset="1" stopColor="#ef4444" stopOpacity="0.12" /></linearGradient>
                <linearGradient id={id('bg')} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#10b981" stopOpacity="0.05" /><stop offset="0.5" stopColor="#03040c" stopOpacity="0" />
                  <stop offset="1" stopColor="#ef4444" stopOpacity="0.05" />
                </linearGradient>
                <filter id={id('glow')} x="-5%" y="-50%" width="110%" height="200%"><feGaussianBlur stdDeviation="1.4" /></filter>
              </defs>

              {/* Panel background (faint green above zero, red below) + top separator */}
              <rect x={PL} y={MACD_Y} width={W} height={MACD_H} fill="#03040c" />
              <rect x={PL} y={MACD_Y} width={W} height={MACD_H} fill={`url(#${id('bg')})`} />
              <line x1={PL} y1={MACD_Y} x2={VW - PR} y2={MACD_Y} stroke="#10182e" strokeWidth="0.8" />
              <line x1={PL} y1={mid} x2={VW - PR} y2={mid} stroke="#64748b" strokeOpacity="0.4" strokeWidth="0.6" strokeDasharray="2,4" />
              <text x={PL - 4} y={mid + 3} textAnchor="end" fontSize="7" fill="#64748b" fillOpacity="0.75" fontWeight="700">0</text>

              {/* Histogram */}
              {hArr.map((v, i) => {
                const t = tone(i)
                if (!t) return null
                const y = yH(v), top = Math.min(y, mid), hgt = Math.max(0.8, Math.abs(y - mid))
                return <rect key={`mh-${i}`} x={xOf(i) - barW / 2} y={top} width={barW} height={hgt} rx={barW > 3 ? 1 : 0} fill={`url(#${id(t)})`} />
              })}

              {/* Signal line (orange), MACD line (cyan, glowing) */}
              {seg(sArr).map((pts, k) => (
                <polyline key={`ms-${k}`} points={pts} fill="none" stroke="#fb923c" strokeWidth="1.1" opacity="0.9" strokeLinejoin="round" />
              ))}
              {seg(mArr).map((pts, k) => (
                <g key={`mm-${k}`}>
                  <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="2.8" opacity="0.35" filter={`url(#${id('glow')})`} strokeLinejoin="round" />
                  <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />
                </g>
              ))}

              {/* Signal-line crosses */}
              {crosses.slice(-6).map(c => {
                const col = c.bull ? '#00ffa3' : '#ff3d6e', y = yM(mArr[c.i] ?? 0)
                return (
                  <g key={`mx-${c.i}`}>
                    <circle cx={xOf(c.i)} cy={y} r="3.6" fill={col} opacity="0.25" filter={`url(#${id('glow')})`} />
                    <circle cx={xOf(c.i)} cy={y} r="2.1" fill={col} stroke="#03040c" strokeWidth="0.6" />
                  </g>
                )
              })}

              {/* Panel label + live state */}
              {(() => {
                const lblW = 50 + (stTxt ? stTxt.length * 3.55 + 6 : 0)
                return (
                  <g>
                    <rect x={PL + 2} y={MACD_Y + 1.5} width={lblW} height={10} rx="2.5" fill="#03040c" fillOpacity="0.88" />
                    <text x={PL + 6} y={MACD_Y + 9} fontSize="7" fontWeight="800" letterSpacing="0.4">
                      <tspan fill="#5d6f93">MACD 12·26·9</tspan>
                      {stTxt && <tspan dx="6" fill={stCol} fontSize="6.5">{stTxt}</tspan>}
                    </text>
                  </g>
                )
              })()}

              {/* Legend (right of the label area) */}
              <g>
                <line x1={VW - PR - 62} y1={MACD_Y + 6.5} x2={VW - PR - 54} y2={MACD_Y + 6.5} stroke="#38bdf8" strokeWidth="1.4" />
                <text x={VW - PR - 51} y={MACD_Y + 8.8} fontSize="6" fill="#7dd3fc" fontWeight="700">MACD</text>
                <line x1={VW - PR - 30} y1={MACD_Y + 6.5} x2={VW - PR - 22} y2={MACD_Y + 6.5} stroke="#fb923c" strokeWidth="1.2" />
                <text x={VW - PR - 19} y={MACD_Y + 8.8} fontSize="6" fill="#fdba74" fontWeight="700">SIG</text>
              </g>

              {/* Current MACD value badge on the axis */}
              {lastM != null && (() => {
                const ry = Math.max(MACD_Y + 1, Math.min(MACD_Y + MACD_H - 13, yM(lastM) - 6))
                return (
                  <g>
                    <polygon points={`${AX_X},${ry + 6} ${AX_X + 5},${ry} ${AX_X + 5},${ry + 12}`} fill={badgeCol} />
                    <rect x={AX_X + 4} y={ry} width={AXW - 8} height={12} rx="2.5" fill={badgeCol} />
                    <text x={AX_X + 4 + (AXW - 8) / 2} y={ry + 9} textAnchor="middle" fontSize="8.5" fill="#0b1220" fontWeight="900">
                      {fmtM(lastM)}
                    </text>
                  </g>
                )
              })()}

              {/* Crosshair readout */}
              {hovI != null && mArr[hovI] != null && (() => {
                const y = yM(mArr[hovI]), hv = hArr[hovI]
                const col = hv == null ? '#38bdf8' : hv >= 0 ? '#00ffa3' : '#ff3d6e'
                return (
                  <g>
                    <circle cx={crosshair.sx} cy={y} r="3.2" fill="#38bdf8" stroke="#ffffff" strokeWidth="0.8" opacity="0.9" />
                    <rect x={1} y={y - 7} width={PL - 3} height={13} rx="2" fill="#0f172a" opacity="0.88" />
                    <text x={PL - 5} y={y + 3.5} textAnchor="end" fontSize="7.5" fill={col} fontWeight="700">{fmtM(mArr[hovI])}</text>
                  </g>
                )
              })()}
            </g>
          )
        })()}

        {/* X-axis date labels */}
        {xLabels.map(({ x, label, isPrimary }, i) => (
          <g key={i} pointerEvents="none">
            {/* Separator line through volume area */}
            <line x1={x} y1={PH + GAP} x2={x} y2={PH + GAP + VH}
              stroke={isPrimary ? '#182e48' : '#0c1c2e'} strokeWidth={isPrimary ? 0.8 : 0.5} />
            {/* Tick mark below RSI panel */}
            <line x1={x} y1={panelBottom + 1} x2={x} y2={panelBottom + (isPrimary ? 6 : 4)}
              stroke={isPrimary ? '#2a4a6a' : '#182438'} strokeWidth={isPrimary ? 1.2 : 0.8} />
            {/* Label text */}
            <text x={x} y={panelBottom + (isPrimary ? 15 : 14)}
              textAnchor="middle"
              fontSize={isPrimary ? 8.5 : 7.5}
              fill={isPrimary ? '#6a8aaa' : '#3a5a74'}
              fontWeight={isPrimary ? 700 : 600}
              letterSpacing="0.2">
              {label}
            </text>
          </g>
        ))}

        {/* "TODAY" badge under the last bar when viewing live */}
        {isToday && isLive && (
          <g>
            <rect x={lastBarX - 17} y={PH + GAP + 1} width={34} height={11} rx="2"
              fill="#1e3a6e" opacity="0.88" />
            <text x={lastBarX} y={PH + GAP + 9.5}
              textAnchor="middle" fontSize="7" fill="#60a5fa" fontWeight="800" letterSpacing="0.5">
              TODAY
            </text>
          </g>
        )}

        {/* ── User drawings ── */}
        {curLines.map((ln, i) => {
          if (ln.type === 'hline') {
            const y = d.yOf(ln.price)
            if (y < PT || y > PH) return null
            return (
              <g key={`dl-${i}`} style={{ cursor: drawTool === 'erase' ? 'pointer' : 'default' }}
                onClick={drawTool === 'erase' ? () => setDrawings(prev => ({ ...prev, [curKey]: curLines.filter((_, j) => j !== i) })) : undefined}>
                <line x1={PL} y1={y} x2={VW - PR} y2={y}
                  stroke={ln.color} strokeWidth="1.2" strokeDasharray="6,3" opacity="0.85" />
                <rect x={VW - PR - 54} y={y - 9} width={52} height={13} rx="2" fill="#040b16" opacity="0.9" />
                <text x={VW - PR - 5} y={y} textAnchor="end" fontSize="8" fill={ln.color} fontWeight="700">
                  ${ln.price.toFixed(2)}
                </text>
              </g>
            )
          }
          if (ln.type === 'trend') {
            return (
              <g key={`dl-${i}`} style={{ cursor: drawTool === 'erase' ? 'pointer' : 'default' }}
                onClick={drawTool === 'erase' ? () => setDrawings(prev => ({ ...prev, [curKey]: curLines.filter((_, j) => j !== i) })) : undefined}>
                <line x1={ln.x1} y1={ln.y1} x2={ln.x2} y2={ln.y2}
                  stroke={ln.color} strokeWidth="1.4" opacity="0.8" />
                <circle cx={ln.x1} cy={ln.y1} r="3" fill={ln.color} opacity="0.7" />
                <circle cx={ln.x2} cy={ln.y2} r="3" fill={ln.color} opacity="0.7" />
              </g>
            )
          }
          return null
        })}
        {/* In-progress trendline draft */}
        {draftLine && (
          <line x1={draftLine.x1} y1={draftLine.y1} x2={draftLine.x2} y2={draftLine.y2}
            stroke="#60a5fa" strokeWidth="1.2" strokeDasharray="4,3" opacity="0.6" pointerEvents="none" />
        )}

        {/* ── Right-axis tags: live price (with bar-close countdown) + EMA values ── */}
        {(() => {
          const inRange = v => v != null && isFinite(v) && v > d.priceMin && v < d.priceMax
          const tags = []
          // Live price tag — coloured by direction; clamped to the edge if price is off-screen
          if (lastClose != null && isFinite(lastClose)) {
            let closeMs = null
            const tfSec = TF_SEC[timeframe]
            const lastTs = timestamps?.[timestamps.length - 1]
            if (tfSec && lastTs && isLive) {
              const ses = getMarketSession()
              if (ses.session === 'open') {
                const sessionCloseMs = Math.floor(Date.now() / 60000) * 60000 + (ses.closeMin - ses.minutes) * 60000
                closeMs = Math.min((lastTs + tfSec) * 1000, sessionCloseMs)
                if (closeMs - Date.now() > tfSec * 1000) closeMs = null
              }
            }
            const off = lastCloseY < PT ? 'up' : lastCloseY > PH ? 'down' : null
            tags.push({ key: 'px', y: Math.max(PT + 9, Math.min(PH - 9, lastCloseY)), h: closeMs ? 28 : 18, prio: 0,
              fill: priceColor, text: (off === 'up' ? '▲ ' : off === 'down' ? '▼ ' : '') + fmtTag(lastClose),
              fg: '#ffffff', closeMs, title: 'Last price' })
          }
          const emaSrc = [
            [FAST_EMA, hov ? hov.e5   : e5[nb - 1],   showEntryEmas],
            [15,       hov ? hov.e15  : e15[nb - 1],  showEntryEmas],
            [30,       hov ? hov.e30  : e30[nb - 1],  showEntryEmas],
            [65,       hov ? hov.e65  : e65[nb - 1],  showTrendEmas],
            [200,      hov ? hov.e200 : e200[nb - 1], showTrendEmas],
          ]
          for (const [p, val, grp] of emaSrc) {
            if (!grp || hiddenEmas.has(p) || !inRange(val)) continue
            const st = EMA_STYLE[p === FAST_EMA ? 8 : p]
            tags.push({ key: `ema-${p}`, y: yOf(val), h: 12, prio: 3, fill: st.col, text: fmtTag(val),
              fg: '#0b1220', title: `EMA ${p}${hov ? ' at cursor' : ''}` })
          }
          railLevels.forEach(r => tags.push({ ...r, h: 11, lvl: true }))
          // Placement: the price tag stays at its true price. Other tags stack outward from it
          // (above / below); a side that runs out of room drops its least important tags.
          const GAP = 1
          const pxTag = tags.find(t => t.key === 'px')
          const fit = (group, avail) => {
            const keep = [], byPrio = [...group].sort((a, b) => (a.prio ?? 3) - (b.prio ?? 3))
            let used = 0
            for (const t of byPrio) { if (used + t.h + GAP <= avail) { keep.push(t); used += t.h + GAP } }
            return keep
          }
          let placed
          if (pxTag) {
            const py = pxTag.y, others = tags.filter(t => t !== pxTag)
            const isAbove = t => t.edge ? t.edge === 'up' : t.y !== py ? t.y < py : (t.px ?? 0) > (lastClose ?? 0)
            const above = fit(others.filter(isAbove), py - pxTag.h / 2 - PT)
            const below = fit(others.filter(t => !isAbove(t)), PH - (py + pxTag.h / 2))
            above.sort((a, b) => b.y - a.y)
            let e = py - pxTag.h / 2
            above.forEach(t => { t.ly = Math.min(t.y, e - GAP - t.h / 2); e = t.ly - t.h / 2 })
            above.sort((a, b) => a.ly - b.ly)
            e = PT
            above.forEach(t => { t.ly = Math.max(t.ly, e + t.h / 2); e = t.ly + t.h / 2 + GAP })
            below.sort((a, b) => a.y - b.y)
            e = py + pxTag.h / 2
            below.forEach(t => { t.ly = Math.max(t.y, e + GAP + t.h / 2); e = t.ly + t.h / 2 })
            below.sort((a, b) => b.ly - a.ly)
            e = PH
            below.forEach(t => { t.ly = Math.min(t.ly, e - t.h / 2); e = t.ly - t.h / 2 - GAP })
            pxTag.ly = py
            placed = [...above, ...below, pxTag]
          } else {
            placed = fit(tags, PH - PT).sort((a, b) => a.y - b.y)
            let e = PT
            placed.forEach(t => { t.ly = Math.max(t.y, e + t.h / 2); e = t.ly + t.h / 2 + GAP })
            e = PH
            ;[...placed].reverse().forEach(t => { t.ly = Math.min(t.ly, e - t.h / 2); e = t.ly - t.h / 2 - GAP })
          }
          // Draw order: levels, then EMAs, then the price tag on top
          const ordered = [...placed.filter(t => t.lvl), ...placed.filter(t => !t.lvl && t.key !== 'px'), ...placed.filter(t => t.key === 'px')]
          const TW = AXW - 3
          return (
            <g pointerEvents="none">
              {ordered.map(t => {
                if (t.lvl) {
                  const moved = !t.edge && Math.abs(t.ly - t.y) > 1
                  return (
                    <g key={t.key} pointerEvents={t.tip ? 'all' : 'none'} opacity={t.prio >= 5 ? 0.85 : 1}>
                      <title>{t.tip ?? `${t.label} ${t.val}`}</title>
                      {moved && (
                        <polyline points={`${AX_X - 10},${t.y} ${AX_X - 5},${t.y} ${AX_X},${t.ly}`} fill="none"
                          stroke={t.col} strokeWidth="0.7" opacity="0.75" />
                      )}
                      <rect x={AX_X + 1} y={t.ly - t.h / 2} width={TW - 1} height={t.h} rx="2"
                        fill="#060a14" fillOpacity="0.96" stroke={t.col} strokeWidth="0.7" strokeOpacity="0.85"
                        strokeDasharray={t.edge ? '2,1.5' : undefined} />
                      <rect x={AX_X + 1} y={t.ly - t.h / 2} width={2.2} height={t.h} rx="1" fill={t.col} />
                      <text x={AX_X + 6} y={t.ly + 2.4} fontSize="6.6" fontWeight="900" fill={t.col} letterSpacing="0.2">{t.label}</text>
                      {t.val && (
                        <text x={AX_X + TW - 3} y={t.ly + 2.4} textAnchor="end" fontSize="6.8" fontWeight="700"
                          fill="#cbd5e1" fontFamily="monospace">{t.val}</text>
                      )}
                    </g>
                  )
                }
                const isPx = t.key === 'px'
                return (
                  <g key={t.key}>
                    <title>{t.title}</title>
                    {isPx && (
                      <rect x={AX_X - 2} y={t.ly - t.h / 2 - 2} width={TW + 4} height={t.h + 4} rx="3"
                        fill={t.fill} opacity="0.55" filter={`url(#${priceClipId}-pglow)`} />
                    )}
                    <path d={`M${AX_X - (isPx ? 6 : 4)},${t.ly} L${AX_X},${t.ly - (isPx ? 6 : 4)} L${AX_X},${t.ly + (isPx ? 6 : 4)} Z`} fill={t.fill} />
                    <rect x={AX_X} y={t.ly - t.h / 2} width={TW} height={t.h} rx="2" fill={t.fill}
                      stroke={isPx ? '#ffffff' : 'none'} strokeWidth={isPx ? 0.8 : 0} strokeOpacity="0.85" />
                    {isPx && t.closeMs ? (
                      <>
                        <text x={AX_X + TW / 2} y={t.ly - 3} textAnchor="middle" fontSize="12"
                          fill={t.fg} fontWeight="900" fontFamily="monospace">{t.text}</text>
                        <BarCountdown closeMs={t.closeMs} x={AX_X + TW / 2} y={t.ly + 10} fill="#e2f3ff" />
                      </>
                    ) : (
                      <text x={AX_X + TW / 2} y={t.ly + (isPx ? 4.2 : 3)} textAnchor="middle"
                        fontSize={isPx ? 12 : 8.5} fill={t.fg} fontWeight={isPx ? 900 : 800} fontFamily="monospace">{t.text}</text>
                    )}
                  </g>
                )
              })}
            </g>
          )
        })()}

        {/* ── Crosshair (always on top) ── */}
        {crosshair && (() => {
          // Build EMA label list for collision avoidance
          const emaInfo = [
            { val: hov?.e5,   col: '#f472b6', name: `E${FAST_EMA}` },
            { val: hov?.e15,  col: '#84cc16', name: 'E15'  },
            { val: hov?.e30,  col: '#06b6d4', name: 'E30'  },
            { val: hov?.e65,  col: '#a855f7', name: 'E65'  },
            { val: hov?.e200, col: '#eab308', name: 'E200' },
            { val: hov?.vwap, col: '#ffffff', name: 'VWAP' },
          ].filter(e => e.val != null && e.val > d.priceMin && e.val < d.priceMax)

          const MIN_GAP = 13
          const lbls = emaInfo
            .map(e => ({ ...e, dotY: yOf(e.val), labelY: yOf(e.val) }))
            .sort((a, b) => a.labelY - b.labelY)
          for (let i = 1; i < lbls.length; i++) {
            if (lbls[i].labelY - lbls[i - 1].labelY < MIN_GAP)
              lbls[i].labelY = lbls[i - 1].labelY + MIN_GAP
          }

          return (
            <g pointerEvents="none">
              <line x1={crosshair.sx} y1={PT} x2={crosshair.sx} y2={panelBottom}
                stroke="#60a5fa" strokeWidth="0.7" strokeDasharray="4,3" opacity="0.45" />
              <line x1={PL} y1={crosshair.sy} x2={VW - PR} y2={crosshair.sy}
                stroke="#60a5fa" strokeWidth="0.7" strokeDasharray="4,3" opacity="0.45" />

              {/* Price crosshair label */}
              {crosshairPx != null && crosshair.sy >= PT && crosshair.sy <= PH && (
                <>
                  <rect x={AX_X} y={crosshair.sy - 8} width={AXW - 2} height={16} rx="2" fill="#1d4ed8" stroke="#93c5fd" strokeWidth="0.6" />
                  <text x={AX_X + (AXW - 2) / 2} y={crosshair.sy + 3.8}
                    textAnchor="middle" fontSize="10.5" fill="#ffffff" fontWeight="800" fontFamily="monospace">
                    {fmtTag(crosshairPx)}
                  </text>
                </>
              )}

              {/* Candle center dot */}
              {hov && (
                <circle cx={crosshair.sx} cy={yOf(hov.c)} r="3.5"
                  fill={hov.bull ? '#00c77a' : '#ff4d4d'}
                  stroke="#ffffff" strokeWidth="0.8" opacity="0.95" />
              )}

              {/* EMA dots on the line + Y-axis labels */}
              {hov && lbls.map(({ val, col, name, dotY }) => (
                <g key={name}>
                  {/* Dot on the EMA line */}
                  <circle cx={crosshair.sx} cy={dotY} r="3.8"
                    fill={col} stroke="#0f172a" strokeWidth="1" opacity="0.92" />
                  <title>{name} {fmtTag(val)}</title>
                </g>
              ))}

              {/* Cursor timestamp pill at bottom — time-frame and session aware */}
              {hov?.ts && (() => {
                const dt     = new Date(hov.ts * 1000)
                const isIntra = timeframe !== 'W' && timeframe !== 'D'
                let label, session = '', pillStroke = '#1e3f6e', pillText = '#60a5fa'

                if (timeframe === 'W') {
                  label = `Wk ${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}`
                } else if (timeframe === 'D') {
                  label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                } else {
                  // All times and session detection in ET (America/New_York)
                  // so the label is always market-clock correct regardless of user's local timezone
                  const tsMs  = hov.ts * 1000
                  const dtObj = new Date(tsMs)
                  const ET    = 'America/New_York'

                  const dateStr = dtObj.toLocaleDateString('en-US', {
                    timeZone: ET, month: 'short', day: 'numeric'
                  })
                  // 12-hour display time (e.g. "9:30 AM", "2:15 PM")
                  const timeDisp = dtObj.toLocaleTimeString('en-US', {
                    timeZone: ET, hour: 'numeric', minute: '2-digit', hour12: true
                  })
                  // 24-hour ET components for session detection
                  const t24 = dtObj.toLocaleTimeString('en-US', {
                    timeZone: ET, hour: '2-digit', minute: '2-digit', hour12: false
                  })
                  const [rawHr, etMin] = t24.split(':').map(Number)
                  const etHr = rawHr === 24 ? 0 : rawHr   // guard against "24:xx" edge

                  if (etHr < 9 || (etHr === 9 && etMin < 30)) {
                    session = 'PRE'; pillStroke = '#ca8a04'; pillText = '#facc15'
                  } else if (etHr >= 16) {
                    session = 'AH'; pillStroke = '#c2410c'; pillText = '#fb923c'
                  }

                  label = session
                    ? `${dateStr}  ${timeDisp} ET · ${session}`
                    : `${dateStr}  ${timeDisp} ET`
                }

                const rw = isIntra ? (session ? 114 : 96) : 76
                const ty = panelBottom + 14
                const cx = Math.max(PL + rw / 2 + 2, Math.min(VW - PR - rw / 2 - 2, crosshair.sx))
                return (
                  <g>
                    <rect x={cx - rw / 2} y={ty - 9} width={rw} height={13} rx="2.5" fill="#0d1f33" />
                    <rect x={cx - rw / 2} y={ty - 9} width={rw} height={13} rx="2.5"
                      fill="none" stroke={pillStroke} strokeWidth="0.8" />
                    <text x={cx} y={ty + 1.5} textAnchor="middle"
                      fontSize="8.5" fill={pillText} fontWeight="700">
                      {label}
                    </text>
                  </g>
                )
              })()}
            </g>
          )
        })()}
      </svg>

      {/* ── TF Alignment Footer ── */}
      {tfAlignment && (() => {
        return (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '3px 10px', background: '#020709',
            borderTop: '1px solid #081420',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {[
                { tf: 'W', bars: tfAlignment?.W },
                { tf: 'D', bars: tfAlignment?.D },
                { tf: '4H', bars: tfAlignment?.['4H'] },
                { tf: '1H', bars: tfAlignment?.['1H'] },
                { tf: '15M', bars: tfAlignment?.['15M'] },
              ].map(({ tf, bars }) => {
                if (!bars) return null
                const isActive = tf === timeframe
                return (
                  <div key={tf} style={{ display: 'flex', alignItems: 'center', gap: 4, opacity: isActive ? 1 : 0.38 }}>
                    <span style={{ fontSize: 8.5, color: '#354f6a', fontWeight: 600 }}>{tf}</span>
                    <span style={{
                      fontSize: 8.5, fontWeight: 800, color: bars.col,
                      borderBottom: isActive ? `1.5px solid ${bars.col}` : 'none',
                      paddingBottom: 1, letterSpacing: '0.2px',
                    }}>{bars.label}</span>
                  </div>
                )
              })}
            </div>
            <span style={{ width: 1, background: '#0e1e2e', alignSelf: 'stretch', margin: '1px 2px' }} />
            {verdict && (() => {
              const regCol = verdict === 'FAVORABLE' || verdict === 'LEANING BULLISH' ? '#10b981'
                : verdict === 'HOSTILE' || verdict === 'BEARISH' ? '#ef4444'
                : verdict === 'HIGH VIX' ? '#f59e0b' : '#60a5fa'
              return <span style={{ fontSize: 8.5, color: regCol, fontWeight: 700, opacity: 0.85 }}>{verdict}</span>
            })()}
            {flowSentiment && (() => {
              const total = (flowSentiment.callPrem ?? 0) + (flowSentiment.putPrem ?? 0)
              if (total < 25000) return null
              const callRatio = (flowSentiment.callPrem ?? 0) / total
              const isBull = callRatio > 0.55, isBear = callRatio < 0.45
              if (!isBull && !isBear) return null
              const flowCol = isBull ? '#10b981' : '#ef4444'
              const flowLbl = isBull ? `CALL ${Math.round(callRatio * 100)}%` : `PUT ${Math.round((1 - callRatio) * 100)}%`
              return <span style={{ fontSize: 8.5, color: flowCol, fontWeight: 700, opacity: 0.85 }}>· {flowLbl}</span>
            })()}
            {vixData?.vix != null && (
              <span style={{ fontSize: 8.5, fontWeight: 700, opacity: 0.7,
                color: vixData.vix > 25 ? '#ef4444' : vixData.vix < 18 ? '#4a7a5a' : '#8a6a30' }}>
                · VIX {vixData.vix.toFixed(1)}
              </span>
            )}
          </div>
        )
      })()}

      {/* ── Hover tooltip (fixed position) ── */}
      {tooltip && (() => {
        const left = Math.min(tooltip.clientX + 16, window.innerWidth - 252)
        const top  = Math.max(tooltip.clientY - 130, 8)

        if (tooltip.spot) {
          const sp   = tooltip.spot
          const bull = sp.kind === 'bull'
          return (
            <div className="pc-rev-tooltip" style={{ position: 'fixed', left, top, zIndex: 9999, pointerEvents: 'none', width: 250 }}>
              <div className="pc-tt-head" style={{ color: '#fbbf24' }}>★ A+ Confluence · {bull ? 'Long' : 'Short'}</div>
              <div className="pc-tt-sub">{sp.pattern} at stacked {bull ? 'support' : 'resistance'}</div>
              <div className="pc-tt-desc">
                Candle + {sp.reasons.join(' + ')}, with the trend ({bull ? 'above' : 'below'} EMA 65).
                Confirm with your entry rules before acting.
              </div>
            </div>
          )
        }

        if (tooltip.pat) {
          const { pat } = tooltip
          const kindLabel = pat.kind === 'bull' ? 'Bullish' : pat.kind === 'bear' ? 'Bearish' : 'Neutral'
          return (
            <div className="pc-rev-tooltip" style={{ position: 'fixed', left, top, zIndex: 9999, pointerEvents: 'none', width: 244 }}>
              <div className="pc-tt-head" style={{ color: pat.col }}>{pat.type}</div>
              <div className="pc-tt-sub">Chart pattern<span className="pc-tt-kind" style={{ color: pat.col }}> · {kindLabel}</span></div>
              <div className="pc-tt-desc">{PAT_DESC[pat.type] ?? 'Strong chart pattern detected.'}</div>
              <div className="pc-tt-rate-row">
                <span className="pc-tt-rate-lbl">Strength score</span>
                <span className="pc-tt-rate-val" style={{ color: pat.col }}>{pat.score}</span>
              </div>
            </div>
          )
        }

        return (
          <div className="pc-rev-tooltip" style={{ position: 'fixed', left, top, zIndex: 9999, pointerEvents: 'none' }}>
            <div className="pc-tt-head" style={{ color: tooltip.kind === 'bull' ? '#10b981' : '#ef4444' }}>
              {tooltip.name}
            </div>
            <div className="pc-tt-sub">
              {tooltip.candles}-candle reversal
              <span className="pc-tt-kind" style={{ color: tooltip.kind === 'bull' ? '#10b981' : '#ef4444' }}>
                {tooltip.kind === 'bull' ? ' · Bullish' : ' · Bearish'}
              </span>
            </div>
            <div className="pc-tt-desc">{tooltip.desc}</div>
            <div className="pc-tt-rate-row">
              <span className="pc-tt-rate-lbl">Historical success rate</span>
              <span className="pc-tt-rate-val" style={{ color: tooltip.kind === 'bull' ? '#10b981' : '#ef4444' }}>
                ~{tooltip.rate}%
              </span>
            </div>
            {tooltip.volRatio != null && (
              <div className="pc-tt-rate-row">
                <span className="pc-tt-rate-lbl">Volume vs avg</span>
                <span className="pc-tt-rate-val" style={{ color: '#94a3b8' }}>
                  {tooltip.volRatio}× avg
                </span>
              </div>
            )}
          </div>
        )
      })()}
    </div>
  )
}
