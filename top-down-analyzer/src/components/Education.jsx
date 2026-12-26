import { useMemo, useState } from 'react'
import { EDU_CATEGORIES, EDU_LESSONS } from './education/eduContent'
import EduDiagram from './education/EduDiagram'
import EduPractice from './education/EduPractice'
import { EDU_PRACTICE } from './education/practiceData'
import './Education.css'

const LS_KEY = 'tdsa-edu-learned'
const LS_PRACTICE = 'tdsa-edu-practice'

function loadPractice() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PRACTICE) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch { return {} }
}

function loadLearned() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '[]')
    return new Set(Array.isArray(raw) ? raw : [])
  } catch { return new Set() }
}

const SECTIONS = [
  ['what',   'What it is',        'edu-sec-what'],
  ['read',   'How to read it',    'edu-sec-read'],
  ['system', 'In your system',    'edu-sec-system'],
  ['avoid',  'Mistakes to avoid', 'edu-sec-avoid'],
]

const RULES = [
  ['Timeframes', '6M Weekly · 3M Daily · 4H · 1H · 15M · 5M'],
  ['EMAs', '8 trigger · 15 trend · 30 midfield · 65 pullback · 200 regime'],
  ['Weights', 'W8 · D6 · 4H3 · 1H2 · 15M1 · 5M1 — trade needs ±60% and 3+ agreeing'],
  ['Trigger', 'Two 4H closes above the 8 EMA = LONG · two closes below = EXIT'],
  ['Intraday', '30M ORB → 15M swing → 5M snipe'],
  ['Exits', 'Stop 1.5×ATR · T1 sell 50% + stop to breakeven · T2 full exit'],
  ['Blocks', 'VIX > 28 + bearish weekly = no CALLs · earnings ≤14d = no trade'],
]

