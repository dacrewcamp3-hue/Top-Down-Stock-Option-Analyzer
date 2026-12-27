import './PriceVolumePanel.css'

// The 4 price-volume relationships, their meaning, and trading implication
const QUADS = {
  upHigh: {
    priceDir: '↑', volDir: '↑',
    priceLabel: 'PRICE UP', volLabel: 'VOLUME UP',
    kind: 'bull',
    conclusion: 'Uptrend supported by volume',
    action: 'Look for long entries',
    tip: 'When price rises AND volume rises, institutions are participating. The move is genuine. This is the highest-conviction environment to buy calls.',
  },
  upLow: {
    priceDir: '↑', volDir: '↓',
    priceLabel: 'PRICE UP', volLabel: 'VOLUME DOWN',
    kind: 'warn',
    conclusion: 'Uptrend not supported by volume',
    action: 'Exit long entry upon further sign of reversal',
    tip: 'Price rising on declining volume is a warning. The move may be running out of buyers. Hold existing longs cautiously — exit if you see a bearish reversal signal.',
  },
  downHigh: {
    priceDir: '↓', volDir: '↑',
    priceLabel: 'PRICE DOWN', volLabel: 'VOLUME UP',
    kind: 'bear',
    conclusion: 'Downtrend supported by volume',
    action: 'Look for short entries',
    tip: 'Price falling AND volume rising means sellers are in control with conviction. This is the highest-conviction environment to buy puts.',
  },
  downLow: {
    priceDir: '↓', volDir: '↓',
    priceLabel: 'PRICE DOWN', volLabel: 'VOLUME DOWN',
    kind: 'warn',
    conclusion: 'Downtrend not supported by volume',
    action: 'Exit short entry upon further sign of reversal',
    tip: 'Price falling on declining volume suggests sellers are exhausted. The downtrend may be losing steam. Hold shorts cautiously — exit if you see a bullish reversal signal.',
  },
}

const KIND_COLOR = { bull: '#10b981', bear: '#ef4444', warn: '#f59e0b', neutral: '#6b8bb0' }

// Average of an array
const avg = arr => arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0

