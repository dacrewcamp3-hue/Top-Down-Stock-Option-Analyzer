// Interactive practice for every Education lesson.
// Question types:
//   mc    — { q, options: [[text, isCorrect, whyText]], explain }
//   pick  — { q, mode: 'candle' | 'level', spec, answer, why: { [index]: text }, hint, explain }
//   num   — { gen: () => ({ q, answer, tol, unit, hint, explain }) }   fresh numbers every attempt
//   order — { q, items: [correct order...], explain }
// Every wrong choice carries its own "why" so a mistake becomes a lesson.
// Chart answers are verified by practiceData.test.js (EMA math, candle definitions).

const UP = '#10b981', DN = '#ef4444', BLUE = '#60a5fa', LIME = '#84cc16'
const NEUTRAL = '#8aacc8'

// ── helpers (only called from event handlers via gen()) ──────────────────────
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1))
const choose = arr => arr[Math.floor(Math.random() * arr.length)]
const usd = v => `$${v.toFixed(2)}`

export function emaSeries(closes, period, seed) {
  const k = 2 / (period + 1)
  let e = seed
  return closes.map(c => { e = e + k * (c - e); return +e.toFixed(3) })
}

// Move Classifier bands (utils/indicators.ts classifyPullback), depth measured from the swing extreme
export function pullbackGrade(pct) {
  if (pct <= 0) return 'at the extreme — wait for a pullback'
  if (pct < 23.6) return 'MICRO pullback — highest conviction'
  if (pct < 38.2) return 'TIGHT pullback — watch for entry if the 15 EMA holds'
  if (pct < 50) return 'NORMAL pullback — the "prime entry zone" if the 15 EMA holds'
  if (pct < 61.8) return 'DEEP pullback — caution; enter only on a strong 2-bar close back above the 15 EMA'
  if (pct < 78.6) return 'full RETRACEMENT — avoid, wait for new structure'
  return 'POTENTIAL REVERSAL — do not enter in the old direction'
}

// ── chart specs used by "pick" questions ─────────────────────────────────────
const levelSpec = (base, levels) => ({ ...base, levels: levels.map(([yv, label]) => ({ y: yv, label, color: NEUTRAL })) })

export const SPEC_HAMMER = {
  label: 'Decline into support with several candle shapes',
  yMin: 44, yMax: 86,
  candles: [[82, 83, 75, 76], [76, 77, 69, 70], [70, 76, 69, 69.5], [69.5, 70, 62, 63], [63, 64, 50, 63.6], [63.6, 69, 63, 68], [68, 72, 67, 71]],
  zones: [{ y1: 50, y2: 53, color: UP, label: 'Support', opacity: 0.18 }],
}

export const SPEC_ENGULF = {
  label: 'Decline followed by a reversal',
  yMin: 50, yMax: 86,
  candles: [[80, 82, 72, 73], [73, 75, 66, 67], [67, 69, 64, 68], [68, 69, 60, 61], [61, 62, 56, 57], [56, 64, 55, 63], [63, 68, 62, 67]],
}

export const SPEC_ANATOMY = {
  label: 'Five different candles',
  yMin: 25, yMax: 90,
  candles: [[40, 80, 38, 78], [70, 72, 30, 32], [55, 75, 35, 55.3], [56, 63, 30, 62], [44, 84, 43, 49]],
}

export const EMA8_ENTRY_CLOSES = [57, 55, 56, 55, 60, 61, 59.5, 63, 66, 69]
export const EMA8_ENTRY_SEED = 59
export const SPEC_EMA8_ENTRY = {
  label: 'Candles crossing the EMA 8 from below',
  yMin: 52, yMax: 72,
  candles: [[60, 61, 56, 57], [57, 58, 54, 55], [55, 57, 53, 56], [56, 57, 54, 55], [55, 61, 55, 60], [60, 62, 58, 61], [61, 61.5, 58.5, 59.5], [59.5, 64, 59, 63], [63, 67, 62, 66], [66, 70, 65, 69]],
  lines: [{ pts: emaSeries(EMA8_ENTRY_CLOSES, 8, EMA8_ENTRY_SEED).map((v, i) => [i, v]), color: LIME, w: 2 }],
  notes: [{ i: 10.1, y: 63.4, text: 'EMA 8', color: LIME, anchor: 'start', bold: true }],
}

export const EMA8_EXIT_CLOSES = [60, 62, 64, 66, 67, 65, 62.5, 62, 60, 59]
export const EMA8_EXIT_SEED = 58
export const SPEC_EMA8_EXIT = {
  label: 'An uptrend that rolls over through the EMA 8',
  yMin: 56, yMax: 70,
  candles: [[59, 60.5, 58.5, 60], [60, 62.5, 59.5, 62], [62, 64.5, 61.5, 64], [64, 66.5, 63.5, 66], [66, 67.8, 65.5, 67], [67, 67.5, 64.5, 65], [65, 65.5, 62, 62.5], [62.5, 63.5, 61.5, 62], [62, 62.5, 59.5, 60], [60, 60.5, 58.5, 59]],
  lines: [{ pts: emaSeries(EMA8_EXIT_CLOSES, 8, EMA8_EXIT_SEED).map((v, i) => [i, v]), color: LIME, w: 2 }],
  notes: [{ i: 10.1, y: 61.3, text: 'EMA 8', color: LIME, anchor: 'start', bold: true }],
}

export const SPEC_ORB = {
  label: 'Opening range followed by a breakout',
  yMin: 44, yMax: 67,
  candles: [[50, 54, 48, 53], [53, 56, 51, 52], [52, 55, 49, 50], [50, 53, 48.5, 52], [52, 55.5, 51, 54], [54, 55, 50.5, 51], [51, 55, 50.5, 54.5], [54.5, 59, 54, 58.5], [58.5, 59, 55.8, 57], [57, 62, 56.5, 61], [61, 65, 60, 64]],
  zones: [{ y1: 48, y2: 56, i1: 0, i2: 5, color: BLUE, opacity: 0.1 }],
  levels: [{ y: 56, color: UP, label: 'ORH' }, { y: 48, color: DN, label: 'ORL' }],
  notes: [{ i: 2.5, y: 45.6, text: 'first 30 min', color: BLUE }],
}

const SPEC_ORB_STOP = levelSpec(
  { label: 'Opening range long trade', yMin: 44, yMax: 67, candles: SPEC_ORB.candles, zones: SPEC_ORB.zones },
  [[58.5, 'A'], [56, 'B'], [52, 'C'], [48, 'D']],
)

const SPEC_STRUCTURE = levelSpec(
  { label: 'An uptrend of swing highs and lows', n: 9, yMin: 10, yMax: 90, lines: [{ pts: [[0, 20], [2, 50], [3, 38], [5, 65], [6, 52], [8, 80]] }] },
  [[65, 'A'], [52, 'B'], [80, 'C'], [38, 'D']],
)

const SPEC_DB = levelSpec(
  { label: 'A double bottom forming', n: 13, yMin: 22, yMax: 90, lines: [{ pts: [[0, 82], [3, 30], [5, 55], [7, 31], [8.8, 58], [9.6, 52], [12.4, 84]] }] },
  [[80, 'A'], [55, 'B'], [42, 'C'], [30, 'D']],
)

const SPEC_HAMMER_STOP = levelSpec(
  { label: 'Hammer long trade', yMin: 44, yMax: 86, candles: SPEC_HAMMER.candles },
  [[67, 'A'], [63.6, 'B'], [56, 'C'], [48.5, 'D']],
)

