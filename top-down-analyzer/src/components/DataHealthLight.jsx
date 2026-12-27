// Header light: green / yellow / red from utils/dataHealth. Click for the full checklist.
import { useEffect, useRef, useState } from 'react'
import { checkDataHealth } from '../utils/dataHealth'
import './DataHealthLight.css'

const LOOK = {
  ok:   { c: '#10b981', label: 'DATA OK',    note: 'All feeds current and consistent.' },
  warn: { c: '#f59e0b', label: 'CHECK DATA', note: 'Something is delayed, missing or odd. Read signals with care.' },
  bad:  { c: '#ef4444', label: 'DATA STALE', note: "Core price data is stale or broken. Don't act on signals until this is green." },
}
const ITEM_C = { ok: '#10b981', warn: '#f59e0b', bad: '#ef4444', info: '#60a5fa' }

export default function DataHealthLight(props) {
  const [now, setNow]   = useState(Date.now)
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id) }, [])
  useEffect(() => {
    if (!open) return
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const h = checkDataHealth({ ...props, now })
  const look = LOOK[h.level]

  return (
    <span className="dhl" ref={ref} style={{ '--c': look.c }}>
      <button className="dhl-btn" onClick={() => setOpen(o => !o)} title="Data health — click for details">
        <span className="dhl-dot" />{look.label}
      </button>
      {open && (
        <div className="dhl-pop" role="dialog">
          <div className="dhl-head">{look.label}</div>
          <div className="dhl-note">{look.note}</div>
          {h.items.map(it => (
            <div key={it.id} className="dhl-row" style={{ '--i': ITEM_C[it.level] }}>
              <span className="dhl-idot" />
              <span className="dhl-lbl">{it.label}</span>
              <span className="dhl-det">{it.detail}</span>
            </div>
          ))}
        </div>
      )}
    </span>
  )
}
