// Entry bias for one timeframe — combines the chart's pieces into one plain read:
//   1. EMA 8 side    — closes above = long side, below = short side
//                      (the 4H needs 2 closed bars, per the 4H EMA 8 rule)
//   2. MACD          — histogram must agree with the side (≥ 0 long, ≤ 0 short)
//   3. Zones         — don't buy inside a SELL zone / sell inside a BUY zone, and need
//                      ≥ 1R of room from price to Zone 1, with the opposite Zone 1 as the stop area
//   4. Power candle  — a recent big push in the same direction is noted (confirmation, not required)
// Returns { side: 'LONG'|'SHORT'|'WAIT', lean, reason, macd, target, room, power }.

const num = v => v != null && isFinite(v)
const fmt = v => `$${(+v).toFixed(2)}`

export function entryBias({ closes, ema8, hist, prevHist, zoneMap = null, powerDir = null, needCloses = 1 }) {
  const n = closes?.length ?? 0
  if (n < 2 || !ema8?.length) return null
  const price = closes[n - 1]
  if (!num(price)) return null

  // 1. EMA 8 side — consecutive closes on one side, counted from the latest bar
  let above = 0, below = 0
  for (let i = n - 1; i >= 0; i--) {
    const c = closes[i], e = ema8[i]
    if (!num(c) || !num(e)) break
    if (c > e) { if (below) break; above++ } else if (c < e) { if (above) break; below++ } else break
  }
  const lean = above ? 'LONG' : below ? 'SHORT' : null
  const streak = above || below
  const long = lean === 'LONG'

  // 2. MACD
  const macd = !num(hist) ? null : {
    bull: hist >= 0,
    building: num(prevHist) ? Math.abs(hist) >= Math.abs(prevHist) : true,
  }
  if (macd) macd.text = `MACD ${macd.bull ? '↑' : '↓'} ${macd.building ? 'building' : 'fading'}`

  // 3. Zones — target = Zone 1 on the trade side, stop area = Zone 1 on the other side
  const up1 = zoneMap?.up?.[0] ?? null, dn1 = zoneMap?.down?.[0] ?? null
  const inSell = zoneMap?.inside?.find(z => z.kind === 'sell') ?? null
  const inBuy  = zoneMap?.inside?.find(z => z.kind === 'buy') ?? null
  let target = null, room = null
  if (lean) {
    const tz = long ? up1 : dn1, sz = long ? dn1 : up1
    if (tz && !tz.inside) {
      const tPx = long ? tz.bot : tz.top
      target = { label: `${long ? 'SELL' : 'BUY'} Z1`, px: tPx }
      const sPx = sz ? (long ? (sz.inside ? sz.bot : sz.top) : (sz.inside ? sz.top : sz.bot)) : null
      const risk = sPx != null ? Math.abs(price - sPx) : null
      if (risk) room = Math.round((Math.abs(tPx - price) / risk) * 10) / 10
    }
  }
  const power = lean && powerDir === (long ? 'bull' : 'bear')

  const out = (side, reason) => ({ side, lean, reason, macd, target, room, power, streak })
  if (!lean) return out('WAIT', 'sitting on EMA 8 — no side yet')
  if (streak < needCloses) return out('WAIT', `${streak} close ${long ? 'above' : 'below'} EMA 8 — need ${needCloses}`)
  if (macd && macd.bull !== long) return out('WAIT', `MACD still ${macd.bull ? 'bullish' : 'bearish'} — wait for it to flip`)
  if (long && inSell)  return out('WAIT', `inside SELL zone — wait for a close above ${fmt(inSell.top)}`)
  if (!long && inBuy)  return out('WAIT', `inside BUY zone — wait for a close below ${fmt(inBuy.bot)}`)
  if (room != null && room < 1) {
    const back = long ? dn1 : up1
    return out('WAIT', `only ${room}R of room to ${target.label} — wait for a pullback${back ? ` toward ${long ? 'BUY' : 'SELL'} Z1 ${fmt(long ? back.top : back.bot)}` : ''}`)
  }
  return out(lean, long ? 'above EMA 8 with MACD + room' : 'below EMA 8 with MACD + room')
}

/** One line for the chart header: "LONG · MACD ↑ building · 2.1R to SELL Z1 $741.95 · ⚡ power". */
export function entryBiasText(b) {
  if (!b) return '—'
  if (b.side === 'WAIT') return `WAIT${b.lean ? ` (${b.lean.toLowerCase()} side)` : ''} — ${b.reason}`
  const parts = [b.side]
  if (b.macd) parts.push(b.macd.text)
  if (b.target) parts.push(b.room != null ? `${b.room}R to ${b.target.label} ${fmt(b.target.px)}` : `next: ${b.target.label} ${fmt(b.target.px)}`)
  if (b.power) parts.push('⚡ power candle')
  return parts.join(' · ')
}
