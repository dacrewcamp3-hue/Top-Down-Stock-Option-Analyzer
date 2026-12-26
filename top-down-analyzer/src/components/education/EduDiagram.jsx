// Small hand-drawn teaching diagrams for the Education tab.
// Pure SVG from simple specs — no images copied from anywhere.
// Optional practice mode: pick="candle" | "level" makes candles / level lines clickable;
// marks = { [index]: 'ok' | 'bad' } highlights answers.
import { EDU_DIAGRAMS } from './eduDiagrams'

const W = 360, H = 170, PADL = 8, PADR = 74, PADT = 10, PADB = 16
const C = {
  up: '#10b981', dn: '#ef4444', text: '#8aacc8', muted: '#4e6a88', grid: '#13213a',
  ema8: '#84cc16', vwap: '#60a5fa', path: '#c4daf0', amber: '#f59e0b',
}
const MARK = { ok: '#10b981', bad: '#ef4444' }

// Value-area (70%) around the POC: grow from the POC row toward the larger neighbour.
function valueArea(rows) {
  const total = rows.reduce((s, v) => s + v, 0)
  const poc = rows.indexOf(Math.max(...rows))
  let lo = poc, hi = poc, sum = rows[poc]
  while (sum < total * 0.7 && (lo > 0 || hi < rows.length - 1)) {
    const below = lo > 0 ? rows[lo - 1] : -1
    const above = hi < rows.length - 1 ? rows[hi + 1] : -1
    if (above >= below) { hi++; sum += rows[hi] } else { lo--; sum += rows[lo] }
  }
  return { poc, lo, hi }
}

