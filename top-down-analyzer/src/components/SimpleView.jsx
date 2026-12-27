// Simple View — one screen, one decision. Built for family members newer to trading.
// Logic lives in utils/simpleView.js (tested); this file only lays it out.

import { useEffect, useMemo, useState } from 'react'
import { buildSimpleView } from '../utils/simpleView'
import { checkDataHealth } from '../utils/dataHealth'
import { loadSignals, summarize } from '../utils/signalTracker'
import './SimpleView.css'

const STATUS = {
  GO:         { c: '#10b981', icon: '✓', tag: 'GO' },
  WAIT:       { c: '#f59e0b', icon: '◷', tag: 'WAIT' },
  'NO TRADE': { c: '#94a3b8', icon: '—', tag: 'NO TRADE' },
  STOP:       { c: '#ef4444', icon: '⛔', tag: 'STOP' },
}
const LIGHT = { green: '#10b981', yellow: '#f59e0b', red: '#ef4444', gray: '#64748b' }
const RISK_WORD = { green: 'Normal risk', yellow: 'Use caution', red: 'High risk' }

const usd = v => (v == null || !isFinite(v) ? '—' : `$${(+v).toFixed(2)}`)
const usd0 = v => (v == null || !isFinite(v) ? '—' : `$${Math.round(v).toLocaleString()}`)
const read = (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } }

export default function SimpleView({
  ticker, price, masterSignal, alertEval, weeklySignal, earningsDays, vix, sessionOpen,
  atr, targets, healthProps, onFullView, onChart,
}) {
  const [account, setAccount] = useState(() => read('rr-acct-size', '10000'))
  const [riskPct, setRiskPct] = useState(() => read('tdsa-simple-risk', '1'))
  const [now, setNow] = useState(Date.now)
  const [record, setRecord] = useState(() => summarize(loadSignals().filter(s => s.kind === 'ENTRY')))

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000)
    const sync = () => setRecord(summarize(loadSignals().filter(s => s.kind === 'ENTRY')))
    window.addEventListener('tdsa-signals-changed', sync)
    return () => { clearInterval(id); window.removeEventListener('tdsa-signals-changed', sync) }
  }, [])

  const cooldownActive = +read('dlg_cooldown_until', '0') > now
  const healthLevel = useMemo(() => checkDataHealth({ ...healthProps, now }).level, [healthProps, now])

  const v = buildSimpleView({
    ticker, price, master: masterSignal, alertEval, weeklySignal, earningsDays, vix, healthLevel,
    sessionOpen, cooldownActive, atr, targets, account: +account, riskPct: +riskPct,
  })
  const st = STATUS[v.status]
  const dirC = v.direction === 'CALL' ? '#10b981' : '#ef4444'

  if (!ticker || !price) {
    return <div className="sv-root bc-card"><div className="sv-empty">Type a ticker above and press Load to get a plan.</div></div>
  }

  return (
    <div className="sv-root" style={{ '--s': st.c }}>
      {/* 1 — The decision */}
      <div className="sv-hero">
        <div className="sv-badge"><span className="sv-badge-icon">{st.icon}</span>{st.tag}</div>
        <div className="sv-hero-main">
          <div className="sv-ticker">{ticker} <span className="sv-price">{usd(price)}</span></div>
          <div className="sv-headline">{v.headline}</div>
          <div className="sv-why">{v.why}</div>
          {v.warning && <div className="sv-warn">⚠ Watch out: {v.warning}</div>}
        </div>
      </div>

      {v.waiting.length > 0 && (
        <div className="sv-card">
          <div className="sv-h">Waiting on</div>
          <ul className="sv-wait">{v.waiting.map(w => <li key={w}>{w}</li>)}</ul>
          <div className="sv-note">The app alerts you (BUY CALLS / BUY PUTS) the moment these are done. Until then, no trade.</div>
        </div>
      )}

      <div className="sv-grid">
        {/* 2 — The plan */}
        <div className="sv-card">
          <div className="sv-h">The plan {v.direction && <span style={{ color: dirC }}>· {v.direction === 'CALL' ? 'CALLS (price up)' : 'PUTS (price down)'}</span>}</div>
          {v.plan ? (
            <>
              <div className="sv-levels">
                <div className="sv-lv"><span>Entry</span><b>{usd(v.plan.entry)}</b></div>
                <div className="sv-lv sv-lv-stop"><span>Stop — exit if price reaches</span><b>{usd(v.plan.stop)}</b></div>
                <div className="sv-lv sv-lv-tgt"><span>Target 1 · {v.plan.r1}× your risk</span><b>{usd(v.plan.t1)}</b></div>
                <div className="sv-lv sv-lv-tgt"><span>Target 2 · {v.plan.r2}× your risk</span><b>{usd(v.plan.t2)}</b></div>
              </div>
              {v.plan.t1BelowMin && <div className="sv-warn">Target 1 pays less than 2× your risk. Take part off there and let the rest run to Target 2.</div>}
              <div className="sv-note">
                Stop = 1.5× the 4-hour average range. Targets are {v.plan.fromChart ? 'the chart\'s swing targets' : '2× and 3× the stop distance'}.
                {v.status === 'WAIT' && ' Levels move until the entry confirms — recheck when the alert fires.'}
              </div>
            </>
          ) : (
            <div className="sv-none">No plan — sitting out is a position. Check another ticker or come back later.</div>
          )}
        </div>

        {/* 3 — How much */}
        <div className="sv-card">
          <div className="sv-h">How much</div>
          <div className="sv-inputs">
            <label>Account $<input inputMode="decimal" value={account} onChange={e => { setAccount(e.target.value); write('rr-acct-size', e.target.value) }} /></label>
            <label>Risk per trade %<input inputMode="decimal" value={riskPct} onChange={e => { setRiskPct(e.target.value); write('tdsa-simple-risk', e.target.value) }} /></label>
          </div>
          {v.size ? (
            <div className="sv-size">
              <div><span>Most you can lose on this trade</span><b>{usd0(v.size.riskDollars)}</b></div>
              <div><span>Stock: shares to buy</span><b>{v.size.shares}{v.size.sharesCost != null && <em> · ≈{usd0(v.size.sharesCost)}</em>}</b></div>
              {v.size.cappedByCash && <div className="sv-capped">Limited to what your account can buy — the stop is tight, so your real risk is under {usd0(v.size.riskDollars)}.</div>}
              <div><span>Options: most to spend</span><b>{usd0(v.size.maxOptionSpend)}</b></div>
            </div>
          ) : <div className="sv-none">{v.plan ? 'Enter your account size and risk %.' : 'Nothing to size — no trade.'}</div>}
          <div className="sv-note">Options can go to zero, so the whole premium counts as risk. Most pros risk 1–2% per trade.</div>
        </div>

        {/* 4 — Risk light */}
        <div className="sv-card" style={{ '--l': LIGHT[v.risk.level] }}>
          <div className="sv-h">Risk check <span className="sv-light"><i />{RISK_WORD[v.risk.level]}</span></div>
          {v.risk.items.map(it => (
            <div key={it.id} className="sv-risk" style={{ '--i': LIGHT[it.level] }}>
              <i /><span>{it.label}</span><em>{it.text}</em>
            </div>
          ))}
        </div>

        {/* 5 — Track record */}
        <div className="sv-card">
          <div className="sv-h">App track record · entry alerts</div>
          {record.done >= 20 ? (
            <div className="sv-record"><b>{record.winPct}%</b> reached 2× risk before the stop · <b>{record.lossPct}%</b> stopped out · {record.done} finished</div>
          ) : (
            <div className="sv-record">Not enough history yet — {record.done} of 20 finished alerts. Until then, trade small: results aren&apos;t proven.</div>
          )}
          <div className="sv-note">Full results are in the Trades tab → Signal Scoreboard.</div>
        </div>
      </div>

      <div className="sv-foot">
        <button className="sv-btn" onClick={onFullView}>See the full analysis →</button>
        <button className="sv-btn sv-btn-ghost" onClick={onChart}>Open the chart</button>
        <span className="sv-disclaimer">Not financial advice. This tool reads charts by fixed rules; it can be wrong. Never trade money you can't afford to lose.</span>
      </div>
    </div>
  )
}
