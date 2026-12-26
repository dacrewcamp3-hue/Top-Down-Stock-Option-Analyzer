// Interactive practice for one lesson. Every mistake shows WHY it is wrong,
// and the learner keeps trying until they find the right answer.
import { useState } from 'react'
import EduDiagram from './EduDiagram'

const PASS = 0.7

function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Build a fresh run: shuffle answer choices, generate new numbers. Called from click handlers only.
function prepare(questions) {
  return questions.map(q => {
    if (q.type === 'mc') return { ...q, options: shuffle(q.options) }
    if (q.type === 'num') return { type: 'num', ...q.gen() }
    if (q.type === 'order') {
      let pool = shuffle(q.items)
      for (let t = 0; t < 5 && pool.every((v, i) => v === q.items[i]); t++) pool = shuffle(q.items)
      return { ...q, pool }
    }
    return q
  })
}

const parseNum = s => parseFloat(String(s).replace(/[$,%R\s]/gi, ''))

function Feedback({ kind, children }) {
  return <div className={`edu-fb edu-fb-${kind}`} role="status">{children}</div>
}

function McQuestion({ q, onDone }) {
  const [wrong, setWrong] = useState([])
  const [solved, setSolved] = useState(false)
  const [last, setLast] = useState(null)
  const choose = (opt, i) => {
    if (solved || wrong.includes(i)) return
    setLast(i)
    if (opt[1]) { setSolved(true); onDone(wrong.length === 0) } else setWrong(w => [...w, i])
  }
  const lastOpt = last != null ? q.options[last] : null
  return (
    <>
      <div className="edu-q-opts">
        {q.options.map((opt, i) => {
          const state = solved && opt[1] ? 'ok' : wrong.includes(i) ? 'bad' : ''
          return (
            <button key={i} className={`edu-q-opt ${state}`} onClick={() => choose(opt, i)}
              disabled={solved || wrong.includes(i)}>
              <span className="edu-q-letter">{String.fromCharCode(65 + i)}</span>{opt[0]}
            </button>
          )
        })}
      </div>
      {lastOpt && !lastOpt[1] && !solved && (
        <Feedback kind="bad"><b>Not quite.</b> {lastOpt[2] ?? 'Look again at the lesson above.'} Try another answer.</Feedback>
      )}
      {solved && <Feedback kind="ok"><b>{wrong.length === 0 ? 'Correct!' : 'Got it.'}</b> {q.explain}</Feedback>}
    </>
  )
}

function PickQuestion({ q, onDone }) {
  const [wrong, setWrong] = useState([])
  const [solved, setSolved] = useState(false)
  const [last, setLast] = useState(null)
  const pick = i => {
    if (solved || wrong.includes(i)) return
    setLast(i)
    if (i === q.answer) { setSolved(true); onDone(wrong.length === 0) } else setWrong(w => [...w, i])
  }
  const marks = {}
  wrong.forEach(i => { marks[i] = 'bad' })
  if (solved) marks[q.answer] = 'ok'
  return (
    <>
      <div className="edu-q-chart">
        <EduDiagram spec={q.spec} pick={q.mode} onPick={pick} marks={marks} disabled={solved} />
        {!solved && <div className="edu-q-chart-tip">Click a {q.mode === 'candle' ? 'candle' : 'line'} on the chart</div>}
      </div>
      {last != null && last !== q.answer && !solved && (
        <Feedback kind="bad">
          <b>Not quite.</b> {q.why?.[last] ?? 'That is not it.'}{wrong.length >= 2 && q.hint ? <> <i>Hint: {q.hint}</i></> : ''}
        </Feedback>
      )}
      {solved && <Feedback kind="ok"><b>{wrong.length === 0 ? 'Correct!' : 'Got it.'}</b> {q.explain}</Feedback>}
    </>
  )
}

