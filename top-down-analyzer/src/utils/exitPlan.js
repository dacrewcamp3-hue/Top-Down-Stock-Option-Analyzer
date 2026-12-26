// Exit Plan math — one source of truth for the stop, T1/T2 and risk:reward shown on the
// Brief (Exit Plan card, The Play, Decision stack, Discipline check).
import { fibTargets } from './indicators'

const f2 = v => v != null ? (+v).toFixed(2) : '—'
const fibTargetLabel = l => l.kind === 'ext' ? `Fib ${l.label}.` : l.kind === 'swing' ? `Fib ${l.label.toLowerCase()}` : `Fib ${l.label} Ret.`

export function computeExitPlan({ currentPrice, direction, atr, fibLevels, volumeProfile }) {
  if (!currentPrice || !direction || direction === 'NO TRADE') return null
  const isCall = direction === 'CALL'

  // ── Stop Loss — 1.5× ATR from current price ─────────────────────────────
  let stop = null, stopNote = ''
  if (atr != null && atr > 0) {
    stop     = isCall ? currentPrice - atr * 1.5 : currentPrice + atr * 1.5
    stopNote = `1.5× ATR (${f2(atr)}) ${isCall ? 'below' : 'above'} entry`
  }

  // ── Fib targets in the trade's direction, nearest first ─────────────────
  // (key retracements still ahead of price → swing extreme → 127.2% / 161.8% extensions)
  const targets = fibTargets(fibLevels, currentPrice, isCall)
    .map(l => ({ val: l.price, label: fibTargetLabel(l) }))

  // Fill missing targets from volume profile or ATR multiples
  if (targets.length === 0 && volumeProfile?.vah != null && isCall && volumeProfile.vah > currentPrice)
    targets.push({ val: volumeProfile.vah, label: 'Volume Area High (VAH)' })
  if (targets.length === 0 && volumeProfile?.val != null && !isCall && volumeProfile.val < currentPrice)
    targets.push({ val: volumeProfile.val, label: 'Volume Area Low (VAL)' })

  // ATR fallback if still no targets
  if (targets.length < 2 && atr != null && atr > 0) {
    const t1 = isCall ? currentPrice + atr * 2 : currentPrice - atr * 2
    const t2 = isCall ? currentPrice + atr * 4 : currentPrice - atr * 4
    if (targets.length === 0) targets.push({ val: t1, label: '2× ATR target' })
    targets.push({ val: t2, label: '4× ATR target' })
  }

  const target1 = targets[0] ?? null
  const target2 = targets[1] ?? targets[0] ?? null

  // ── Risk / Reward ────────────────────────────────────────────────────────
  const riskDist = stop != null ? Math.abs(currentPrice - stop) : null
  const rr1 = riskDist && target1 ? (Math.abs(target1.val - currentPrice) / riskDist).toFixed(1) : null
  const rr2 = riskDist && target2 ? (Math.abs(target2.val - currentPrice) / riskDist).toFixed(1) : null

  // ── Dollar risk at 1% account size ──────────────────────────────────────
  const ls = k => { try { return localStorage.getItem(k) } catch { return null } }
  const account    = +(ls('rp_account')  || 25000)
  const riskPctPre = +(ls('rp_risk_pct') || 1.0)
  const maxRisk    = account * (riskPctPre / 100)
  const shares     = riskDist && riskDist > 0 ? Math.floor(maxRisk / riskDist) : null

  return { stop, stopNote, target1, target2, rr1, rr2, riskDist, maxRisk, shares, account, isCall }
}