export default function EduDiagram({ id, spec, pick = null, onPick, marks = {}, disabled = false }) {
  const d = spec ?? EDU_DIAGRAMS[id]
  if (!d) return null
  const n = d.n ?? d.candles?.length ?? 10
  const plotR = W - PADR
  const step = (plotR - PADL) / n
  const x = i => PADL + (i + 0.5) * step
  const y = v => PADT + (1 - (v - d.yMin) / (d.yMax - d.yMin)) * (H - PADT - PADB)
  const bodyW = Math.max(3, Math.min(14, step * 0.6))
  const clickable = !!pick && !!onPick && !disabled
  const keyPick = i => e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i) } }

  let profile = null
  if (d.profile) {
    const rows = d.profile
    const va = valueArea(rows)
    const rowH = (H - PADT - PADB) / rows.length
    const max = Math.max(...rows)
    profile = { rows, va, rowH, max }
  }

  return (
    <svg className={`edu-diagram${clickable ? ' edu-diagram-pick' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={d.label}>
      <rect x="0" y="0" width={W} height={H} fill="#060b16" rx="6" />

      {/* zones (optional x range) */}
      {d.zones?.map((z, k) => {
        const x1 = z.i1 != null ? x(z.i1) - step / 2 : PADL
        const x2 = z.i2 != null ? x(z.i2) + step / 2 : plotR
        return (
          <g key={`z${k}`}>
            <rect x={x1} y={y(z.y2)} width={x2 - x1} height={Math.max(1, y(z.y1) - y(z.y2))}
              fill={z.color} opacity={z.opacity ?? 0.16} />
            {z.label && <text x={x2 + 4} y={(y(z.y1) + y(z.y2)) / 2 + 3} fill={z.color} fontSize="9" fontWeight="600">{z.label}</text>}
          </g>
        )
      })}

      {/* volume profile (right side of plot) */}
      {profile && profile.rows.map((v, r) => {
        const yTop = PADT + (profile.rows.length - 1 - r) * profile.rowH
        const len = (v / profile.max) * 70
        const inVA = r >= profile.va.lo && r <= profile.va.hi
        const isPoc = r === profile.va.poc
        return (
          <rect key={`p${r}`} x={plotR - len} y={yTop + 0.5} width={len} height={profile.rowH - 1}
            fill={isPoc ? C.amber : inVA ? '#2a4a70' : '#1a2e48'} />
        )
      })}
      {profile && (() => {
        const rowY = r => PADT + (profile.rows.length - 1 - r + 0.5) * profile.rowH
        const lines = [
          { r: profile.va.hi, lbl: 'VAH', c: C.vwap, off: -profile.rowH / 2 },
          { r: profile.va.poc, lbl: 'POC', c: C.amber, off: 0 },
          { r: profile.va.lo, lbl: 'VAL', c: C.vwap, off: profile.rowH / 2 },
        ]
        return lines.map(l => (
          <g key={l.lbl}>
            <line x1={PADL} x2={plotR} y1={rowY(l.r) + l.off} y2={rowY(l.r) + l.off} stroke={l.c} strokeDasharray="3 3" strokeWidth="1" opacity="0.8" />
            <text x={plotR + 4} y={rowY(l.r) + l.off + 3} fill={l.c} fontSize="9" fontWeight="700">{l.lbl}</text>
          </g>
        ))
      })()}

      {/* horizontal levels */}
      {d.levels?.map((l, k) => {
        const m = pick === 'level' ? marks[k] : null
        const col = m ? MARK[m] : (l.color ?? C.muted)
        return (
          <g key={`l${k}`}>
            <line x1={PADL} x2={plotR} y1={y(l.y)} y2={y(l.y)} stroke={col}
              strokeWidth={m ? 2.2 : (l.w ?? 1)} strokeDasharray={m ? '0' : (l.dash ?? '4 3')} opacity="0.9" />
            {l.label && <text x={plotR + 4} y={y(l.y) + 3} fill={m ? col : (l.color ?? C.text)} fontSize={pick === 'level' ? 11 : 9} fontWeight="700">{l.label}{m === 'ok' ? ' ✓' : m === 'bad' ? ' ✗' : ''}</text>}
          </g>
        )
      })}

      {/* lines / paths */}
      {d.lines?.map((ln, k) => (
        <polyline key={`ln${k}`} fill="none" stroke={ln.color ?? C.path} strokeWidth={ln.w ?? 1.6}
          strokeDasharray={ln.dash} strokeLinejoin="round" strokeLinecap="round"
          points={ln.pts.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />
      ))}

      {/* candle answer marks (behind candles) */}
      {pick === 'candle' && Object.entries(marks).map(([i, m]) => (
        <rect key={`m${i}`} x={x(+i) - step / 2 + 1} y={PADT - 4} width={step - 2} height={H - PADT - PADB + 8}
          rx="4" fill={MARK[m]} opacity="0.13" stroke={MARK[m]} strokeWidth="1.4" />
      ))}

      {/* candles [o,h,l,c] */}
      {d.candles?.map(([o, h, l, c], i) => {
        const col = c >= o ? C.up : C.dn
        const top = y(Math.max(o, c)), bot = y(Math.min(o, c))
        return (
          <g key={`c${i}`}>
            <line x1={x(i)} x2={x(i)} y1={y(h)} y2={y(l)} stroke={col} strokeWidth="1.2" />
            <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={Math.max(1.2, bot - top)} fill={col} />
          </g>
        )
      })}

      {/* notes */}
      {d.notes?.map((t, k) => (
        <text key={`t${k}`} x={x(t.i)} y={y(t.y)} fill={t.color ?? C.text} fontSize={t.size ?? 9}
          fontWeight={t.bold ? 700 : 500} textAnchor={t.anchor ?? 'middle'}>{t.text}</text>
      ))}

      {/* click targets (on top) */}
      {clickable && pick === 'candle' && d.candles?.map((_, i) => (
        <rect key={`h${i}`} className="edu-hit" x={x(i) - step / 2} y={0} width={step} height={H}
          role="button" tabIndex={0} aria-label={`Candle ${i + 1}`}
          onClick={() => onPick(i)} onKeyDown={keyPick(i)} />
      ))}
      {clickable && pick === 'level' && d.levels?.map((l, k) => (
        <rect key={`h${k}`} className="edu-hit" x={0} y={y(l.y) - 7} width={W} height={14}
          role="button" tabIndex={0} aria-label={`Line ${l.label ?? k + 1}`}
          onClick={() => onPick(k)} onKeyDown={keyPick(k)} />
      ))}
    </svg>
  )
}