function NumQuestion({ q, onDone }) {
  const [val, setVal] = useState('')
  const [tries, setTries] = useState(0)
  const [solved, setSolved] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [lastWrong, setLastWrong] = useState(null)
  const check = e => {
    e.preventDefault()
    if (solved) return
    const v = parseNum(val)
    if (!Number.isFinite(v)) return
    if (Math.abs(v - q.answer) <= q.tol) { setSolved(true); onDone(tries === 0) }
    else { setTries(t => t + 1); setLastWrong(v) }
  }
  const reveal = () => { setRevealed(true); setSolved(true); onDone(false) }
  const fmt = q.unit === '$' ? `$${q.answer.toFixed(2)}` : `${q.answer}${q.unit === '%' ? '%' : q.unit === 'R' ? 'R' : ''}`
  return (
    <>
      <form className="edu-q-num" onSubmit={check}>
        {q.unit === '$' && <span className="edu-q-unit">$</span>}
        <input type="text" inputMode="decimal" value={val} onChange={e => setVal(e.target.value)}
          disabled={solved} placeholder="Your answer" aria-label="Your answer" />
        {q.unit === '%' && <span className="edu-q-unit">%</span>}
        {q.unit === 'R' && <span className="edu-q-unit">R</span>}
        <button type="submit" className="edu-q-btn" disabled={solved || !val.trim()}>Check</button>
      </form>
      {lastWrong != null && !solved && (
        <Feedback kind="bad">
          <b>Not quite</b> — {lastWrong} is {lastWrong > q.answer ? 'too high' : 'too low'}. <i>{q.hint}</i>
          {tries >= 2 && <button className="edu-q-link" onClick={reveal}>Show me the answer</button>}
        </Feedback>
      )}
      {solved && (
        <Feedback kind={revealed ? 'info' : 'ok'}>
          <b>{revealed ? `Answer: ${fmt}.` : tries === 0 ? 'Correct!' : 'Got it.'}</b> {q.explain}
        </Feedback>
      )}
    </>
  )
}

function OrderQuestion({ q, onDone }) {
  const [picked, setPicked] = useState([])
  const [result, setResult] = useState(null)   // null | 'ok' | array of booleans
  const [tries, setTries] = useState(0)
  const solved = result === 'ok' || result === 'revealed'
  const remaining = q.pool.filter(it => !picked.includes(it))
  const add = it => { if (!solved) { setPicked(p => [...p, it]); if (Array.isArray(result)) setResult(null) } }
  const remove = it => { if (!solved) { setPicked(p => p.filter(x => x !== it)); setResult(null) } }
  const check = () => {
    const marks = picked.map((it, i) => it === q.items[i])
    if (marks.every(Boolean)) { setResult('ok'); onDone(tries === 0) }
    else { setResult(marks); setTries(t => t + 1) }
  }
  const reveal = () => { setPicked(q.items); setResult('revealed'); onDone(false) }
  return (
    <>
      <div className="edu-q-order">
        <div className="edu-q-order-col">
          <div className="edu-q-order-lbl">Your order {solved ? '' : '(click to remove)'}</div>
          {picked.length === 0 && <div className="edu-q-order-empty">Click items on the right in the correct order</div>}
          {picked.map((it, i) => {
            const st = solved ? 'ok' : Array.isArray(result) ? (result[i] ? 'ok' : 'bad') : ''
            return (
              <button key={it} className={`edu-q-order-item ${st}`} onClick={() => remove(it)} disabled={solved}>
                <span className="edu-q-letter">{i + 1}</span>{it}
              </button>
            )
          })}
        </div>
        <div className="edu-q-order-col">
          <div className="edu-q-order-lbl">Choices</div>
          {remaining.map(it => (
            <button key={it} className="edu-q-order-item" onClick={() => add(it)}>{it}</button>
          ))}
          {remaining.length === 0 && !solved && (
            <button className="edu-q-btn" onClick={check}>Check order</button>
          )}
        </div>
      </div>
      {Array.isArray(result) && (
        <Feedback kind="bad">
          <b>{result.filter(Boolean).length} of {result.length} in the right spot.</b> Red items are out of place — click them to remove and try again.
          {tries >= 2 && <button className="edu-q-link" onClick={reveal}>Show me the answer</button>}
        </Feedback>
      )}
      {solved && <Feedback kind={result === 'revealed' ? 'info' : 'ok'}><b>{result === 'revealed' ? 'Here is the order.' : tries === 0 ? 'Correct!' : 'Got it.'}</b> {q.explain}</Feedback>}
    </>
  )
}

