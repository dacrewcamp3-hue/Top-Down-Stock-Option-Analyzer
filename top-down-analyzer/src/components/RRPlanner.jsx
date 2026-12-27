import { useState, useMemo, useEffect } from 'react'

export default function RRPlanner({ ticker, currentPrice, suggestions }) {
  const [mode,    setMode]    = useState('stock')  // 'stock' | 'options'
  const [entry,   setEntry]   = useState('')
  const [stop,    setStop]    = useState('')
  const [target1, setTarget1] = useState('')
  const [target2, setTarget2] = useState('')
  const [premium, setPremium] = useState('')       // option price per share (options mode)
  const [delta,   setDelta]   = useState('')        // optional, for estimated option gain
  const [acctSize, setAcctSize] = useState(() => {
    try { return localStorage.getItem('rr-acct-size') ?? '10000' } catch { return '10000' }
  })
  const [riskPct, setRiskPct] = useState('1')

  // Auto-fill entry from currentPrice when it changes and entry is empty
  useEffect(() => {
    if (currentPrice && !entry) setEntry(currentPrice.toFixed(2))
  }, [currentPrice]) // eslint-disable-line react-hooks/exhaustive-deps

  // Pull entry / stop / targets from the app's computed chart levels (D)
  function autofill() {
    if (!suggestions) return
    if (suggestions.entry   != null) setEntry(String(suggestions.entry))
    if (suggestions.stop    != null) setStop(String(suggestions.stop))
    if (suggestions.target1 != null) setTarget1(String(suggestions.target1))
    if (suggestions.target2 != null) setTarget2(String(suggestions.target2))
  }

  const calc = useMemo(() => {
    const e   = parseFloat(entry)
    const s   = parseFloat(stop)
    const t1  = parseFloat(target1)
    const t2  = parseFloat(target2)
    const acc = parseFloat(acctSize) || 10000
    const rp  = parseFloat(riskPct)  || 1

    if (!e || !s || e === s) return null

    const riskPerShare = Math.abs(e - s)
    const reward1      = t1 ? Math.abs(t1 - e) : null
    const reward2      = t2 ? Math.abs(t2 - e) : null
    const rr1          = reward1 ? reward1 / riskPerShare : null
    const rr2          = reward2 ? reward2 / riskPerShare : null
    const dollarRisk   = acc * (rp / 100)

    const isShort   = s > e
    const direction = isShort ? 'SHORT / PUT' : 'LONG / CALL'
    const dirColor  = isShort ? '#ef4444' : '#10b981'

    const quality = !rr1 ? null
      : rr1 >= 3 ? { label: 'EXCELLENT', col: '#10b981' }
      : rr1 >= 2 ? { label: 'GOOD',      col: '#34d399' }
      : rr1 >= 1 ? { label: 'MARGINAL',  col: '#f59e0b' }
      : { label: 'POOR — SKIP',          col: '#ef4444' }

    const base = { riskPerShare, reward1, reward2, rr1, rr2, direction, dirColor, quality, dollarRisk }

    // ── Options sizing: contracts, not shares. Long-option risk = premium paid. ──
    if (mode === 'options') {
      const p = parseFloat(premium)
      const d = parseFloat(delta)
      if (!p || p <= 0) return { ...base, mode: 'options', needPremium: true }
      const perContractRisk = p * 100                 // one contract = 100 shares
      const contracts       = perContractRisk > 0 ? Math.floor(dollarRisk / perContractRisk) : 0
      const premiumOutlay   = contracts * perContractRisk
      const maxLoss         = premiumOutlay            // max loss on a long option = premium paid
      // First-order estimate of option gain at T1 (needs delta): Δ × underlying move × 100
      const estGain1 = (d && reward1) ? contracts * d * reward1 * 100 : null
      return { ...base, mode: 'options', contracts, premiumOutlay, maxLoss, estGain1, delta: d || null, perContractRisk }
    }

    // ── Stock sizing: shares. ──
    const shares        = riskPerShare > 0 ? Math.floor(dollarRisk / riskPerShare) : 0
    const positionValue = shares * e
    const maxLoss       = shares * riskPerShare
    const maxGain1      = reward1 ? shares * reward1 : null
    return { ...base, mode: 'stock', shares, positionValue, maxLoss, maxGain1 }
  }, [entry, stop, target1, target2, acctSize, riskPct, mode, premium, delta])

  const inputStyle = {
    background: 'rgba(15, 23, 48, 0.6)', border: '1px solid #222d52', borderRadius: 6,
    color: '#e6eefb', fontSize: 13, fontWeight: 600, padding: '7px 10px', width: '100%',
    boxSizing: 'border-box', fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums',
  }
  const labelStyle = { fontSize: 9, color: '#8b9bbd', fontWeight: 800, letterSpacing: '0.6px', marginBottom: 4, display: 'block' }
  const tile = { padding: '9px 14px', borderRadius: 7, background: 'rgba(15, 23, 48, 0.55)', border: '1px solid #1a2546' }
  const tileLbl = { fontSize: 8.5, color: '#6b7ca0', fontWeight: 800, letterSpacing: '0.6px', marginBottom: 3 }

  const isOptions = mode === 'options'

  return (
    <div className="bc-card rr-card">
      {/* Header: title + mode toggle + auto-fill */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <span className="bc-title">R:R Trade Planner</span>
        {ticker && <span className="bc-sub">{ticker}</span>}
        <div style={{ display: 'flex', gap: 2, background: 'rgba(15, 23, 48, 0.6)', border: '1px solid #222d52', borderRadius: 6, padding: 2 }}>
          {['stock', 'options'].map(m => (
            <button key={m} onClick={() => setMode(m)}
              style={{
                fontSize: 10, fontWeight: 800, letterSpacing: 0.4, padding: '3px 10px',
                borderRadius: 4, border: 'none', cursor: 'pointer', textTransform: 'uppercase',
                background: mode === m ? 'rgba(99, 102, 241, 0.25)' : 'transparent',
                color: mode === m ? '#c7d2fe' : '#6b7ca0',
              }}>
              {m}
            </button>
          ))}
        </div>
        {suggestions && (
          <button onClick={autofill}
            title={suggestions.source ? `Fills entry, stop, and targets from: ${suggestions.source}` : 'Fill from the chart'}
            style={{
              fontSize: 10, fontWeight: 700, letterSpacing: 0.3, padding: '4px 10px',
              borderRadius: 6, border: '1px solid rgba(96, 165, 250, 0.45)', cursor: 'pointer',
              background: 'rgba(96, 165, 250, 0.1)', color: '#93c5fd',
            }}>
            ⤵ Auto-fill from chart
          </button>
        )}
        {suggestions?.source && (
          <span style={{ fontSize: 10, color: '#6b7ca0', fontStyle: 'italic' }}>{suggestions.source}</span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isOptions ? 'repeat(4, 1fr) repeat(4, 0.7fr)' : 'repeat(4, 1fr) repeat(2, 0.7fr)', gap: 8, marginBottom: 12 }}>
        <div>
          <label style={labelStyle}>ENTRY $ <span style={{ color: '#4d5d80' }}>(underlying)</span></label>
          <input type="number" step="0.01" value={entry}
            onChange={e => setEntry(e.target.value)}
            placeholder={currentPrice?.toFixed(2) ?? '0.00'}
            style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>STOP $</label>
          <input type="number" step="0.01" value={stop}
            onChange={e => setStop(e.target.value)}
            placeholder="Required"
            style={{ ...inputStyle, borderColor: stop ? '#222d52' : '#5b2330' }} />
        </div>
        <div>
          <label style={labelStyle}>TARGET 1 $</label>
          <input type="number" step="0.01" value={target1}
            onChange={e => setTarget1(e.target.value)}
            placeholder="Required"
            style={{ ...inputStyle, borderColor: target1 ? '#222d52' : '#5b2330' }} />
        </div>
        <div>
          <label style={labelStyle}>TARGET 2 $ <span style={{ color: '#4d5d80' }}>(opt)</span></label>
          <input type="number" step="0.01" value={target2}
            onChange={e => setTarget2(e.target.value)}
            placeholder="Optional"
            style={inputStyle} />
        </div>
        {isOptions && (
          <div>
            <label style={labelStyle}>PREMIUM $</label>
            <input type="number" step="0.01" value={premium}
              onChange={e => setPremium(e.target.value)}
              placeholder="Required"
              style={{ ...inputStyle, borderColor: premium ? '#222d52' : '#5b2330' }} />
          </div>
        )}
        {isOptions && (
          <div>
            <label style={labelStyle}>DELTA <span style={{ color: '#4d5d80' }}>(opt)</span></label>
            <input type="number" step="0.01" min="0" max="1" value={delta}
              onChange={e => setDelta(e.target.value)}
              placeholder="0.50"
              style={inputStyle} />
          </div>
        )}
        <div>
          <label style={labelStyle}>ACCOUNT $</label>
          <input type="number" value={acctSize}
            onChange={e => {
              setAcctSize(e.target.value)
              try { localStorage.setItem('rr-acct-size', e.target.value) } catch {}
            }}
            style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>RISK %</label>
          <input type="number" step="0.1" min="0.1" max="5" value={riskPct}
            onChange={e => setRiskPct(e.target.value)}
            style={inputStyle} />
        </div>
      </div>

      {calc ? (
        <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          {/* Direction */}
          <div style={{ ...tile, background: calc.dirColor === '#10b981' ? '#010e07' : '#0e0101', border: `1px solid ${calc.dirColor}44` }}>
            <div style={tileLbl}>DIRECTION</div>
            <div style={{ fontSize: 13, color: calc.dirColor, fontWeight: 900 }}>{calc.direction}</div>
          </div>

          {/* Underlying R:R */}
          {calc.rr1 != null && (
            <div style={{
              ...tile,
              background: calc.quality?.col === '#10b981' ? '#010e07' : calc.quality?.col === '#ef4444' ? '#0e0101' : '#080600',
              border: `1px solid ${calc.quality?.col ?? '#0e1820'}44`,
            }}>
              <div style={tileLbl}>R:R · T1 {isOptions ? '(underlying)' : ''}</div>
              <div style={{ fontSize: 18, color: calc.quality?.col, fontWeight: 900, lineHeight: 1 }}>
                1 : {calc.rr1.toFixed(2)}
              </div>
              <div style={{ fontSize: 9, color: calc.quality?.col, fontWeight: 700, marginTop: 2 }}>
                {calc.quality?.label}
              </div>
            </div>
          )}

          {calc.rr2 != null && (
            <div style={tile}>
              <div style={tileLbl}>R:R · T2</div>
              <div style={{ fontSize: 14, color: '#60a5fa', fontWeight: 800 }}>1 : {calc.rr2.toFixed(2)}</div>
            </div>
          )}

          {/* Options: need a premium to size */}
          {calc.needPremium && (
            <div style={{ ...tile, border: '1px solid #3d1a1a' }}>
              <div style={tileLbl}>CONTRACTS</div>
              <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 700 }}>Enter premium →</div>
            </div>
          )}

          {/* Stock sizing */}
          {calc.mode === 'stock' && (
            <div style={tile}>
              <div style={tileLbl}>SHARES</div>
              <div style={{ fontSize: 14, color: '#e2e8f0', fontWeight: 800 }}>{calc.shares.toLocaleString()}</div>
              <div style={{ fontSize: 9, color: '#8b9bbd' }}>
                ${calc.positionValue.toLocaleString(undefined, { maximumFractionDigits: 0 })} position
              </div>
            </div>
          )}

          {/* Options sizing */}
          {calc.mode === 'options' && !calc.needPremium && (
            <div style={tile}>
              <div style={tileLbl}>CONTRACTS</div>
              <div style={{ fontSize: 14, color: '#e2e8f0', fontWeight: 800 }}>{calc.contracts.toLocaleString()}</div>
              <div style={{ fontSize: 9, color: '#8b9bbd' }}>
                ${calc.premiumOutlay.toLocaleString(undefined, { maximumFractionDigits: 0 })} premium
              </div>
            </div>
          )}

          {/* Max risk */}
          {calc.maxLoss != null && (
            <div style={tile}>
              <div style={tileLbl}>MAX RISK</div>
              <div style={{ fontSize: 14, color: '#ef4444', fontWeight: 800 }}>
                −${calc.maxLoss.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <div style={{ fontSize: 9, color: '#8b9bbd' }}>
                {isOptions ? 'full premium' : `${riskPct}% of account`}
              </div>
            </div>
          )}

          {/* Stock max gain */}
          {calc.mode === 'stock' && calc.maxGain1 != null && (
            <div style={tile}>
              <div style={tileLbl}>MAX GAIN · T1</div>
              <div style={{ fontSize: 14, color: '#10b981', fontWeight: 800 }}>
                +${calc.maxGain1.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
            </div>
          )}

          {/* Options est gain (delta) */}
          {calc.mode === 'options' && calc.estGain1 != null && (
            <div style={tile}>
              <div style={tileLbl}>EST. GAIN · T1</div>
              <div style={{ fontSize: 14, color: '#10b981', fontWeight: 800 }}>
                ≈ +${calc.estGain1.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <div style={{ fontSize: 9, color: '#8b9bbd' }}>at Δ {calc.delta}</div>
            </div>
          )}

          {/* Risk per share */}
          <div style={tile}>
            <div style={tileLbl}>RISK / SHARE</div>
            <div style={{ fontSize: 14, color: '#f59e0b', fontWeight: 800 }}>
              ${calc.riskPerShare.toFixed(2)}
            </div>
          </div>
        </div>

        {isOptions && !calc.needPremium && (
          <div style={{ fontSize: 10, color: '#8b9bbd', marginTop: 10, lineHeight: 1.5 }}>
            Contracts are sized so the full premium paid equals your {riskPct}% account risk — the max loss on a long option.
            The R:R above is on the <strong>underlying</strong>; option P/L is nonlinear, so the gain estimate
            {calc.estGain1 != null ? ' uses delta as a first-order approximation and understates convexity.' : ' needs a delta to compute (optional field above).'}
          </div>
        )}
        </>
      ) : (
        <div style={{ fontSize: 11, color: '#8b9bbd', fontStyle: 'italic' }}>
          Enter entry, stop, and target to calculate position size and R:R ratio.
          A minimum 2:1 R:R is required for a quality trade setup.
        </div>
      )}
    </div>
  )
}
