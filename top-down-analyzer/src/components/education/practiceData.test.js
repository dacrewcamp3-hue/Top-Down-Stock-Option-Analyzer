import { describe, it, expect } from 'vitest'
import { EDU_LESSONS } from './eduContent'
import {
  EDU_PRACTICE, emaSeries, pullbackGrade,
  SPEC_HAMMER, SPEC_ENGULF, SPEC_ANATOMY, SPEC_ORB,
  EMA8_ENTRY_CLOSES, EMA8_ENTRY_SEED, EMA8_EXIT_CLOSES, EMA8_EXIT_SEED,
} from './practiceData'

const findQ = (lessonId, pred) => EDU_PRACTICE[lessonId].find(pred)

// index of the 2nd consecutive close beyond the EMA (dir: 1 above, -1 below)
function secondClose(closes, ema, dir) {
  let run = 0
  for (let i = 0; i < closes.length; i++) {
    const beyond = dir > 0 ? closes[i] > ema[i] : closes[i] < ema[i]
    run = beyond ? run + 1 : 0
    if (run === 2) return i
  }
  return -1
}

describe('education practice — structure', () => {
  it('every lesson has its own practice set, and every set belongs to a lesson', () => {
    const ids = EDU_LESSONS.map(l => l.id)
    for (const id of ids) expect(EDU_PRACTICE[id]?.length, id).toBeGreaterThan(0)
    for (const id of Object.keys(EDU_PRACTICE)) expect(ids).toContain(id)
  })

  it('multiple-choice questions have exactly one correct answer and a reason for every wrong one', () => {
    for (const [id, qs] of Object.entries(EDU_PRACTICE)) {
      for (const q of qs.filter(x => x.type === 'mc')) {
        expect(q.options.filter(o => o[1]).length, `${id}: ${q.q}`).toBe(1)
        for (const o of q.options.filter(x => !x[1])) expect(o[2], `${id}: ${o[0]}`).toBeTruthy()
        expect(q.explain, id).toBeTruthy()
      }
    }
  })

  it('chart-pick answers point at a real candle / line', () => {
    for (const [id, qs] of Object.entries(EDU_PRACTICE)) {
      for (const q of qs.filter(x => x.type === 'pick')) {
        const n = q.mode === 'candle' ? q.spec.candles.length : q.spec.levels.length
        expect(q.answer, id).toBeGreaterThanOrEqual(0)
        expect(q.answer, id).toBeLessThan(n)
        expect(q.why?.[q.answer], `${id}: no "why" on the right answer`).toBeUndefined()
      }
    }
  })

  it('order questions have unique items', () => {
    for (const qs of Object.values(EDU_PRACTICE)) {
      for (const q of qs.filter(x => x.type === 'order')) expect(new Set(q.items).size).toBe(q.items.length)
    }
  })

  it('number generators produce consistent, finite answers', () => {
    for (const [id, qs] of Object.entries(EDU_PRACTICE)) {
      for (const q of qs.filter(x => x.type === 'num')) {
        for (let k = 0; k < 200; k++) {
          const g = q.gen()
          expect(Number.isFinite(g.answer), id).toBe(true)
          expect(g.tol, id).toBeGreaterThan(0)
          expect(g.q && g.explain && g.hint, id).toBeTruthy()
        }
      }
    }
  })
})

