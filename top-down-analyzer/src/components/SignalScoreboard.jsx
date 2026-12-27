// Signal Scoreboard — live, automatic results for every signal the app gives.
// Records come from utils/signalTracker (ENTRY alerts + daily CALL/PUT verdicts).
// Open signals are re-checked against real 15-minute bars every 5 minutes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchSingleBarset } from '../utils/fetchTicker'
import {
  loadSignals, saveSignals, resolveSignal, barsRequestFor, summarize, confidenceBucket,
  TRACKER_KEY, TRACK_DAYS, STOP_ATR_MULT,
} from '../utils/signalTracker'
import './SignalScoreboard.css'

const MIN_SAMPLE = 20
const RECHECK_MS = 5 * 60 * 1000

const RESULT_STYLE = {
  WIN:     { c: '#10b981', label: 'WIN' },
  PARTIAL: { c: '#f59e0b', label: 'PARTIAL' },
  LOSS:    { c: '#ef4444', label: 'LOSS' },
  EXPIRED: { c: '#64748b', label: 'EXPIRED' },
  OPEN:    { c: '#60a5fa', label: 'TRACKING' },
}

const px = v => (v == null || !isFinite(v) ? '—' : `$${(+v).toFixed(2)}`)
const pc = v => (v == null ? '—' : `${v}%`)
const when = ms => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })

/** Re-check every open signal. One bar fetch per ticker + bar size. */
async function resolveOpen(now = Date.now()) {
  const list = loadSignals()
  const open = list.filter(s => s.status === 'OPEN')
  if (!open.length) return false
  const groups = new Map()
  for (const s of open) {
    const req = barsRequestFor(s, now)
    const key = `${s.ticker}|${req.interval}|${req.range}`
    if (!groups.has(key)) groups.set(key, { ...req, ticker: s.ticker, ids: [] })
    groups.get(key).ids.push(s.id)
  }
  const updated = new Map()
  for (const g of groups.values()) {
    const bars = await fetchSingleBarset(g.ticker, g.interval, g.range)
    if (!bars?.timestamps?.length) continue
    for (const id of g.ids) {
      const s = open.find(x => x.id === id)
      updated.set(id, resolveSignal(s, bars, now))
    }
  }
  if (!updated.size) return false
  // Merge into the latest stored list (a new signal may have been recorded meanwhile)
  saveSignals(loadSignals().map(s => updated.get(s.id) ?? s))
  return true
}

function Tile({ label, value, sub, color }) {
  return (
    <div className="bc-tile">
      <span className="bc-tile-lbl">{label}</span>
      <span className="bc-tile-val" style={color ? { color } : undefined}>{value}</span>
      {sub && <span className="bc-tile-sub">{sub}</span>}
    </div>
  )
}

function BreakdownRow({ name, st }) {
  return (
    <tr>
      <td className="ss-bd-name">{name}</td>
      <td>{st.done}<span className="ss-dim">/{st.total}</span></td>
      <td style={{ color: '#10b981' }}>{pc(st.winPct)}</td>
      <td>{pc(st.r1Pct)}</td>
      <td style={{ color: '#ef4444' }}>{pc(st.lossPct)}</td>
      <td>{st.avgMaxR == null ? '—' : `${st.avgMaxR}R`}</td>
    </tr>
  )
}