// ── practice sets, keyed by lesson id ────────────────────────────────────────
export const EDU_PRACTICE = {
  // ───── Market structure ─────
  'structure-basics': [
    {
      type: 'pick', mode: 'level', spec: SPEC_STRUCTURE, answer: 1,
      q: 'This is an uptrend. A close below which line breaks its structure?',
      why: {
        0: "That's the prior high. Dipping back under an old high is a normal pullback — the trend holds while the latest higher low holds.",
        2: "That's the latest high. Falling below a high is just a pullback, not a structure break.",
        3: "That's an older higher low. By the time price gets here, structure already broke at the more recent higher low.",
      },
      hint: 'Find the most recent higher low.',
      explain: 'An uptrend is intact until price closes below the MOST RECENT higher low (B). Mirror for downtrends: a close above the most recent lower high.',
    },
    {
      type: 'mc',
      q: 'In a downtrend, price makes its first higher low but has not made a higher high yet. What is it?',
      options: [
        ['A hint the trend may turn — not confirmed until a higher high follows', true],
        ['A confirmed reversal — buy now', false, 'One higher low is a hint. The reversal is confirmed when a higher high follows it.'],
        ['Proof the downtrend is accelerating', false, 'A higher low means sellers FAILED to make a new low — the opposite of acceleration.'],
      ],
      explain: 'Higher low + higher high = new uptrend. Until then, expect every low in a downtrend to break.',
    },
    {
      type: 'mc',
      q: 'The weekly is in a downtrend; the 5M chart shows a clean uptrend. What is the real picture?',
      options: [
        ['A bounce inside a downtrend — the weekly decides direction', true],
        ['An uptrend — the 5M is the most recent data', false, 'Recency does not beat size. In your confluence weights the 5M counts 1, the weekly counts 8.'],
        ['There is no way to tell', false, 'There is: higher timeframes set direction; lower ones only time the entry.'],
      ],
      explain: 'Read the staircase top-down. A lower-timeframe uptrend against a weekly downtrend is a counter-trend bounce.',
    },
  ],

  bos: [
    {
      type: 'mc',
      q: 'Price just broke above the last swing high (break of structure) and is now far above it. Best plan?',
      options: [
        ['Wait for a pullback toward the broken level, then look for a trigger', true],
        ['Buy immediately before it runs away', false, 'That is chasing: a far-away entry means a wide stop and poor risk:reward. The alert engine also blocks ENTRY alerts stretched more than 1.5% from the 4H 8 EMA.'],
        ['Short it — it is overextended', false, 'A break of structure CONFIRMS the trend. Shorting it with no reversal signal is fighting the trend.'],
      ],
      explain: 'Break → pullback → entry. The broken level often flips into support on the retest.',
    },
    {
      type: 'mc',
      q: 'During that pullback, price closes below the most recent higher low. Now what?',
      options: [
        ['Structure is broken — no long entry; reassess', true],
        ['Buy more — it is cheaper now', false, 'Averaging down after structure breaks turns a small mistake into a big one.'],
        ['Ignore it — only the weekly matters', false, 'The weekly sets bias, but a broken swing on your trading timeframe cancels this specific setup.'],
      ],
      explain: 'A pullback is only a pullback while it holds the last higher low.',
    },
  ],

  timeframes: [
    {
      type: 'order',
      q: 'Put your top-down routine in order, from the first chart you check to the last.',
      items: ['6M Weekly — direction', '3M Daily — confirm direction', '4H — swing trigger', '1H — refine', '15M — swing structure', '5M — snipe the entry'],
      explain: 'Direction comes from the top; timing comes from the bottom. Never start on the 5M and go looking for reasons on the weekly.',
    },
    {
      type: 'mc',
      q: 'Which timeframe carries the most weight in your confluence score?',
      options: [
        ['Weekly (8)', true],
        ['Daily (6)', false, 'The daily is heavy at 6, but the weekly is 8.'],
        ['4H (3)', false, 'The 4H is your trigger timeframe, but it weighs 3.'],
        ['5M (1)', false, 'The 5M weighs only 1 — it is for timing, not direction.'],
      ],
      explain: 'Weights: W8 · D6 · 4H3 · 1H2 · 15M1 · 5M1.',
    },
    {
      type: 'mc',
      q: 'What does a trade need to qualify on confluence?',
      options: [
        ['At least ±60% weighted agreement with 3 or more directional timeframes', true],
        ['Any single timeframe giving a signal', false, 'One timeframe is an opinion, not confluence.'],
        ['All six timeframes agreeing', false, 'That is ideal but rare. The rule is ±60% with at least 3 agreeing.'],
      ],
      explain: 'Confluence = enough weighted timeframes pointing the same way.',
    },
  ],

  liquidity: [
    {
      type: 'mc',
      q: 'Price dips just below a double-bottom low, triggers stops, then closes back inside the range. Most likely?',
      options: [
        ['A liquidity sweep', true],
        ['A confirmed breakdown', false, 'A breakdown needs closes BELOW the level. Closing back inside means the push failed.'],
        ['A fair value gap', false, 'An FVG is a three-candle imbalance, not a poke beyond a low.'],
      ],
      explain: 'Obvious lows hold stop orders. Price often runs them, fills large orders, then reverses.',
    },
    {
      type: 'mc',
      q: 'Which combination is the strongest smart-money setup?',
      options: [
        ['Sweep of a key low + break of structure back up + an FVG/order block to enter on', true],
        ['A single long wick below support', false, 'Without a structure break afterward, a wick is just a wick.'],
        ['Any red candle before a rally', false, 'An order block needs a strong move away from it that breaks structure.'],
      ],
      explain: 'Sweep → structure break → entry on the imbalance left behind.',
    },
    {
      type: 'mc',
      q: 'What does IRL stand for?',
      options: [
        ['Internal Range Liquidity', true],
        ['Institutional Range Level', false, 'A common mix-up on social media. It is Internal Range Liquidity — levels inside the range such as FVGs and order blocks.'],
        ['Inside Reversal Low', false, 'That is not a standard term.'],
      ],
      explain: 'IRL = levels inside the range. ERL (External Range Liquidity) = the range high and low.',
    },
    {
      type: 'mc',
      q: 'On the 4H/1H/15M/5M charts, what does the app draw for you?',
      options: [
        ['BoS and CHoCH automatically; sweeps and order blocks with the Sweeps / Blks buttons', true],
        ['Fair value gaps automatically', false, 'FVGs are calculated but not drawn — mark those yourself.'],
        ['Nothing — smart-money concepts are not in the app', false, 'They are, on the intraday chart timeframes.'],
      ],
      explain: 'Use them as context on top of the gates, never instead of them.',
    },
  ],

  wyckoff: [
    {
      type: 'order',
      q: 'Put the Wyckoff cycle in order.',
      items: ['Accumulation', 'Markup', 'Distribution', 'Markdown'],
      explain: 'Range after a selloff → trend up → range at the top → trend down.',
    },
    {
      type: 'mc',
      q: 'Inside an accumulation range, price drops quickly below the range low on light volume, then snaps back inside. This is…',
      options: [
        ['A spring — sellers are exhausted', true],
        ['The start of markdown', false, 'Markdown breaks the range and STAYS below with momentum. A fast reclaim is the opposite.'],
        ['Distribution', false, 'Distribution forms at the top, after an uptrend.'],
      ],
      explain: 'Spring + reclaim + breakout with volume = accumulation finished.',
    },
    {
      type: 'mc',
      q: 'The app shows a CALL signal, but the Wyckoff check says MARKDOWN. What do you do?',
      options: [
        ['Treat it as a counter-trend bounce: cut size 30–50% or skip, and require all 3 gates open', true],
        ['Ignore Wyckoff — the CALL signal wins', false, 'The conflict costs Trade Score points and raises a warning banner for a reason.'],
        ['Flip to a PUT immediately', false, 'A conflict is not a PUT signal — you would still need the gates to agree.'],
      ],
      explain: 'Phase and direction should agree. When they don\'t, size down or wait.',
    },
  ],

  'reversal-structure': [
    {
      type: 'order',
      q: 'Put the stages of a bottom reversal in order.',
      items: ['Price rejects and trends down', 'Downtrend stalls; several bottoms form', 'Buyers push price up out of the base', 'Break of prior resistance, retest holds as support', 'Next resistance breaks and retests'],
      explain: 'A reversal is a process. The first clean entry is the break-and-retest stage.',
    },
    {
      type: 'mc',
      q: 'Where is the first clean entry in a reversal?',
      options: [
        ['After a prior resistance breaks and is retested as support', true],
        ['At the absolute bottom', false, 'Nobody can reliably pick the low — the stalling phase often makes several fake bottoms.'],
        ['After the first green candle', false, 'One green candle is not a change of structure.'],
      ],
      explain: 'Wait for the flip to be proven: higher low, break, retest.',
    },
  ],

  // ───── Candlesticks ─────
  'candle-anatomy': [
    {
      type: 'pick', mode: 'candle', spec: SPEC_ANATOMY, answer: 2,
      q: 'Click the doji.',
      why: {
        0: 'Long green body — buyers dominated. Not indecision.',
        1: 'Long red body — sellers dominated.',
        3: 'Small body at the top with a long lower wick — that is a hammer shape.',
        4: 'Small body at the bottom with a long upper wick — a shooting-star shape.',
      },
      hint: 'Open and close almost equal.',
      explain: 'A doji opens and closes at nearly the same price: neither side won. Wicks on both sides = long-legged doji.',
    },
    {
      type: 'mc',
      q: 'A doji forms on very low volume in the middle of a sideways range. How much does it mean?',
      options: [
        ['Very little — no level, no volume, no trend to reverse', true],
        ['A strong reversal signal', false, 'Doji matter at the end of trends, at levels, on heavy volume — none of those apply.'],
        ['A guaranteed breakout is coming', false, 'Nothing about a single doji guarantees direction.'],
      ],
      explain: 'Context (location + volume + trend) gives a candle its meaning.',
    },
    {
      type: 'mc',
      q: 'Your chart is on Heikin-Ashi (the app\'s default). Can you read a hammer off it?',
      options: [
        ['No — switch to regular candles; Heikin-Ashi bodies and wicks are averaged', true],
        ['Yes — Heikin-Ashi shows patterns more clearly', false, 'Heikin-Ashi smooths price. Its open, wicks and bodies are calculated, not the real ones.'],
      ],
      explain: 'The app detects patterns on real OHLC in the background. For your own reads, use regular candles.',
    },
  ],

  'hammer-family': [
    {
      type: 'pick', mode: 'candle', spec: SPEC_HAMMER, answer: 4,
      q: 'Click the hammer.',
      why: {
        0: 'A normal red candle in the decline.',
        1: 'A normal red candle in the decline.',
        2: 'Long UPPER wick, small body — that is an inverted hammer: a weaker hint that needs confirmation.',
        3: 'A strong red candle — sellers still in control.',
        5: 'The green follow-through after the signal, not the signal itself.',
        6: 'Continuation candle — the move already started.',
      },
      hint: 'Small body near the top, long lower wick, at support.',
      explain: 'The hammer sits right on support with a long lower wick: sellers pushed down hard and buyers took it all back.',
    },
    {
      type: 'pick', mode: 'level', spec: SPEC_HAMMER_STOP, answer: 3,
      q: 'You buy the close of that hammer. Where does the stop go?',
      why: {
        0: 'That is above your entry — not a stop for a long.',
        1: 'That is your entry price. A stop there gets hit almost immediately.',
        2: 'That is inside the wick. Price already traded there — a normal retest will stop you out.',
      },
      hint: 'Beyond the whole candle, not inside it.',
      explain: 'Stops go just beyond the wick. The wick shows where price was already rejected.',
    },
    {
      type: 'mc',
      q: 'The same shape — small body on top, long lower wick — appears after a strong rally. What is it called?',
      options: [
        ['Hanging man — a warning that selling is showing up', true],
        ['Hammer', false, 'A hammer forms after a DECLINE. Location changes the name and the meaning.'],
        ['Shooting star', false, 'A shooting star has a long UPPER wick.'],
      ],
      explain: 'Same shape, opposite meaning — location decides.',
    },
  ],

  engulfing: [
    {
      type: 'pick', mode: 'candle', spec: SPEC_ENGULF, answer: 5,
      q: 'Click the bullish engulfing candle.',
      why: {
        0: 'A red candle in the decline.',
        1: 'A red candle in the decline.',
        2: 'This small green body sits INSIDE the prior red body — that is a harami (a pause), not an engulfing.',
        3: 'A red candle — still declining.',
        4: 'A red candle — this is the one that gets engulfed next.',
        6: 'Green follow-through. It does not engulf the green candle before it.',
      },
      hint: 'A green body that completely covers the previous red body.',
      explain: 'It opens at/below the prior red close and closes above the prior red open — the whole red body is swallowed.',
    },
    {
      type: 'mc',
      q: 'When do you act on an engulfing candle?',
      options: [
        ['After it closes', true],
        ['As soon as it looks bigger than the prior candle mid-bar', false, 'Bars change until they close. The app\'s alerts use closed bars only for exactly this reason.'],
        ['Before it forms, anticipating it', false, 'That is guessing, not reading.'],
      ],
      explain: 'Only closed candles are real.',
    },
    {
      type: 'mc',
      q: 'Where does the stop go on a bullish engulfing long?',
      options: [
        ['Just below the low of the two-candle pattern', true],
        ['At the engulfing candle\'s open', false, 'That is inside the pattern — normal noise will hit it.'],
        ['No stop needed — engulfing is a strong signal', false, 'Every trade needs a stop. Strong signals still fail.'],
      ],
      explain: 'If price breaks the pattern low, the signal is invalid — that is your exit.',
    },
  ],

  'two-candle': [
    {
      type: 'mc',
      q: 'After a decline, a small green body sits completely inside the prior big red body. What is it?',
      options: [
        ['Bullish harami — a pause that needs confirmation', true],
        ['Bullish engulfing', false, 'Engulfing is the reverse: the second body COVERS the first.'],
        ['Dark cloud cover', false, 'Dark cloud cover is bearish and forms after a rally.'],
      ],
      explain: 'Harami = momentum paused. Wait for a follow-through candle.',
    },
    {
      type: 'mc',
      q: 'After a decline, a green candle opens below the prior red close and closes above the MIDDLE of the red body, but not above its open. That is a…',
      options: [
        ['Piercing line', true],
        ['Bullish engulfing', false, 'To engulf, it would have to close above the red candle\'s OPEN.'],
        ['Tweezer bottom', false, 'Tweezers are two matching lows, not a close into the prior body.'],
      ],
      explain: 'Piercing line = buyers reclaimed more than half of the selling candle.',
    },
    {
      type: 'mc',
      q: 'Two candles in a row print the exact same low after a decline. What does it tell you?',
      options: [
        ['Tweezer bottom — the same price was rejected twice', true],
        ['Nothing — lows don\'t matter', false, 'A price rejected twice is where buyers are defending.'],
        ['The decline will accelerate', false, 'Matching lows show support, not acceleration.'],
      ],
      explain: 'Still wants a follow-through candle and a level behind it.',
    },
  ],

  'three-candle': [
    {
      type: 'mc',
      q: 'Which sequence is a morning star?',
      options: [
        ['Big red → small-bodied candle → big green closing well into the red', true],
        ['Three big green candles in a row', false, 'That is three white soldiers.'],
        ['Big green → small candle → big red', false, 'That is an evening star — the bearish version at a top.'],
      ],
      explain: 'Push down, pause, reversal — a complete turn in three bars.',
    },
    {
      type: 'mc',
      q: 'Three white soldiers finish 3% above the 4H 8 EMA. What does the app\'s alert engine do?',
      options: [
        ['Suppresses the ENTRY — price is stretched more than 1.5% from the 4H 8 EMA', true],
        ['Fires an ENTRY — soldiers are bullish', false, 'The extension guard exists to stop exactly this: buying the third soldier at the top.'],
        ['Fires a PUT', false, 'Extension is not a reversal signal by itself.'],
      ],
      explain: 'Wait for price to come back toward the 8 EMA.',
    },
  ],

  'continuation-candles': [
    {
      type: 'mc',
      q: 'In a rising three methods, the small pullback candles close BELOW the first big candle\'s low. What happened?',
      options: [
        ['The pattern failed', true],
        ['It is still valid — wait for the fifth candle', false, 'The pause must stay inside the first candle. Closing below it breaks the pattern.'],
        ['It turned into a stronger continuation pattern', false, 'A failed pause is not a different bullish pattern.'],
      ],
      explain: 'Continuation patterns are only valid while the pause holds.',
    },
    {
      type: 'mc',
      q: 'You are long. During a "resting" pause, two 4H candles close below the 8 EMA. What does your system say?',
      options: [
        ['Exit — the 4H two-close rule overrides the candle pattern', true],
        ['Hold — it is a continuation pattern', false, 'Your exit rule does not care what the pattern is called.'],
        ['Add more on the dip', false, 'Adding after your exit rule fires is how small losses become big ones.'],
      ],
      explain: 'Two 4H closes below the 8 EMA = EXIT.',
    },
  ],

  // ───── Levels & zones ─────
  'sr-basics': [
    {
      type: 'mc',
      q: 'Resistance breaks on high volume. What is the best entry?',
      options: [
        ['Wait for the retest of the broken level to hold as support', true],
        ['Buy the breakout candle', false, 'That is chasing — it is where fakeouts trap buyers.'],
        ['Short at the old resistance', false, 'Once broken, old resistance tends to act as SUPPORT.'],
      ],
      explain: 'Break → retest → hold = entry.',
    },
    {
      type: 'mc',
      q: 'Where is the worst place to open a long?',
      options: [
        ['Right under resistance', true],
        ['At support after a rejection', false, 'That is a textbook bounce location.'],
        ['On the retest of broken resistance', false, 'That is the flip — a good location.'],
      ],
      explain: 'Buying under resistance means entering where sellers are strongest.',
    },
    {
      type: 'mc',
      q: 'Price is drifting with overlapping candles and doji in the middle of a range. What do you do?',
      options: [
        ['Nothing — wait for one side to win', true],
        ['Buy — it has to break out eventually', false, 'It could break either way. Trading the middle has no edge.'],
        ['Trade every small swing', false, 'Chop eats accounts through many small losses.'],
      ],
      explain: 'Trade the edges or the break — never the middle.',
    },
  ],

  'level-strength': [
    {
      type: 'order',
      q: 'Rank these rejections at support from BEST to WORST.',
      items: ['Immediate strong close away from the level', 'Close away after one small candle', 'Slow drift away from the level', 'Many small candles sitting on the level'],
      explain: 'The faster price leaves a level, the more orders were waiting there.',
    },
    {
      type: 'mc',
      q: 'Resistance has been tested 4 times, with less time between each test (13 days, 8, then 4). This usually means…',
      options: [
        ['Buyers are getting more aggressive — a breakout becomes more likely', true],
        ['Resistance is getting stronger', false, 'Each test uses up sell orders. More tests = weaker level, not stronger.'],
        ['Nothing — time between touches does not matter', false, 'Shrinking gaps between touches show rising pressure.'],
      ],
      explain: '"It held 4 times" is often the setup for the 5th test breaking it.',
    },
  ],

  'supply-demand': [
    {
      type: 'mc',
      q: 'Price rallies, pauses in a tight base, then drops hard. What did that base create?',
      options: [
        ['Rally-Base-Drop → a supply zone (reversal)', true],
        ['Rally-Base-Rally → demand', false, 'The move AWAY from the base was down, not up.'],
        ['Drop-Base-Rally → demand', false, 'The move INTO the base was a rally, not a drop.'],
      ],
      explain: 'Name the move in, the base, then the move out.',
    },
    {
      type: 'mc',
      q: 'What turns a pause into a real zone?',
      options: [
        ['A strong, fast move away from it — often on a volume breakout', true],
        ['Any pause in price', false, 'Most pauses are just pauses. The departure must be strong.'],
        ['Lots of time spent at the level', false, 'More time AT a zone means weaker, not stronger.'],
      ],
      explain: 'Fresh, untested zones with an explosive departure are the best.',
    },
    {
      type: 'mc',
      q: 'Price comes back to a fresh demand zone while the daily is in a strong downtrend. The odds are…',
      options: [
        ['Lower — demand zones work best with the trend', true],
        ['Higher — fresh demand always holds', false, 'Nothing "always" holds; against the trend, zones break more often.'],
        ['The same either way', false, 'Trend context changes the odds a lot.'],
      ],
      explain: 'Trust demand in uptrends and supply in downtrends.',
    },
  ],

  'opening-range': [
    {
      type: 'pick', mode: 'candle', spec: SPEC_ORB, answer: 8,
      q: 'Which candle is the retest entry after the opening-range break?',
      why: {
        0: 'Still inside the first 30 minutes — the range is not finished.',
        1: 'Still inside the first 30 minutes — the range is not finished.',
        2: 'Still inside the first 30 minutes — the range is not finished.',
        3: 'Still inside the first 30 minutes — the range is not finished.',
        4: 'Still inside the first 30 minutes — the range is not finished.',
        5: 'Still inside the first 30 minutes — the range is not finished.',
        6: 'Still inside the range — no break yet.',
        7: 'That is the breakout candle. Buying it is chasing — wait for the retest.',
        9: 'Late — the retest entry already happened one candle earlier.',
        10: 'Late — you would be chasing an extended move.',
      },
      hint: 'After the close above ORH, look for the candle that dips back to ORH and holds.',
      explain: 'Close above ORH → pullback tags ORH and closes back above it → that is the entry.',
    },
    {
      type: 'pick', mode: 'level', spec: SPEC_ORB_STOP, answer: 3,
      q: 'Your Stock Trade Plan is long from the retest. Where does it place the stop?',
      why: {
        0: 'That is above the retest — it is not protecting anything.',
        1: 'That is the range high (ORH) — your entry area. A stop there exits on normal noise.',
        2: 'That is the middle of the range — not the boundary the plan uses.',
      },
      hint: 'The opposite side of the opening range.',
      explain: 'The Stock Trade Plan uses the opposite boundary of the 30-minute range: ORL for longs, ORH for shorts.',
    },
    {
      type: 'mc',
      q: 'It is 9:45 AM and a stock is ripping. Should you enter?',
      options: [
        ['No — the 30-minute range is not built yet, and RiskGuard warns against the first 30 minutes', true],
        ['Yes — the open is where the money is made', false, 'The open is the most volatile, reversal-prone period. The range is not even defined yet.'],
      ],
      explain: 'Mark the range first. Trade the break and retest after 10:00.',
    },
  ],

  gaps: [
    {
      type: 'mc',
      q: 'A stock gaps out of a 3-month base on huge volume after earnings. Which gap type, and does it usually fill fast?',
      options: [
        ['Breakaway — it often does not fill for a long time', true],
        ['Common — it fills soon', false, 'Common gaps are small and inside ranges.'],
        ['Exhaustion — it reverses quickly', false, 'Exhaustion gaps come late in a long move, not out of a base.'],
      ],
      explain: 'Not all gaps fill. Breakaway gaps on big volume often run.',
    },
    {
      type: 'mc',
      q: 'Earnings are 10 days away and you have a clean setup. Your rule?',
      options: [
        ['No new trade — 14 days or fewer is a NO', true],
        ['Caution, but OK', false, 'CAUTION is the 15–30 day window. 14 days or fewer is a hard NO.'],
        ['Fine — earnings don\'t affect options', false, 'Options price in earnings; IV crush can hurt you even when you\'re right on direction.'],
      ],
      explain: 'Earnings ≤14 days = NO · ≤30 days = CAUTION.',
    },
  ],

  // ───── Moving averages ─────
  'ema-stack': [
    {
      type: 'mc',
      q: 'Which EMA is your trigger and trailing stop line?',
      options: [
        ['8', true],
        ['15', false, 'The 15 is your trend line.'],
        ['65', false, 'The 65 is the deep-pullback line.'],
        ['200', false, 'The 200 is the long-term regime line.'],
      ],
      explain: '8 trigger · 15 trend · 30 midfield · 65 pullback · 200 regime.',
    },
    {
      type: 'mc',
      q: 'A strategy you saw online uses the 50 EMA for pullbacks. In your system that is the…',
      options: [
        ['65 EMA', true],
        ['30 EMA', false, 'The 30 is your midfield line, not the deep-pullback line.'],
        ['200 EMA', false, 'The 200 is the regime line.'],
      ],
      explain: '9 → 8 · 13/20 → 15 or 30 · 50 → 65.',
    },
    {
      type: 'mc',
      q: 'Which one is a fully bullish stack?',
      options: [
        ['Price > 8 > 15 > 30 > 65 > 200', true],
        ['200 > 65 > 30 > 15 > 8 > price', false, 'That is fully BEARISH.'],
        ['8 > price > 200 > 15 > 65', false, 'Mixed order = conflict and chop.'],
      ],
      explain: 'Each EMA out of order is overhead traffic.',
    },
  ],

  'ema8-flip': [
    {
      type: 'pick', mode: 'candle', spec: SPEC_EMA8_ENTRY, answer: 5,
      q: 'Which candle completes the LONG trigger (2nd consecutive close above the EMA 8)?',
      why: {
        0: 'Closed below the EMA 8.',
        1: 'Closed below the EMA 8.',
        2: 'Closed below the EMA 8.',
        3: 'Closed below the EMA 8.',
        4: 'That is only the 1st close above — "1 BAR": watch, don\'t trade yet.',
        6: 'This is the retest AFTER the trigger fired.',
        7: 'Late — the trigger already fired two candles ago.',
        8: 'Late — buying here is chasing.',
        9: 'Late — buying here is chasing.',
      },
      hint: 'Count closes above the green line, starting from the first one.',
      explain: 'First close above = warning. Second close above = trigger (Gate 3). The dip that holds the 8 afterwards is the confirmation.',
    },
    {
      type: 'pick', mode: 'candle', spec: SPEC_EMA8_EXIT, answer: 7,
      q: 'You are long. Which candle fires your EXIT (2nd consecutive close below the EMA 8)?',
      why: {
        0: 'Closed above the EMA 8 — trend intact.',
        1: 'Closed above the EMA 8 — trend intact.',
        2: 'Closed above the EMA 8 — trend intact.',
        3: 'Closed above the EMA 8 — trend intact.',
        4: 'Closed above the EMA 8 — trend intact.',
        5: 'A red candle, but it still CLOSED above the EMA 8. Red is not an exit.',
        6: 'First close below — the warning. One more close below is the exit.',
        8: 'Late — the exit fired one candle earlier.',
        9: 'Late — you gave back extra profit.',
      },
      hint: 'Find the first close below the green line, then the next one.',
      explain: 'Two 4H closes below the 8 EMA = EXIT. Not a red candle, not a touch — two closes.',
    },
    {
      type: 'mc',
      q: 'After ONE 4H close above the 8 EMA, the status is…',
      options: [
        ['1 BAR — watch, not trade', true],
        ['LONG — enter now', false, 'The two-close rule filters out single-bar fakeouts. One close is not enough.'],
        ['EXIT', false, 'Exit is for closes BELOW the 8 when you are long.'],
      ],
      explain: 'One bar = watch. Two bars = Gate 3 open.',
    },
  ],

  'ema8-stop': [
    {
      type: 'mc',
      q: 'Price is pulling back toward your stop. What do you do with the stop?',
      options: [
        ['Leave it — stops only move in the direction of the trade', true],
        ['Move it further away to give the trade room', false, 'That quietly turns a 1R loss into a 2R or 3R loss and breaks your math.'],
        ['Remove it until price recovers', false, 'That is how accounts blow up.'],
      ],
      explain: 'Trail the stop up behind the 8 EMA as the trend moves — never backward.',
    },
    {
      type: 'mc',
      q: 'In a strong trend, price wicks into the 8 EMA and bounces. Your trade is…',
      options: [
        ['Still healthy — hold', true],
        ['Over — exit', false, 'A touch is not an exit. Your exit is two 4H CLOSES below the 8.'],
      ],
      explain: 'Strong trends ride the 8. Touches are normal; closes matter.',
    },
  ],

  'ema-cross': [
    {
      type: 'mc',
      q: 'The 65 just crossed above the 200 on the daily. What is the best use of it?',
      options: [
        ['Set a bullish bias, then enter on the next pullback with your trigger', true],
        ['Buy immediately at market', false, 'Crosses lag. By the time 65 crosses 200 a big part of the move can be done.'],
        ['Ignore it completely', false, 'It is useful context for the long-term regime.'],
      ],
      explain: 'Crosses confirm; they do not predict.',
    },
    {
      type: 'mc',
      q: 'In your system, what replaces a 5-8-13 scalping crossover?',
      options: [
        ['8 crossing 15, with the 30 sloping the same way', true],
        ['65 crossing 200', false, 'That is the slow regime cross.'],
        ['Price crossing the 200', false, 'That is a long-term regime change, not a short-term shift.'],
      ],
      explain: 'Short-term shift = 8/15 (+30 confirming) near a level.',
    },
  ],

  'indicators-less': [
    {
      type: 'mc',
      q: 'Which one is NOT a lagging indicator?',
      options: [
        ['Price structure (swing highs/lows) and levels', true],
        ['MACD', false, 'MACD is built from moving averages — lagging.'],
        ['Bollinger Bands', false, 'Built from a moving average and standard deviation — lagging.'],
        ['Moving averages', false, 'Averages of past prices — lagging by definition.'],
      ],
      explain: 'Price is the source. Everything else is calculated from it after the fact.',
    },
    {
      type: 'mc',
      q: 'You keep losing, so you add a fourth oscillator to your chart. What usually happens?',
      options: [
        ['More conflicting signals and later entries', true],
        ['Better accuracy', false, 'Indicators built from the same prices mostly repeat each other — and disagree at the worst times.'],
      ],
      explain: 'If you can\'t explain in one sentence why an indicator is on your chart, remove it.',
    },
  ],

  // ───── Fibonacci ─────
  'fib-retracement': [
    {
      type: 'num',
      gen: () => {
        const L = rint(40, 180), R = rint(12, 60), H = L + R
        const ans = +(H - 0.618 * R).toFixed(2)
        return {
          q: `Uptrend: swing low ${usd(L)} → swing high ${usd(H)}. Where is the 61.8% retracement?`,
          answer: ans, tol: Math.max(0.06, R * 0.004), unit: '$',
          hint: 'Retracements are measured DOWN from the high: High − 0.618 × (High − Low).',
          explain: `${usd(H)} − 0.618 × ${R.toFixed(2)} = ${usd(ans)}.`,
        }
      },
    },
    {
      type: 'num',
      gen: () => {
        const L = rint(40, 180), R = rint(20, 60), H = L + R
        const d = choose([0.15, 0.3, 0.45, 0.55, 0.7, 0.85])
        const P = +(H - d * R).toFixed(2)
        const ans = +(((H - P) / R) * 100).toFixed(1)
        return {
          q: `Uptrend: low ${usd(L)} → high ${usd(H)}. Price has pulled back to ${usd(P)}. How deep is the pullback, in %?`,
          answer: ans, tol: 1, unit: '%',
          hint: 'Depth % = (High − Price) ÷ (High − Low) × 100.',
          explain: `(${usd(H)} − ${usd(P)}) ÷ ${R.toFixed(2)} × 100 = ${ans}%. The Move Classifier grades this as: ${pullbackGrade(ans)}.`,
        }
      },
    },
    {
      type: 'mc',
      q: 'The pullback is 55% deep. The 15 EMA is lost but the 65 EMA holds. What does the Move Classifier say?',
      options: [
        ['Deep pullback — caution; enter only on a strong 2-bar close back above the 15 EMA', true],
        ['Prime entry zone — buy', false, 'The prime entry zone is 38.2–50% WITH the 15 EMA holding.'],
        ['Do not enter — reversal', false, 'That label starts at 78.6%.'],
      ],
      explain: '50–61.8% = DEEP. The 65 EMA is the last major support.',
    },
    {
      type: 'mc',
      q: 'The pullback reaches 70%. A post you saw calls this "the best entry". What does the app say?',
      options: [
        ['Avoid — a full retracement; wait for new structure', true],
        ['Best entry — buy it', false, 'In this system 61.8–78.6% means the trend is in question. Entries need the trend intact.'],
        ['Micro pullback — highest conviction', false, 'Micro is under 23.6%.'],
      ],
      explain: 'Your app grades pullbacks; deeper is not "better value", it is "weaker trend".',
    },
  ],

  'fib-extension': [
    {
      type: 'num',
      gen: () => {
        const L = rint(40, 180), R = rint(12, 60), H = L + R
        const ans = +(H + 0.272 * R).toFixed(2)
        return {
          q: `Swing low ${usd(L)} → swing high ${usd(H)}. Price broke above the high. Where is the 127.2% extension?`,
          answer: ans, tol: Math.max(0.06, R * 0.004), unit: '$',
          hint: '127.2% extension = High + 0.272 × (High − Low)  (same as Low + 1.272 × range).',
          explain: `${usd(H)} + 0.272 × ${R.toFixed(2)} = ${usd(ans)}.`,
        }
      },
    },
    {
      type: 'num',
      gen: () => {
        const L = rint(40, 180), R = rint(12, 60), H = L + R
        const ans = +(H + 0.618 * R).toFixed(2)
        return {
          q: `Swing low ${usd(L)} → swing high ${usd(H)}. Where is the 161.8% extension?`,
          answer: ans, tol: Math.max(0.06, R * 0.004), unit: '$',
          hint: '161.8% extension = High + 0.618 × (High − Low).',
          explain: `${usd(H)} + 0.618 × ${R.toFixed(2)} = ${usd(ans)}.`,
        }
      },
    },
    {
      type: 'mc',
      q: 'Price reaches your Target 1. What does the Exit Plan tell you to do?',
      options: [
        ['Sell half and move the stop to breakeven', true],
        ['Sell everything', false, 'That is Target 2.'],
        ['Add to the position', false, 'Adding at a target means buying where you planned to sell.'],
      ],
      explain: 'Half off at T1 + stop to breakeven = the rest of the trade can no longer become a loss.',
    },
  ],

  'fib-confluence': [
    {
      type: 'mc',
      q: 'Which setup has the most confluence?',
      options: [
        ['61.8% Fib + a prior demand zone + bullish engulfing + higher-timeframe uptrend', true],
        ['A 61.8% Fib level alone', false, 'A Fibonacci level alone is a location, not a reason.'],
        ['Three Fib tools redrawn until one lines up with price', false, 'That is forcing confluence, not finding it.'],
      ],
      explain: 'Count independent reasons: trend, level, Fib, candle, volume.',
    },
    {
      type: 'num',
      gen: () => {
        const A = rint(40, 150), AB = rint(10, 40), B = A + AB
        const C = +(B - AB * choose([0.382, 0.5, 0.618])).toFixed(2)
        const ans = +(C + AB).toFixed(2)
        return {
          q: `Measured move (AB = CD): A ${usd(A)} → B ${usd(B)}, pullback to C ${usd(C)}. Where is D?`,
          answer: ans, tol: 0.06, unit: '$',
          hint: 'D = C + (B − A).',
          explain: `${usd(C)} + (${usd(B)} − ${usd(A)}) = ${usd(ans)}.`,
        }
      },
    },
  ],

  harmonics: [
    {
      type: 'mc',
      q: 'A "perfect" harmonic D point completes in a strong uptrend, but price has not reacted yet. Do you short?',
      options: [
        ['No — wait for a reaction and your normal triggers; the app does not use harmonics', true],
        ['Yes — the ratios completed', false, 'A ratio is a location, not a signal. Trend and gates come first.'],
      ],
      explain: 'Treat D as a level to watch, never an entry by itself.',
    },
  ],

  // ───── Chart patterns ─────
  'reversal-patterns': [
    {
      type: 'pick', mode: 'level', spec: SPEC_DB, answer: 1,
      q: 'Which line must price CLOSE above to confirm this double bottom?',
      why: {
        0: 'That is the measured target, not the confirmation line.',
        2: 'Nothing happened at that price — it is not part of the pattern.',
        3: 'That is the bottoms. Holding them is necessary but does not confirm anything.',
      },
      hint: 'The high between the two bottoms.',
      explain: 'The neckline (B) is the confirmation. Until it breaks, it might just be a pause in a downtrend.',
    },
    {
      type: 'num',
      gen: () => {
        const bot = rint(30, 150), h = rint(6, 30), neck = bot + h
        const ans = neck + h
        return {
          q: `Double bottom: lows at ${usd(bot)}, neckline at ${usd(neck)}. What is the minimum measured target?`,
          answer: ans, tol: 0.06, unit: '$',
          hint: 'Target = neckline + (neckline − bottom).',
          explain: `Pattern height ${usd(h)} projected from the neckline: ${usd(neck)} + ${usd(h)} = ${usd(ans)}.`,
        }
      },
    },
    {
      type: 'mc',
      q: 'Price made a second bottom but has not reached the neckline yet. Is it a double bottom?',
      options: [
        ['Not yet — it is only confirmed when the neckline breaks', true],
        ['Yes — two bottoms is enough', false, 'Many "double bottoms" turn into a third leg down. The neckline break is the proof.'],
      ],
      explain: 'Enter after the neckline break, ideally on the retest.',
    },
  ],

  'continuation-patterns': [
    {
      type: 'num',
      gen: () => {
        const a = rint(30, 120), pole = rint(8, 30), b = a + pole
        const brk = +(b - pole * choose([0.2, 0.3, 0.35])).toFixed(2)
        const ans = +(brk + pole).toFixed(2)
        return {
          q: `Bull flag: the pole ran from ${usd(a)} to ${usd(b)}. Price breaks out of the flag at ${usd(brk)}. Target?`,
          answer: ans, tol: 0.06, unit: '$',
          hint: 'Target = breakout price + pole height.',
          explain: `Pole ${usd(pole)} + breakout ${usd(brk)} = ${usd(ans)}.`,
        }
      },
    },
    {
      type: 'mc',
      q: 'A pennant / symmetrical triangle has not broken yet. Which way will it go?',
      options: [
        ['Treat it as 50/50 — let it pick a side', true],
        ['Always up', false, 'They lean toward the prior trend, but you don\'t trade a lean — you trade the break.'],
        ['Always down', false, 'Nothing about a symmetrical shape says down.'],
      ],
      explain: 'Wait for a close beyond the pattern, ideally the retest.',
    },
    {
      type: 'mc',
      q: 'A falling wedge usually breaks…',
      options: [
        ['Up', true],
        ['Down', false, 'That is the rising wedge.'],
      ],
      explain: 'Falling wedge → up. Rising wedge → down. The app auto-detects both.',
    },
  ],

  breakouts: [
    {
      type: 'mc',
      q: 'Price breaks resistance, then closes back inside the range on the next candle. That is…',
      options: [
        ['A fakeout — breakout buyers are trapped', true],
        ['A successful breakout', false, 'A real break holds outside the range.'],
        ['A retest', false, 'A retest holds ABOVE the broken level. Closing back inside is a failure.'],
      ],
      explain: 'Failed breakouts often fuel the move the other way.',
    },
    {
      type: 'order',
      q: 'Put the 3-step breakout rule in order.',
      items: ['Wait for the level / trend break', 'Wait for the pullback to the broken level', 'Enter on rejection at the level'],
      explain: 'Break → pullback → rejection entry.',
    },
  ],

  trendlines: [
    {
      type: 'mc',
      q: 'To make your trendline fit, you have to cut through many candle bodies. Is it a good trendline?',
      options: [
        ['No — draw through the lows; if it cuts bodies, it is not a real line', true],
        ['Yes — close enough', false, 'Forcing the line makes every touch "count" when none actually did.'],
      ],
      explain: 'Two points draw it; three or more make it meaningful.',
    },
    {
      type: 'mc',
      q: 'Price closes below your uptrend line. What does that mean for a trend trade?',
      options: [
        ['The trend trade is over; a retest from below can become a short setup', true],
        ['Redraw the line so it still holds', false, 'Redrawing to avoid a break is fooling yourself.'],
      ],
      explain: 'Trail your stop to each new higher low while the line holds.',
    },
  ],

  // ───── Volume & VWAP ─────
  'price-volume': [
    {
      type: 'mc',
      q: 'Price is rising but volume is falling. What does it mean?',
      options: [
        ['The uptrend is weakening — tighten stops', true],
        ['The uptrend is strong', false, 'A strong uptrend has RISING volume.'],
        ['A downtrend has started', false, 'Not yet — it is a warning, not a reversal.'],
      ],
      explain: 'Price up + volume down = less fuel.',
    },
    {
      type: 'mc',
      q: 'Price is falling and volume is rising. What does it mean?',
      options: [
        ['The downtrend is strong', true],
        ['A bottom is in', false, 'Rising volume on the way down means sellers are committed.'],
        ['The downtrend is weakening', false, 'That would be falling price with FALLING volume.'],
      ],
      explain: 'Volume confirms the direction it travels with.',
    },
    {
      type: 'mc',
      q: 'In an uptrend, volume spikes on every pullback. What does it tell you?',
      options: [
        ['Sellers are active on dips — the uptrend is weakening', true],
        ['Buyers are loading up', false, 'Heavy volume on DOWN candles is selling pressure.'],
      ],
      explain: 'Healthy pullbacks are quiet.',
    },
  ],

  'volume-profile': [
    {
      type: 'mc',
      q: 'Price is moving into a low-volume "desert". What should you expect?',
      options: [
        ['Fast movement through it', true],
        ['Price to stall there', false, 'Stalling happens at high-volume shelves.'],
        ['A reversal', false, 'Deserts have little trading history to cause a reaction.'],
      ],
      explain: 'Deserts = speed. Shelves = stalls and reactions.',
    },
    {
      type: 'mc',
      q: 'What is the Point of Control (POC)?',
      options: [
        ['The price with the most traded volume', true],
        ['The day\'s closing price', false, 'The close is a single print, not the busiest price.'],
        ['The highest price of the range', false, 'That is the range high.'],
      ],
      explain: 'The POC is often the strongest level on the chart.',
    },
    {
      type: 'mc',
      q: 'The value area holds about what share of the volume?',
      options: [['70%', true], ['50%', false, 'Value area is the standard 70%.'], ['100%', false, '100% would be the whole profile.']],
      explain: 'VAH = top of value, VAL = bottom of value.',
    },
  ],

  vwap: [
    {
      type: 'mc',
      q: 'Which VWAP event can open Gate 3 in your app?',
      options: [
        ['A VWAP 2-bar cross', true],
        ['Any touch of VWAP', false, 'A touch is not a cross. The rule needs two bars.'],
        ['Price 3% above VWAP', false, 'That is extended — a snap-back risk, not a trigger.'],
      ],
      explain: 'Gate 3 = two 4H closes beyond the 8 EMA, OR ORB break + retest, OR a VWAP 2-bar cross.',
    },
    {
      type: 'mc',
      q: 'Where should you anchor an anchored VWAP?',
      options: [
        ['A meaningful swing high/low that launched a strong move', true],
        ['Every minor swing', false, 'Too many anchors = noise.'],
        ['Any random bar', false, 'The anchor should mark an event that matters.'],
      ],
      explain: 'It shows the average cost of everyone who traded since that event.',
    },
    {
      type: 'mc',
      q: 'The market is choppy and price crosses VWAP every few bars. How useful is VWAP right now?',
      options: [
        ['Much less — VWAP works best when price trends on one side of it', true],
        ['More useful than ever', false, 'Constant crosses give constant false signals.'],
      ],
      explain: 'Above VWAP = buyers in control today; but only if price stays there.',
    },
  ],

  divergence: [
    {
      type: 'mc',
      q: 'Price makes a higher high, RSI makes a lower high. That is…',
      options: [
        ['Regular bearish divergence', true],
        ['Hidden bullish divergence', false, 'Hidden bullish = price higher LOW, RSI lower low.'],
        ['Regular bullish divergence', false, 'That is price lower low, RSI higher low.'],
      ],
      explain: 'The rally is losing steam — a warning, not an entry.',
    },
    {
      type: 'mc',
      q: 'In an uptrend, price makes a higher low while RSI makes a lower low. That is…',
      options: [
        ['Hidden bullish divergence — the trend likely continues', true],
        ['Regular bearish divergence', false, 'That is about highs, not lows.'],
      ],
      explain: 'Hidden divergence = continuation. Regular divergence = possible reversal.',
    },
    {
      type: 'mc',
      q: 'For a bullish momentum read, your app wants RSI(14)…',
      options: [
        ['Above its EMA(20) signal line and above 44', true],
        ['Above 70', false, '70 is the classic "overbought" line — not your rule.'],
        ['Below 30', false, 'That is the classic "oversold" line — not your rule.'],
      ],
      explain: 'Bearish: below the signal line and below 43.',
    },
  ],

  // ───── Risk & execution ─────
  'risk-reward': [
    {
      type: 'num',
      gen: () => {
        const E = rint(40, 200), r = choose([1, 1.5, 2, 2.5, 3, 4]), k = choose([1.5, 2, 2.5, 3])
        const S = E - r, T = E + k * r
        return {
          q: `Long at ${usd(E)}, stop ${usd(S)}, target ${usd(T)}. What is the reward:risk (R multiple)?`,
          answer: k, tol: 0.05, unit: 'R',
          hint: 'R = (Target − Entry) ÷ (Entry − Stop).',
          explain: `(${usd(T)} − ${usd(E)}) ÷ (${usd(E)} − ${usd(S)}) = ${(k * r).toFixed(2)} ÷ ${r.toFixed(2)} = ${k}R.`,
        }
      },
    },
    {
      type: 'num',
      gen: () => {
        const x = choose([1, 1.5, 2, 3, 4])
        const ans = +(100 / (1 + x)).toFixed(1)
        return {
          q: `At ${x}:1 reward:risk, what win rate do you need just to break even (in %)?`,
          answer: ans, tol: 0.6, unit: '%',
          hint: 'Break-even win rate = 1 ÷ (1 + reward/risk).',
          explain: `1 ÷ (1 + ${x}) = ${ans}%. Anything above that is profit over many trades.`,
        }
      },
    },
    {
      type: 'mc',
      q: 'You win 40% of your trades at 2:1, risking 1R each time. After 10 trades you are…',
      options: [
        ['+2R', true],
        ['−2R', false, '6 losses = −6R; 4 wins × 2R = +8R. Net +2R.'],
        ['Break-even', false, 'Break-even at 2:1 is about 33%. 40% is above it.'],
      ],
      explain: 'Good reward:risk lets you be wrong more often than right and still grow.',
    },
  ],

  'entry-checklist': [
    {
      type: 'order',
      q: 'Put the entry decision in order.',
      items: ['Direction — Gates 1 & 2 (weekly, daily)', 'Location — a level, zone, Fib or EMA', 'Timing — Gate 3 trigger fires', 'Plan — stop and targets set', 'Execute'],
      explain: 'Why this direction? Why here? Why now? Where am I wrong? Then click buy.',
    },
    {
      type: 'mc',
      q: 'All three gates are open, but the Trade Score is 38. What do you do?',
      options: [
        ['Wait — below 42 means wait for a better setup', true],
        ['Enter — the gates are open', false, 'Gates open the door; the score says the setup quality is low.'],
      ],
      explain: '78+ strong · 60–77 confirmed · 42–59 developing · below 42 wait.',
    },
    {
      type: 'mc',
      q: 'VIX is 31 and the weekly is bearish. A CALL setup appears. What happens?',
      options: [
        ['CALLs are blocked', true],
        ['Take it with full size', false, 'That combination is exactly what the regime block prevents.'],
        ['Take it if the Trade Score is high', false, 'The block is not overridden by the score.'],
      ],
      explain: 'VIX above 28 + bearish weekly = no CALLs.',
    },
  ],

  exits: [
    {
      type: 'mc',
      q: 'You hold a CALL. Two 4H closes print below the 8 EMA, but you are only down a little and "it will come back". You…',
      options: [
        ['Exit — the rule fired', true],
        ['Hold and hope', false, 'Hope is not an exit rule. Small losses are the cost of business; big ones end careers.'],
        ['Buy more to average down', false, 'Adding to a trade your rules say to exit compounds the mistake.'],
      ],
      explain: 'Pick the exit rule before you enter, then follow it.',
    },
    {
      type: 'mc',
      q: 'The options Trade Plan\'s premium stop is…',
      options: [
        ['−25% of the premium you paid', true],
        ['−50%', false, 'The plan uses −25%.'],
        ['No stop — options can come back', false, 'Time decay means waiting usually costs more.'],
      ],
      explain: 'Premium rules: −25% stop · +50% trail or take profit · exit about 7 days before expiry.',
    },
  ],

  'time-of-day': [
    {
      type: 'mc',
      q: 'Which part of the session is most prone to chop and fakeouts?',
      options: [
        ['Midday', true],
        ['The morning momentum window (after the first 30 minutes)', false, 'That is when breakouts follow through most often.'],
      ],
      explain: 'Volume drops midday; ranges form and breakouts fail more often.',
    },
    {
      type: 'mc',
      q: 'CPI comes out in 2 days and you want to buy a CALL. What is the app\'s guidance?',
      options: [
        ['Stand aside or cut size by 50% or more', true],
        ['Full size — news is opportunity', false, 'News moves are violent and two-way, and IV often collapses right after.'],
      ],
      explain: 'Extreme macro risk within 5 days = stand aside or size down.',
    },
  ],

  'order-types': [
    {
      type: 'mc',
      q: 'The stock is at $48. You want in ONLY if it breaks above $50. Which order?',
      options: [
        ['Buy stop at $50', true],
        ['Buy limit at $50', false, 'A buy limit means "at $50 or lower" — with price at $48 it fills right away, before any break.'],
        ['Market order', false, 'That buys now at $48, not on the break.'],
      ],
      explain: 'Buy stop = only if price rises to your level. Buy limit = only at your price or better.',
    },
    {
      type: 'mc',
      q: 'Best order type for an option with a wide bid/ask spread?',
      options: [
        ['Limit order near the mid-price', true],
        ['Market order', false, 'A market order fills at the ask — on a wide spread that is an instant loss.'],
      ],
      explain: 'Use limits for options, especially near the open.',
    },
  ],

  'daily-rules': [
    {
      type: 'mc',
      q: 'You hit your max daily loss at 11 AM. A great setup appears at 1 PM. You…',
      options: [
        ['Are done for the day', true],
        ['Take it — it is an A+ setup', false, 'The daily loss limit exists for exactly this moment. Tomorrow there will be another setup.'],
      ],
      explain: 'Small red days are fine. Big red days are not.',
    },
    {
      type: 'mc',
      q: 'The signal candle has 20 minutes left and looks perfect. You…',
      options: [
        ['Wait for it to close', true],
        ['Enter now to get a better price', false, 'Candles change until they close. The app\'s alerts only use closed bars for this reason.'],
      ],
      explain: 'No trading the forming bar.',
    },
  ],

  'swing-strategies': [
    {
      type: 'mc',
      q: 'The EMAs are flat and tangled, and price bounces between two clear edges. Which playbook fits?',
      options: [
        ['Range', true],
        ['Trend', false, 'Trend needs rising, fanned-out EMAs.'],
        ['Fade', false, 'Fades are against strong momentum — there is no momentum here.'],
      ],
      explain: 'Range = buy rejections at support, sell at resistance.',
    },
    {
      type: 'mc',
      q: 'Which playbook is this app built for?',
      options: [
        ['Trend — pullback + trigger in the direction of the gates', true],
        ['Range', false, 'The gates look for directional trends, not boxes.'],
        ['Fade', false, 'Fading is counter-trend — the opposite of the gates.'],
      ],
      explain: 'Range and fade trades are outside the system — size them small or skip them.',
    },
  ],

  'big-picture': [
    {
      type: 'mc',
      q: 'An old cycle chart says next year is a "panic year". What do you do with it?',
      options: [
        ['Background only — trade the charts and the gates', true],
        ['Go to cash for the year', false, 'Cycle charts are historical curiosities, not timing tools.'],
      ],
      explain: 'Context, not signals.',
    },
    {
      type: 'mc',
      q: 'Pivot points are calculated from…',
      options: [
        ['The prior day\'s high, low and close', true],
        ['The 200 EMA', false, 'Pivots are pure price math, not moving averages.'],
        ['The volume profile', false, 'That gives POC/VAH/VAL, not pivots.'],
      ],
      explain: 'Many intraday traders watch them, which can make them self-fulfilling. The app does not use them.',
    },
  ],
}