function Lesson({ lesson, open, learned, record, onToggle, onLearned, onPractice }) {
  const questions = EDU_PRACTICE[lesson.id]
  const cat = EDU_CATEGORIES.find(c => c.id === lesson.cat)
  return (
    <div className={`edu-card${open ? ' edu-card-open' : ''}${learned ? ' edu-card-learned' : ''}`}>
      <button className="edu-card-header" onClick={onToggle} aria-expanded={open}>
        <span className="edu-card-icon" aria-hidden="true">{cat?.icon}</span>
        <span className="edu-card-titles">
          <span className="edu-card-title">
            {lesson.title}
            <span className={`edu-level edu-level-${lesson.level.toLowerCase()}`}>{lesson.level}</span>
            {learned && <span className="edu-learned-tick" title="Marked as learned">✓</span>}
            {record && (
              <span className={`edu-quiz-badge${record.best / record.total >= 0.7 ? ' pass' : ''}`} title="Best practice score (first-try answers)">
                Practice {record.best}/{record.total}
              </span>
            )}
          </span>
          <span className="edu-card-summary">{lesson.summary}</span>
        </span>
        <span className="edu-card-chevron" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="edu-card-body">
          {lesson.diagram && (
            <div className="edu-diagram-wrap">
              <EduDiagram id={lesson.diagram} />
            </div>
          )}

          <div className="edu-sections">
            {SECTIONS.map(([key, label, cls]) => lesson[key]?.length ? (
              <div key={key} className={`edu-sec ${cls}`}>
                <div className="edu-sec-label">{label}</div>
                <ul>
                  {lesson[key].map((t, i) => <li key={i}>{t}</li>)}
                </ul>
                {key === 'read' && lesson.table && (
                  <div className="edu-table-wrap">
                    <table className="edu-table">
                      <thead><tr>{lesson.table.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
                      <tbody>
                        {lesson.table.rows.map((r, i) => (
                          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null)}
          </div>

          {questions?.length > 0 && (
            <EduPractice questions={questions} record={record} onFinish={onPractice} />
          )}

          <div className="edu-card-footer">
            <button className={`edu-learn-btn${learned ? ' on' : ''}`} onClick={onLearned}>
              {learned ? '✓ Learned' : 'Mark as learned'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function Education() {
  const [cat, setCat] = useState('all')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null)
  const [learned, setLearned] = useState(loadLearned)
  const [showRules, setShowRules] = useState(true)
  const [practice, setPractice] = useState(loadPractice)

  const recordPractice = (id, score, total, passed) => {
    setPractice(prev => {
      const old = prev[id]
      const next = { ...prev, [id]: { best: Math.max(score, old?.best ?? 0), total, last: score } }
      try { localStorage.setItem(LS_PRACTICE, JSON.stringify(next)) } catch { /* storage full/blocked */ }
      return next
    })
    if (passed && !learned.has(id)) toggleLearned(id)
  }

  const toggleLearned = (id) => {
    setLearned(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      try { localStorage.setItem(LS_KEY, JSON.stringify([...next])) } catch { /* storage full/blocked */ }
      return next
    })
  }

  const counts = useMemo(() => {
    const m = { all: EDU_LESSONS.length }
    for (const l of EDU_LESSONS) m[l.cat] = (m[l.cat] || 0) + 1
    return m
  }, [])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return EDU_LESSONS.filter(l => {
      if (cat !== 'all' && l.cat !== cat) return false
      if (!q) return true
      const hay = [l.title, l.summary, ...(l.tags || []), ...(l.what || []), ...(l.read || []), ...(l.system || []), ...(l.avoid || [])]
        .join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [cat, query])

  const learnedCount = EDU_LESSONS.filter(l => learned.has(l.id)).length
  const pct = Math.round((learnedCount / EDU_LESSONS.length) * 100)
  const passedCount = EDU_LESSONS.filter(l => { const r = practice[l.id]; return r && r.best / r.total >= 0.7 }).length

  return (
    <div className="edu-root">
      <div className="edu-hero">
        <div className="edu-hero-text">
          <h2 className="edu-title">Learn the Market</h2>
          <p className="edu-sub">
            Structure, candlesticks, levels, Fibonacci, volume and risk — each lesson explained in plain words, tied back to how this app makes its calls, with hands-on practice to check yourself.
            Moving-average ideas are translated to your 8 · 15 · 30 · 65 · 200 EMAs.
          </p>
        </div>
        <div className="edu-progress" title={`${learnedCount} of ${EDU_LESSONS.length} lessons marked as learned`}>
          <div className="edu-progress-num">{learnedCount}<span>/{EDU_LESSONS.length}</span></div>
          <div className="edu-progress-bar"><div style={{ width: `${pct}%` }} /></div>
          <div className="edu-progress-lbl">lessons learned</div>
          <div className="edu-progress-sub">{passedCount} practice set{passedCount === 1 ? '' : 's'} passed</div>
        </div>
      </div>

      <div className="edu-rules">
        <button className="edu-rules-toggle" onClick={() => setShowRules(v => !v)} aria-expanded={showRules}>
          <span>Your rules at a glance</span><span aria-hidden="true">{showRules ? '▲' : '▼'}</span>
        </button>
        {showRules && (
          <div className="edu-rules-grid">
            {RULES.map(([k, v]) => (
              <div key={k} className="edu-rule"><span className="edu-rule-k">{k}</span><span className="edu-rule-v">{v}</span></div>
            ))}
          </div>
        )}
      </div>

      <div className="edu-controls">
        <div className="edu-chips" role="tablist" aria-label="Lesson categories">
          {EDU_CATEGORIES.map(c => (
            <button key={c.id} role="tab" aria-selected={cat === c.id}
              className={`edu-chip${cat === c.id ? ' active' : ''}`} onClick={() => setCat(c.id)}>
              <span className="edu-chip-icon" aria-hidden="true">{c.icon}</span>{c.label}
              <span className="edu-chip-count">{counts[c.id] || 0}</span>
            </button>
          ))}
        </div>
        <input className="edu-search" type="search" placeholder="Search lessons (e.g. hammer, VWAP, golden zone)…"
          value={query} onChange={e => setQuery(e.target.value)} aria-label="Search lessons" />
      </div>

      <div className="edu-list">
        {visible.length === 0 && <div className="edu-empty">No lessons match “{query}”.</div>}
        {visible.map(l => (
          <Lesson key={l.id} lesson={l} open={openId === l.id} learned={learned.has(l.id)}
            record={practice[l.id]}
            onToggle={() => setOpenId(openId === l.id ? null : l.id)}
            onLearned={() => toggleLearned(l.id)}
            onPractice={(score, total, passed) => recordPractice(l.id, score, total, passed)} />
        ))}
      </div>

      <p className="edu-disclaimer">
        Educational material only, not financial advice. Patterns and levels raise or lower the odds; none of them guarantee an outcome.
      </p>
    </div>
  )
}