const RENDER = { mc: McQuestion, pick: PickQuestion, num: NumQuestion, order: OrderQuestion }

export default function EduPractice({ questions, record, onFinish }) {
  const [run, setRun] = useState(null)        // prepared questions
  const [idx, setIdx] = useState(0)
  const [results, setResults] = useState([])  // first-try correctness per question
  const [answered, setAnswered] = useState(false)
  const [runId, setRunId] = useState(0)

  if (!questions?.length) return null
  const total = questions.length

  const start = () => {
    setRun(prepare(questions)); setIdx(0); setResults([]); setAnswered(false); setRunId(r => r + 1)
  }
  const done = firstTry => { setResults(r => [...r, firstTry]); setAnswered(true) }
  const next = () => {
    if (idx + 1 < run.length) { setIdx(idx + 1); setAnswered(false) }
    else {
      const score = results.filter(Boolean).length
      onFinish?.(score, total, score / total >= PASS)
      setIdx(run.length)
    }
  }

  // Intro
  if (!run) {
    return (
      <div className="edu-practice edu-practice-intro">
        <div>
          <div className="edu-practice-title">Practice this lesson</div>
          <div className="edu-practice-sub">
            {total} question{total > 1 ? 's' : ''} · charts to click, numbers to work out, and an explanation for every wrong answer.
            {record && <> Best so far: <b>{record.best}/{record.total}</b>.</>}
          </div>
        </div>
        <button className="edu-q-btn edu-q-btn-lg" onClick={start}>{record ? 'Practice again' : 'Start practice'}</button>
      </div>
    )
  }

  // Summary
  if (idx >= run.length) {
    const score = results.filter(Boolean).length
    const passed = score / total >= PASS
    const missed = run.map((q, i) => (results[i] ? null : q)).filter(Boolean)
    return (
      <div className="edu-practice">
        <div className={`edu-practice-result ${passed ? 'pass' : 'retry'}`}>
          <div className="edu-practice-score">{score}<span>/{total}</span></div>
          <div>
            <div className="edu-practice-title">{score === total ? 'Perfect — you know this one.' : passed ? 'Passed — lesson marked as learned.' : 'Keep going — re-read the lesson and try again.'}</div>
            <div className="edu-practice-sub">Score counts answers you got right on the first try. You need {Math.ceil(total * PASS)} to pass.</div>
          </div>
        </div>
        {missed.length > 0 && (
          <div className="edu-practice-review">
            <div className="edu-sec-label">Review what you missed</div>
            <ul>{missed.map((q, i) => <li key={i}><b>{q.q}</b> — {q.explain}</li>)}</ul>
          </div>
        )}
        <div className="edu-practice-nav">
          <button className="edu-q-btn" onClick={start}>Try again{run.some(q => q.type === 'num') ? ' (new numbers)' : ''}</button>
        </div>
      </div>
    )
  }

  const q = run[idx]
  const Q = RENDER[q.type]
  return (
    <div className="edu-practice">
      <div className="edu-practice-head">
        <span className="edu-practice-title">Practice</span>
        <span className="edu-practice-dots" aria-label={`Question ${idx + 1} of ${total}`}>
          {run.map((_, i) => (
            <span key={i} className={`edu-dot${i === idx ? ' cur' : ''}${i < results.length ? (results[i] ? ' ok' : ' miss') : ''}`} />
          ))}
        </span>
        <span className="edu-practice-count">{idx + 1} / {total}</span>
      </div>
      <div className="edu-q-text">{q.q}</div>
      <Q key={`${runId}-${idx}`} q={q} onDone={done} />
      {answered && (
        <div className="edu-practice-nav">
          <button className="edu-q-btn" onClick={next}>{idx + 1 < run.length ? 'Next question →' : 'See my score'}</button>
        </div>
      )}
    </div>
  )
}