// Compact volume formatter for divergence detail
const fmtVol = v => {
  if (!v) return '0'
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`
  return `${Math.round(v)}`
}

function tfUnit(chartTf) {
  if (chartTf === 'W')   return 'week'
  if (chartTf === '4H')  return '4H bar'
  if (chartTf === '1H')  return 'hour'
  if (chartTf === '15M') return '15M bar'
  if (chartTf === '5M')  return '5M bar'
  return 'day'  // 'D' or unknown
}

export default function PriceVolumePanel({ closes, volumes, chartTf }) {
  if (!closes?.length || !volumes?.length || closes.length < 22) return null

  const unit  = tfUnit(chartTf)
  const unitP = `${unit}s`

  const n    = closes.length
  const LB   = 20   // lookback for distribution + accumulation
  const HALF = 10   // leg length for divergence comparison

  // ── Price trend (10-bar) with a volatility-aware neutral deadband ──────────
  const p0          = closes[Math.max(0, n - 11)]
  const priceChgPct = (closes[n - 1] - p0) / p0 * 100

  // Typical single-bar move over the lookback — the yardstick for "flat".
  let sumAbsRet = 0, cntRet = 0
  for (let i = n - LB; i < n; i++) {
    if (i > 0 && closes[i - 1] > 0) {
      sumAbsRet += Math.abs((closes[i] - closes[i - 1]) / closes[i - 1] * 100)
      cntRet++
    }
  }
  const meanAbsRet = cntRet ? sumAbsRet / cntRet : 0
  // Net 10-bar move must beat one typical bar (floored at 0.5%) to count as a trend.
  const priceBand  = Math.max(0.5, meanAbsRet)
  const priceState = Math.abs(priceChgPct) < priceBand ? 'flat' : (priceChgPct > 0 ? 'up' : 'down')

  // ── Volume participation trend: recent 5 vs prior 15 avg, ±10% deadband ────
  const recentVol = avg(volumes.slice(n - 5))
  const priorVol  = avg(volumes.slice(n - 20, n - 5))
  const volChgPct = priorVol > 0 ? ((recentVol - priorVol) / priorVol * 100) : 0
  const VOL_BAND  = 10
  const volState  = Math.abs(volChgPct) < VOL_BAND ? 'flat' : (volChgPct > 0 ? 'up' : 'down')

  const priceUp   = priceState === 'up'
  const volUp     = volState === 'up'
  const isNeutral = priceState === 'flat' || volState === 'flat'

  const activeKey = isNeutral ? null
    : (priceUp ? (volUp ? 'upHigh' : 'upLow') : (volUp ? 'downHigh' : 'downLow'))

  // ── Up-volume vs down-volume over the lookback (accumulation / distribution) ─
  let upVol = 0, downVol = 0
  for (let i = n - LB; i < n; i++) {
    if (i <= 0) continue
    const v = volumes[i] || 0
    if (closes[i] >= closes[i - 1]) upVol += v
    else                            downVol += v
  }
  const volTot     = upVol + downVol
  const accumPct   = volTot > 0 ? Math.round(upVol / volTot * 100) : 50
  const accumState = accumPct >= 58 ? 'accum' : accumPct <= 42 ? 'distrib' : 'balanced'
  const accumColor = accumState === 'accum' ? '#10b981' : accumState === 'distrib' ? '#ef4444' : '#6b8bb0'
  const accumLabel = accumState === 'accum' ? 'Accumulation' : accumState === 'distrib' ? 'Distribution' : 'Balanced'

  // ── Volume divergence: price extends but on lighter volume than the prior leg ─
  const recentVolAvg = avg(volumes.slice(n - HALF))
  const priorVolAvg  = avg(volumes.slice(n - LB, n - HALF))
  let divergence = null
  if (!isNeutral) {
    if (priceUp) {
      const recentHigh = Math.max(...closes.slice(n - HALF))
      const priorHigh  = Math.max(...closes.slice(n - LB, n - HALF))
      if (recentHigh > priorHigh && recentVolAvg < priorVolAvg) {
        divergence = {
          kind: 'bearish',
          label: 'BEARISH VOLUME DIVERGENCE',
          text: `Price pushed to a higher high, but the recent leg traded on lighter volume than the prior push (${fmtVol(recentVolAvg)} vs ${fmtVol(priorVolAvg)} avg). Buyers are thinning — a classic distribution / exhaustion warning. Tighten stops on longs.`,
        }
      }
    } else {
      const recentLow = Math.min(...closes.slice(n - HALF))
      const priorLow  = Math.min(...closes.slice(n - LB, n - HALF))
      if (recentLow < priorLow && recentVolAvg < priorVolAvg) {
        divergence = {
          kind: 'bullish',
          label: 'BULLISH VOLUME DIVERGENCE',
          text: `Price made a lower low, but the recent leg down traded on lighter volume than the prior leg (${fmtVol(recentVolAvg)} vs ${fmtVol(priorVolAvg)} avg). Sellers are thinning — a potential selling-exhaustion / accumulation signal. Watch for a reversal.`,
        }
      }
    }
  }

  // ── Dynamic state labels (handle the flat case) ────────────────────────────
  const priceLabel = priceState === 'up' ? 'PRICE UP' : priceState === 'down' ? 'PRICE DOWN' : 'PRICE FLAT'
  const volLabel   = volState   === 'up' ? 'VOLUME UP' : volState   === 'down' ? 'VOLUME DOWN' : 'VOLUME FLAT'

  // ── Active verdict (neutral when either dimension is flat) ─────────────────
  const neutralVerdict = {
    kind: 'neutral',
    conclusion: priceState === 'flat' && volState === 'flat'
      ? 'Price and volume are both flat — the market is in balance'
      : priceState === 'flat'
        ? 'Price is moving sideways — no trend for volume to confirm'
        : 'Volume is flat — the move has no clear participation signal',
    action: 'Stand aside — wait for a decisive move on expanding volume',
    tip: 'When either price or volume is flat, the price-volume relationship offers no reliable edge. The highest-conviction setups need a clear directional move backed by expanding volume.',
  }
  const active = isNeutral ? neutralVerdict : QUADS[activeKey]

  const kindText = active.kind === 'bull' ? 'CONFIRMED BULLISH'
    : active.kind === 'bear' ? 'CONFIRMED BEARISH'
    : active.kind === 'warn' ? 'DIVERGING'
    : 'NO EDGE'

  // ── 20-bar per-bar distribution (reference; per-bar volume basis) ──────────
  const baseAvgVol = avg(volumes.slice(n - LB))
  const counts = { upHigh: 0, upLow: 0, downHigh: 0, downLow: 0 }
  for (let i = n - LB; i < n; i++) {
    const barUp      = i > 0 ? closes[i] >= closes[i - 1] : true
    const barHighVol = volumes[i] >= baseAvgVol
    const key = barUp
      ? (barHighVol ? 'upHigh' : 'upLow')
      : (barHighVol ? 'downHigh' : 'downLow')
    counts[key]++
  }

  // High-volume bars in the raw price direction — a distribution reference stat,
  // independent of the (deadbanded) verdict above.
  const confirmKey = priceChgPct >= 0 ? 'upHigh' : 'downHigh'
  const confirmPct = Math.round((counts[confirmKey] / LB) * 100)

  const activeColor = KIND_COLOR[active.kind]
  const quadOrder   = ['upHigh', 'upLow', 'downHigh', 'downLow']
  const stateCol    = st => st === 'up' ? '#34d399' : st === 'down' ? '#f87171' : '#8b9bbd'
  const confirmCol  = confirmPct >= 40 ? (priceChgPct >= 0 ? '#34d399' : '#f87171') : '#fbbf24'

  const cell = key => {
    const q        = QUADS[key]
    const isActive = key === activeKey
    const pctFill  = Math.round(counts[key] / LB * 100)
    return (
      <div key={key} className={`pvp-cell${isActive ? ' on' : ''}`} style={{ '--q': KIND_COLOR[q.kind] }} data-tip={q.tip}>
        <div className="pvp-cell-top">
          <span className="pvp-cell-count">{counts[key]}<small>/{LB}</small></span>
          {isActive && <span className="pvp-now">NOW</span>}
        </div>
        <div className="pvp-cell-concl">{q.conclusion}</div>
        <div className="pvp-cell-action">{q.action}</div>
        <div className="pvp-cell-bar"><i style={{ width: `${pctFill}%` }} /></div>
      </div>
    )
  }

  return (
    <div className="pvp-wrap bc-card">

      {/* Header */}
      <div className="bc-head">
        <span className="bc-title">Price-Volume Relationship</span>
        <span className="bc-sub"
          data-tip="Measures whether the current price trend is confirmed or denied by volume. A move needs a decisive direction AND expanding participation to carry conviction — a drift on flat volume gets flagged as no-edge, not a signal.">
          Price over the last 10 {unitP} · volume: last 5 vs prior 15 · neutral band applied
        </span>
      </div>

      {/* Verdict hero */}
      <div className="pvp-hero" style={{ '--k': activeColor }} data-tip={active.tip}>
        <div className="pvp-hero-kind">{kindText}</div>
        <div className="pvp-hero-main">
          <div className="pvp-hero-tags">
            <span className="pvp-chip" style={{ color: stateCol(priceState) }}>{priceLabel}</span>
            <span className="pvp-plus">+</span>
            <span className="pvp-chip" style={{ color: stateCol(volState) }}>{volLabel}</span>
          </div>
          <div className="pvp-hero-concl">{active.conclusion}</div>
          <div className="pvp-hero-action">→ {active.action}</div>
        </div>
      </div>

      {/* Volume divergence flag */}
      {divergence && (
        <div className="pvp-diverge" style={{ '--k': divergence.kind === 'bullish' ? '#10b981' : '#ef4444' }}>
          <span className="pvp-diverge-label">⚠ {divergence.label}</span>
          <span className="pvp-diverge-text">{divergence.text}</span>
        </div>
      )}

      <div className="pvp-body">
        {/* Quadrant map — last 20 bars, each sorted by its own close direction and volume vs average */}
        <div className="pvp-map">
          <div className="pvp-map-cap"
            data-tip="How the last 20 bars landed, classified one bar at a time by its own close direction and whether its volume beat the 20-bar average. This is a distribution reference — distinct from the participation-trend read in the verdict above.">
            Last 20 {unitP} · each bar sorted by its close and its volume
          </div>
          <div className="pvp-map-grid">
            <span />
            <span className="pvp-axis">Volume above avg ▲</span>
            <span className="pvp-axis">Volume below avg ▼</span>
            <span className="pvp-axis pvp-axis-row up">Price<br />▲</span>
            {cell(quadOrder[0])}
            {cell(quadOrder[1])}
            <span className="pvp-axis pvp-axis-row dn">Price<br />▼</span>
            {cell(quadOrder[2])}
            {cell(quadOrder[3])}
          </div>
        </div>

        {/* Supporting stats */}
        <div className="pvp-kpis">
          <div className="bc-tile"
            data-tip={`Net price change over the last 10 ${unitP}. It counts as a trend only if its size beats one typical bar's move (±${priceBand.toFixed(1)}% here); smaller = flat, read as no-edge.`}>
            <span className="bc-tile-lbl">Price change · last 10 {unitP}</span>
            <span className="bc-tile-val" style={{ color: stateCol(priceState) }}>
              {priceChgPct >= 0 ? '+' : ''}{priceChgPct.toFixed(1)}%
            </span>
            <span className="bc-tile-sub">trend needs ±{priceBand.toFixed(1)}% · {priceState === 'flat' ? 'reads flat' : `reads ${priceState}`}</span>
          </div>
          <div className="bc-tile"
            data-tip={`Participation trend: recent 5-${unit} average volume vs the prior 15-${unit} average. Beyond ±${VOL_BAND}% it reads as expanding or contracting; within the band it's flat. This is the volume dimension of the verdict.`}>
            <span className="bc-tile-lbl">Participation · last 5 vs prior 15</span>
            <span className="bc-tile-val" style={{ color: stateCol(volState) }}>
              {volChgPct >= 0 ? '+' : ''}{volChgPct.toFixed(0)}%
            </span>
            <div className="pvp-meter center">
              <i style={{
                left: volChgPct >= 0 ? '50%' : `${50 - Math.min(50, Math.abs(volChgPct) / 2)}%`,
                width: `${Math.min(50, Math.abs(volChgPct) / 2)}%`,
                background: stateCol(volState),
              }} />
              <b style={{ left: `${50 - VOL_BAND / 2}%`, width: `${VOL_BAND}%` }} />
            </div>
          </div>
          <div className="bc-tile"
            data-tip={`Of the last 20 ${unitP}, the share of total volume that traded on up-closing bars vs down-closing bars. Above 58% = accumulation (buyers paying up), below 42% = distribution (selling pressure).`}>
            <span className="bc-tile-lbl">Up vs down volume</span>
            <span className="bc-tile-val" style={{ color: accumColor }}>
              {accumPct}% <span className="pvp-kpi-tag">{accumLabel}</span>
            </span>
            <div className="pvp-split">
              <i style={{ width: `${accumPct}%` }} className="up" />
              <i style={{ width: `${100 - accumPct}%` }} className="dn" />
            </div>
          </div>
          <div className="bc-tile"
            data-tip={`Reference: of the last 20 ${unitP}, ${counts[confirmKey]} were high-volume bars moving in the ${priceChgPct >= 0 ? 'up' : 'down'} direction (volume above the 20-bar average). Higher = more consistent participation behind the recent price direction.`}>
            <span className="bc-tile-lbl">{priceChgPct >= 0 ? 'High-vol up bars' : 'High-vol down bars'}</span>
            <span className="bc-tile-val" style={{ color: confirmCol }}>
              {counts[confirmKey]}/{LB} <span className="pvp-kpi-tag">{confirmPct}%</span>
            </span>
            <div className="pvp-meter"><i style={{ width: `${confirmPct}%`, background: confirmCol }} /></div>
          </div>
        </div>
      </div>

    </div>
  )
}
