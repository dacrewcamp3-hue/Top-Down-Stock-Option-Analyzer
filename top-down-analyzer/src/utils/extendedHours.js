// Clean bad prints out of pre-market / after-hours bars.
//
// Yahoo's extended-hours bars regularly carry stray prints far from the real market — e.g. SPY
// trading $738 after hours with zero-volume 5-minute bars whose low is $695 (−6%). Drawn as-is
// they crush the price scale and fake an after-hours high/low.
//
// Rule, per extended-hours bar (regular-session bars are never touched):
//   ref   = median close of the neighbouring bars (±6, excluding the bar itself)
//   thr   = max(0.8%, 4 × the neighbours' median deviation from ref)  — adapts to volatile tape
//   open / close off ref by > thr  → bad print IF the bar had no volume, or price is back near
//                                     ref on the 3 bars before AND after (isolated spike). A move that
//                                     holds with volume — like an earnings gap — is kept.
//   wick beyond the body by > wThr  → clamped to the body (zero-volume bar), or when it is
//                                     extreme (> 3 × wThr), where wThr = max(thr, 3 × median range)

import { barSession } from './marketHours'

const ok  = x => x != null && isFinite(x)
const med = a => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y), n = s.length
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
}

export function scrubExtendedPrints(bars, { win = 6, minDev = 0.008 } = {}) {
  if (!bars?.timestamps?.length || !bars.closes?.length) return bars
  const t = bars.timestamps, C = bars.closes, H = bars.highs, L = bars.lows, V = bars.volumes ?? []
  const o = [...bars.opens], h = [...H], l = [...L], c = [...C]
  const n = c.length
  let fixed = 0
  for (let i = 0; i < n; i++) {
    const ses = barSession(t[i])
    if ((ses !== 'pre' && ses !== 'after') || !ok(c[i])) continue
    const nbC = [], nbR = []
    for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) {
      if (j === i || !ok(C[j])) continue
      nbC.push(C[j])
      if (ok(H[j]) && ok(L[j])) nbR.push(H[j] - L[j])
    }
    if (nbC.length < 3) continue
    const ref = med(nbC)
    if (!(ref > 0)) continue
    const thr  = Math.max(minDev, 4 * med(nbC.map(x => Math.abs(x - ref) / ref)))
    const wThr = Math.max(thr, 3 * (med(nbR) ?? 0) / ref)
    const quiet = !(V[i] > 0)
    const later = []
    for (let j = i + 1; j < n && later.length < 3; j++) if (ok(C[j])) later.push(C[j])
    const earlier = []
    for (let j = i - 1; j >= 0 && earlier.length < 3; j--) if (ok(C[j])) earlier.push(C[j])
    const near = x => Math.abs(x - ref) / ref <= thr
    // Isolated spike: price is near ref on BOTH sides (bars before a real gap fail the "before" side)
    const snapsBack = later.length === 3 && later.every(near) && earlier.every(near)
    const off = x => ok(x) && Math.abs(x - ref) / ref > thr

    const prevClean = i > 0 && ok(c[i - 1]) && !off(c[i - 1]) ? c[i - 1] : ref
    if (off(c[i]) && (quiet || snapsBack)) { c[i] = prevClean; fixed++ }
    if (off(o[i]) && (quiet || snapsBack)) { o[i] = prevClean; fixed++ }
    const top = Math.max(o[i], c[i]), bot = Math.min(o[i], c[i])
    const wickBad = w => w / ref > wThr && (quiet || w / ref > 3 * wThr)
    if (ok(h[i]) && wickBad(h[i] - top)) { h[i] = top; fixed++ }
    if (ok(l[i]) && wickBad(bot - l[i])) { l[i] = bot; fixed++ }
    if (ok(h[i])) h[i] = Math.max(h[i], top)
    if (ok(l[i])) l[i] = Math.min(l[i], bot)
  }
  return fixed ? { ...bars, opens: o, highs: h, lows: l, closes: c, scrubbed: fixed } : bars
}