export default function SignalScoreboard({ onLoadTicker }) {
  const [signals, setSignals] = useState(loadSignals)
  const [kind, setKind]       = useState('ENTRY')
  const [checking, setChecking] = useState(false)
  const [lastCheck, setLastCheck] = useState(null)
  const busy = useRef(false)

  // Stay in sync with records made elsewhere in the app (or another tab)
  useEffect(() => {
    const sync = () => setSignals(loadSignals())
    const onStorage = e => { if (e.key === TRACKER_KEY) sync() }
    window.addEventListener('tdsa-signals-changed', sync)
    window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener('tdsa-signals-changed', sync); window.removeEventListener('storage', onStorage) }
  }, [])

  const runCheck = useCallback(async () => {
    if (busy.current) return
    busy.current = true; setChecking(true)
    try { await resolveOpen() } finally {
      busy.current = false; setChecking(false); setLastCheck(Date.now()); setSignals(loadSignals())
    }
  }, [])
  useEffect(() => {
    runCheck()
    const id = setInterval(runCheck, RECHECK_MS)
    return () => clearInterval(id)
  }, [runCheck])

  const view = useMemo(() => signals.filter(s => s.kind === kind), [signals, kind])
  const st   = useMemo(() => summarize(view), [view])
  const byDir  = useMemo(() => ['CALL', 'PUT'].map(d => [d, summarize(view.filter(s => s.dir === d))]), [view])
  const byConf = useMemo(() => ['High (75+)', 'Medium (55–74)', 'Low (<55)']
    .map(b => [b, summarize(view.filter(s => confidenceBucket(s.confidence) === b))])
    .filter(([, x]) => x.total > 0), [view])
  const recent = useMemo(() => [...view].sort((a, b) => b.t - a.t).slice(0, 40), [view])
  const counts = useMemo(() => ({
    ENTRY: signals.filter(s => s.kind === 'ENTRY').length,
    VERDICT: signals.filter(s => s.kind === 'VERDICT').length,
  }), [signals])

  const reset = () => {
    if (!window.confirm(`Delete all ${signals.length} tracked signals? This can't be undone.`)) return
    saveSignals([]); setSignals([])
  }

  return (
    <div className="bc-card ss-root">
      <div className="bc-head">
        <span className="bc-title">Signal Scoreboard</span>
        <span className="bc-sub">automatic results for every signal · graded on real price bars</span>
        <div className="bc-head-right">
          <button className="ss-btn" onClick={runCheck} disabled={checking}>
            {checking ? 'Checking…' : '↻ Check now'}
          </button>
        </div>
      </div>

      <div className="ss-tabs">
        {[['ENTRY', 'Entry alerts', 'BUY CALLS / BUY PUTS — all 3 gates passed'],
          ['VERDICT', 'Daily verdicts', 'Master signal reads CALL or PUT during market hours']].map(([k, name, tip]) => (
          <button key={k} className={`ss-tab${kind === k ? ' on' : ''}`} onClick={() => setKind(k)} title={tip}>
            {name} <span className="ss-tab-n">{counts[k]}</span>
          </button>
        ))}
      </div>

      {st.done < MIN_SAMPLE && (
        <div className="ss-sample">
          {st.done === 0 ? 'No finished signals yet.' : `Only ${st.done} finished signal${st.done === 1 ? '' : 's'} so far.`}{' '}
          Results become meaningful after about {MIN_SAMPLE}. Until then, treat these numbers as early reads, not proof.
        </div>
      )}

      <div className="ss-tiles">
        <Tile label="Finished" value={st.done} sub={`${st.open} still tracking`} />
        <Tile label="Win rate · hit +2R first" value={pc(st.winPct)} color="#10b981" sub={`${st.win} win${st.win === 1 ? '' : 's'}`} />
        <Tile label="Reached +1R" value={pc(st.r1Pct)} sub={`+3R: ${pc(st.r3Pct)}`} />
        <Tile label="Stopped out first" value={pc(st.lossPct)} color="#ef4444" sub={`${st.loss} loss${st.loss === 1 ? '' : 'es'}`} />
        <Tile label="Hit chart T1" value={pc(st.t1Pct)} sub={st.t1N ? `of ${st.t1N} with a T1` : 'no T1 recorded'} />
        <Tile label="Avg best move" value={st.avgMaxR == null ? '—' : `${st.avgMaxR}R`} sub="before stop or time-out" />
      </div>

      {st.total > 0 && (
        <table className="ss-bd">
          <thead><tr><th></th><th>Done</th><th>Win</th><th>+1R</th><th>Stopped</th><th>Avg best</th></tr></thead>
          <tbody>
            {byDir.filter(([, x]) => x.total > 0).map(([d, x]) => <BreakdownRow key={d} name={d === 'CALL' ? 'CALLs' : 'PUTs'} st={x} />)}
            {byConf.map(([b, x]) => <BreakdownRow key={b} name={`Confidence ${b}`} st={x} />)}
          </tbody>
        </table>
      )}

      {recent.length > 0 ? (
        <div className="ss-list">
          {recent.map(s => {
            const rs = RESULT_STYLE[s.result] ?? RESULT_STYLE.OPEN
            const dirC = s.dir === 'CALL' ? '#10b981' : '#ef4444'
            return (
              <div key={s.id} className="ss-row" style={{ '--r': rs.c }}>
                <span className="ss-res">{rs.label}</span>
                <button className="ss-tk" onClick={() => onLoadTicker?.(s.ticker)} title="Open in Analyze">{s.ticker}</button>
                <span className="ss-dir" style={{ color: dirC }}>{s.dir}</span>
                <span className="ss-when">{when(s.t)} ET</span>
                <span className="ss-lv">in {px(s.entry)}</span>
                <span className="ss-lv ss-stop">stop {px(s.stop)}</span>
                <span className="ss-lv ss-tgt">2R {px(s.r2)}</span>
                <span className="ss-hits">
                  {['r1', 'r2', 'r3'].map((k, i) => (
                    <span key={k} className={`ss-hit${s.hit[k] ? ' on' : ''}`}>+{i + 1}R</span>
                  ))}
                  {s.t1 != null && <span className={`ss-hit${s.hit.t1 ? ' on' : ''}`} title={`Chart T1 ${px(s.t1)}`}>T1</span>}
                </span>
                <span className="ss-best">best {s.maxR}R</span>
                {s.confidence != null && <span className="ss-conf" title="Master signal confidence when it fired">{s.confidence}</span>}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="ss-empty">
          {kind === 'ENTRY'
            ? 'No entry alerts recorded yet. They are saved automatically when a BUY CALLS / BUY PUTS alert fires.'
            : 'No verdicts recorded yet. Each ticker you analyze during market hours is saved once a day when the master signal reads CALL or PUT.'}
        </div>
      )}

      <div className="ss-foot">
        <b>How it's graded:</b> entry = price when the signal fired · stop = {STOP_ATR_MULT}× the 4H ATR ·
        R = that stop distance. Each 15-minute bar after the signal is checked in order. A bar that touches
        the stop and a target is counted as the stop. Tracking ends at +3R, the stop, or after {TRACK_DAYS} days.
        <b> WIN</b> = +2R before the stop · <b>PARTIAL</b> = +1R, not +2R · <b>LOSS</b> = stop before +1R ·
        <b> EXPIRED</b> = neither in {TRACK_DAYS} days. This measures the stock move, not option premium.
        {lastCheck && <span className="ss-dim"> · checked {new Date(lastCheck).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
        {signals.length > 0 && <button className="ss-reset" onClick={reset}>Reset scoreboard</button>}
      </div>
    </div>
  )
}