describe('education practice — chart answers are correct', () => {
  it('EMA 8 LONG trigger is the 2nd consecutive close above the EMA', () => {
    const ema = emaSeries(EMA8_ENTRY_CLOSES, 8, EMA8_ENTRY_SEED)
    const q = findQ('ema8-flip', x => x.type === 'pick' && /LONG/.test(x.q))
    expect(secondClose(EMA8_ENTRY_CLOSES, ema, 1)).toBe(q.answer)
    // candle closes in the spec match the close series used for the EMA
    expect(q.spec.candles.map(c => c[3])).toEqual(EMA8_ENTRY_CLOSES)
  })

  it('EMA 8 EXIT is the 2nd consecutive close below the EMA', () => {
    const ema = emaSeries(EMA8_EXIT_CLOSES, 8, EMA8_EXIT_SEED)
    const q = findQ('ema8-flip', x => x.type === 'pick' && /EXIT/.test(x.q))
    expect(secondClose(EMA8_EXIT_CLOSES, ema, -1)).toBe(q.answer)
    expect(q.spec.candles.map(c => c[3])).toEqual(EMA8_EXIT_CLOSES)
  })

  it('only the answer candle is a bullish engulfing', () => {
    const c = SPEC_ENGULF.candles
    const hits = c.map((cur, i) => {
      if (i === 0) return false
      const [po, , , pc] = c[i - 1], [o, , , cl] = cur
      return pc < po && cl > o && o <= pc && cl >= po
    })
    expect(hits.filter(Boolean).length).toBe(1)
    expect(hits.indexOf(true)).toBe(findQ('engulfing', x => x.type === 'pick').answer)
  })

  it('only the answer candle is a hammer (and it sits on support)', () => {
    const isHammer = ([o, h, l, c]) => {
      const body = Math.abs(c - o), lower = Math.min(o, c) - l, upper = h - Math.max(o, c)
      return lower >= 2 * body && upper <= body && lower > 0
    }
    const hits = SPEC_HAMMER.candles.map(isHammer)
    expect(hits.filter(Boolean).length).toBe(1)
    const ans = findQ('hammer-family', x => x.type === 'pick' && x.mode === 'candle').answer
    expect(hits.indexOf(true)).toBe(ans)
    const z = SPEC_HAMMER.zones[0]
    expect(SPEC_HAMMER.candles[ans][2]).toBeGreaterThanOrEqual(z.y1)
    expect(SPEC_HAMMER.candles[ans][2]).toBeLessThanOrEqual(z.y2)
  })

  it('hammer stop answer sits below the hammer low; other lines do not', () => {
    const q = findQ('hammer-family', x => x.type === 'pick' && x.mode === 'level')
    const low = SPEC_HAMMER.candles[4][2]
    const below = q.spec.levels.map(l => l.y < low)
    expect(below.filter(Boolean).length).toBe(1)
    expect(below.indexOf(true)).toBe(q.answer)
  })

  it('only the answer candle is a doji', () => {
    const doji = SPEC_ANATOMY.candles.map(([o, h, l, c]) => Math.abs(c - o) <= 0.1 * (h - l))
    expect(doji.filter(Boolean).length).toBe(1)
    expect(doji.indexOf(true)).toBe(findQ('candle-anatomy', x => x.type === 'pick').answer)
  })

  it('ORB retest answer is the first candle after the break that tags ORH and closes above it', () => {
    const orh = 56, c = SPEC_ORB.candles
    expect(Math.max(...c.slice(0, 6).map(x => x[1]))).toBe(orh)
    expect(Math.min(...c.slice(0, 6).map(x => x[2]))).toBe(48)
    const brk = c.findIndex((x, i) => i >= 6 && x[3] > orh)
    const retest = c.findIndex((x, i) => i > brk && x[2] <= orh + 0.3 && x[3] > orh)
    expect(retest).toBe(findQ('opening-range', x => x.type === 'pick' && x.mode === 'candle').answer)
  })

  it('ORB stop answer is the range low (ORL = 48)', () => {
    const q = findQ('opening-range', x => x.type === 'pick' && x.mode === 'level')
    expect(q.spec.levels[q.answer].y).toBe(48)
  })
})

describe('pullbackGrade matches the Move Classifier bands', () => {
  it.each([
    [10, 'MICRO'], [30, 'TIGHT'], [45, 'NORMAL'], [55, 'DEEP'], [70, 'RETRACEMENT'], [85, 'REVERSAL'],
  ])('%s%% → %s', (pct, word) => {
    expect(pullbackGrade(pct)).toContain(word)
  })
})
