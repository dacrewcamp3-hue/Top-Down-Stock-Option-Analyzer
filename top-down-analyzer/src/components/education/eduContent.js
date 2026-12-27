// Education tab content.
// Written in our own words from the user's saved study images, then re-tuned to the
// app's rules: EMAs 8/15/30/65/200 only (a 9 EMA idea becomes the 8, a 50 becomes the 65,
// a 20 becomes the 15/30), timeframes W/D/4H/1H/15M/5M, the three gates, the 4H EMA 8
// two-close rule, the 30-min ORB, and the exit plan (1.5×ATR stop, T1 = sell half, T2 = full exit).
// No numbers from the source images are repeated unless they are standard definitions
// (Fibonacci ratios, 70% value area) or simple arithmetic we can verify (risk:reward table).

export const EDU_CATEGORIES = [
  { id: 'all',       label: 'All',                 icon: '◎' },
  { id: 'structure', label: 'Market Structure',    icon: '⟋' },
  { id: 'candles',   label: 'Candlesticks',        icon: '▮' },
  { id: 'levels',    label: 'Levels & Zones',      icon: '▭' },
  { id: 'ema',       label: 'Moving Averages',     icon: '∿' },
  { id: 'fib',       label: 'Fibonacci',           icon: 'φ' },
  { id: 'patterns',  label: 'Chart Patterns',      icon: '△' },
  { id: 'volume',    label: 'Volume & VWAP',       icon: '▥' },
  { id: 'risk',      label: 'Risk & Execution',    icon: '⛨' },
]

// Each lesson:
//   what   — the idea in plain words
//   read   — how to spot it / read it on a chart
//   system — how it plugs into THIS app's rules
//   avoid  — common mistakes
//   diagram (optional) — key into EDU_DIAGRAMS
//   table (optional)   — { head: [], rows: [[]] }
export const EDU_LESSONS = [
  // ───────────────────────── MARKET STRUCTURE ─────────────────────────
  {
    id: 'structure-basics', cat: 'structure', level: 'Core',
    title: 'Highs, Lows & Trend Direction',
    summary: 'Every trend is just a staircase of swing highs and swing lows. Read the staircase before anything else.',
    what: [
      'Uptrend = higher highs (HH) and higher lows (HL). Buyers keep paying more on every dip.',
      'Downtrend = lower highs (LH) and lower lows (LL). Sellers keep selling earlier on every bounce.',
      'Sideways = highs and lows roughly equal. Nobody is in control; price is building a range.',
    ],
    read: [
      'Mark the last 3–4 obvious swing points. Ignore tiny wiggles — use the timeframe you are judging.',
      'An uptrend is intact until price closes below the most recent higher low. A downtrend is intact until price closes above the most recent lower high.',
      'Expect every low in a downtrend to break until a strong close above a prior high proves otherwise (and the mirror for uptrends).',
    ],
    system: [
      'This is what Gate 1 (Weekly) and Gate 2 (Daily) are measuring with EMAs, RSI and ADX — structure first, entry second.',
      'If the weekly staircase is pointing down, CALL setups on lower timeframes are counter-trend bounces, not trend trades.',
    ],
    avoid: [
      'Calling a reversal on the first higher low. One higher low is a hint; a higher low followed by a higher high is the change.',
      'Mixing timeframes — a 5M uptrend inside a daily downtrend is still a daily downtrend.',
    ],
    diagram: 'structure',
    tags: ['hh', 'hl', 'lh', 'll', 'trend', 'swing'],
  },
  {
    id: 'bos', cat: 'structure', level: 'Core',
    title: 'Break of Structure (BoS) & Pullbacks',
    summary: 'A break of structure confirms the trend; the pullback after it is where you look to enter.',
    what: [
      'Break of structure = price closes beyond the last swing high (uptrend) or last swing low (downtrend). It says the trend is still pushing.',
      'After a BoS, price usually pulls back toward the area it broke from — old resistance becomes support (or the mirror).',
      'A "perfect pullback" is shallow, slow, on lighter volume, and holds above the prior swing level.',
    ],
    read: [
      'Draw a line at the swing that was broken. Wait for price to come back near it.',
      'Look for rejection wicks and a candle closing back in trend direction near that line.',
      'Keep trading in the trend direction until structure breaks the other way (a close below the last higher low in an uptrend).',
    ],
    system: [
      'The app\'s Move Classifier grades the pullback depth with Fibonacci (see the Fibonacci lessons). Micro (under 23.6%) and tight (23.6–38.2%) pullbacks show the strongest trends; 38.2–50% with the 15 EMA holding is its "prime entry zone".',
      'Your entry sequence uses the same idea at smaller size: 30M ORB break → 15M swing pullback → 5M snipe entry.',
    ],
    avoid: [
      'Buying the breakout candle itself when it is far from the level — that is chasing. Wait for the pullback or a fresh trigger.',
      'Entering a pullback that has already closed below the prior higher low — structure is broken.',
    ],
    tags: ['break of structure', 'pullback', 'retest', 'continuation'],
  },
  {
    id: 'timeframes', cat: 'structure', level: 'Core',
    title: 'Top-Down Timeframes: Context vs Trigger',
    summary: 'Higher timeframes decide the direction. Lower timeframes only decide the exact moment to act.',
    what: [
      'A common rule of thumb: use a higher timeframe for context and one roughly 3–6× smaller for confirmation (for example 4H context → 15M confirmation, 1H → 5M).',
      'The same candles look different on different timeframes: three 5-minute candles that form a morning star can be a single 15-minute hammer. Neither is "wrong" — they are the same move at different zoom levels.',
    ],
    read: [
      'Start at the top and work down. Never start on the 5M and then look for a reason on the weekly.',
      'If two timeframes disagree, the higher one wins for direction; the lower one only tells you to wait.',
    ],
    system: [
      'Your stack: 6M Weekly → 3M Daily → 4H → 1H → 15M → 5M, weighted W8 / D6 / 4H3 / 1H2 / 15M1 / 5M1.',
      'A trade needs at least ±60% confluence with 3 or more directional timeframes agreeing.',
      'The 4H is the trigger timeframe for swings (two closes on the right side of the 8 EMA). The 30M ORB → 15M → 5M sequence is for intraday timing.',
    ],
    avoid: [
      'Letting a strong 5M move override a bearish weekly. The 5M has a weight of 1; the weekly has 8.',
    ],
    tags: ['multi timeframe', 'htf', 'ltf', 'confluence', 'context', 'confirmation'],
  },
  {
    id: 'liquidity', cat: 'structure', level: 'Advanced',
    title: 'Liquidity Sweeps, Order Blocks & Fair Value Gaps',
    summary: '"Smart money" vocabulary for an old idea: price often runs obvious highs/lows to fill large orders, then reverses.',
    what: [
      'Liquidity = clusters of stop orders above obvious highs and below obvious lows (equal highs, double bottoms, range edges).',
      'Liquidity sweep = price pokes just past one of those levels, triggers the stops, then snaps back inside. It can look like a breakout that fails.',
      'Order block = the last opposite-colored candle before a strong move that breaks structure. Price often returns to it later.',
      'Fair value gap (FVG) = a three-candle imbalance where the middle candle moves so fast that candle 1\'s wick and candle 3\'s wick don\'t overlap. Price often comes back to fill part of it.',
      'External range liquidity = the range\'s outer high/low. Internal range liquidity = levels inside the range, like an FVG or order block.',
    ],
    read: [
      'A high-quality setup stacks three things: a sweep of a key high/low, a break of structure back the other way, and an FVG/order block left behind to enter on.',
      'Internal levels tend to give smaller reversals; external sweeps tend to give the violent moves.',
    ],
    system: [
      'On the 4H, 1H, 15M and 5M charts the app marks the latest BoS and CHoCH (change of character) automatically; the "Sweeps" and "Blks" buttons switch liquidity sweeps and order blocks on. Open (never-filled) fair value gaps are drawn on every timeframe as shaded boxes labeled "FVG ↑" / "FVG ↓" — the "FVG" button in ⚙ switches them off.',
      'Treat all of these as extra context on top of the gates, never as a replacement for them.',
      'A sweep below a 4H low that then gets two 4H closes back above the 8 EMA is the app\'s trigger and the smart-money pattern lining up — that is a strong combination.',
    ],
    avoid: [
      'Calling every wick a "sweep". Without the follow-through structure break, it is just a wick.',
      'Treating every down candle before a rally as an order block. The move away from it must break structure.',
    ],
    tags: ['smart money', 'ict', 'order block', 'fvg', 'fair value gap', 'liquidity', 'sweep', 'irl', 'erl', 'manipulation'],
  },
  {
    id: 'wyckoff', cat: 'structure', level: 'Build',
    title: 'Wyckoff Cycle: Accumulation → Markup → Distribution → Markdown',
    summary: 'Markets move in four phases. Knowing which one you are in tells you whether to buy dips, sell rips, or wait.',
    what: [
      'Accumulation: after a selloff, price ranges sideways while large buyers quietly build positions. Often ends with a spring — a quick drop below the range low that fails and reverses.',
      'Markup: price leaves the range and trends higher. Pullbacks are on light volume.',
      'Distribution: at the top, price ranges again while large holders sell into strength. Rallies start failing on low volume.',
      'Markdown: price breaks the range low and trends lower.',
    ],
    read: [
      'Selling climax (big volume flush) → range → spring/test on low volume → breakout with volume = accumulation finished.',
      'Buying climax → range → failed rally on low volume → break of the range low = distribution finished.',
    ],
    system: [
      'The app runs a Wyckoff check (ACCUMULATION / MARKUP / DISTRIBUTION / MARKDOWN / SPRING) and it moves the Trade Score by up to ±10.',
      'A CALL signal during MARKDOWN or DISTRIBUTION triggers a warning banner — that is a counter-trend bounce, size down or skip.',
    ],
    avoid: [
      'Buying inside a range just because it "looks like accumulation". Wait for the spring + breakout, or for Gate 3.',
    ],
    diagram: 'wyckoff',
    tags: ['wyckoff', 'accumulation', 'distribution', 'spring', 'markup', 'markdown', 'cycle'],
  },
  {
    id: 'reversal-structure', cat: 'structure', level: 'Build',
    title: 'How a Reversal Actually Forms (Phases A–E)',
    summary: 'Reversals are a process, not a single candle. Wait for the flip to be proven.',
    what: [
      'A: price rejects and trends down — more sellers than buyers.',
      'B: the downtrend stalls and several bottoms form near the same level. Momentum starts shifting.',
      'C: buyers take control and push price up out of the base.',
      'D: price breaks a prior resistance and retests it as support — the first clean entry.',
      'E: price breaks and retests the next resistance — continued strength, add or hold.',
    ],
    read: [
      'A rounded bottom (trend flattens, then curls up) and a "higher low with a strong candle" are both versions of this process.',
      'Entry is after the first higher low forms — not at the absolute bottom.',
    ],
    system: [
      'On the daily/weekly this maps to the gates flipping one by one. On the 4H it shows up as the 8 EMA flip (two closes above), then a retest that holds.',
    ],
    avoid: [
      'Trying to pick the exact low. Phase B can last a long time and produce several fake bottoms.',
    ],
    tags: ['reversal', 'rounded bottom', 'higher low', 'base'],
  },

  // ───────────────────────── CANDLESTICKS ─────────────────────────
  {
    id: 'candle-anatomy', cat: 'candles', level: 'Core',
    title: 'Candle Anatomy, Wicks & Doji',
    summary: 'The body shows who won; the wicks show who tried and failed.',
    what: [
      'Body = open to close. Long body = one side dominated. Small body = indecision.',
      'Upper wick = price was pushed up and rejected. Lower wick = price was pushed down and bought back.',
      'Doji = open ≈ close. Long-legged doji (wicks both sides) = indecision; dragonfly (long lower wick) = buyers defended the low; gravestone (long upper wick) = sellers rejected the high. A spinning top is a small body with wicks on both sides — also indecision.',
    ],
    read: [
      'A doji on heavy volume after a long trend is meaningful — it says the trend is tiring. A doji on light volume in the middle of a range means almost nothing.',
      'Several doji in a row at the end of a trend often come before the turn.',
    ],
    system: [
      'Important: the chart shows Heikin-Ashi candles by default. Heikin-Ashi is smoothed, so classic candlestick patterns do not apply to it. The app\'s pattern detection runs on the real candles in the background — switch the chart to regular candles when you want to read patterns yourself.',
    ],
    avoid: [
      'Reading doji or hammers on Heikin-Ashi candles — the bodies and wicks are averaged, not real.',
    ],
    diagram: 'anatomy',
    tags: ['doji', 'wick', 'body', 'spinning top', 'dragonfly', 'gravestone', 'long legged', 'heikin ashi'],
  },
  {
    id: 'hammer-family', cat: 'candles', level: 'Core',
    title: 'Hammer, Inverted Hammer, Shooting Star, Hanging Man',
    summary: 'Same shapes, opposite meanings — location decides what they are.',
    what: [
      'Hammer: small body near the top, long lower wick, after a decline. Sellers pushed down hard, buyers took it all back.',
      'Inverted hammer: small body near the bottom, long upper wick, after a decline. Buyers made a first attempt; needs confirmation.',
      'Shooting star: same shape as the inverted hammer but after a rally — sellers rejected the high.',
      'Hanging man: same shape as the hammer but after a rally — a warning that selling is appearing.',
    ],
    read: [
      'Best when it forms AT a level (support, demand zone, VWAP, a key EMA) and on a volume spike. Average-volume hammers are inconsistent.',
      'Enter only after the candle closes (or after the next candle breaks its high). Stop goes beyond the wick.',
      'Measure risk as entry-to-wick; targets of 1:1, 1:2, 1:3 of that distance are a simple way to plan exits.',
    ],
    system: [
      'The chart marks Hammer, Inverted Hammer, Shooting Star and Hanging Man on real OHLC. Use the ★ filter to show only the higher-confidence ones.',
      'A hammer that also forms on the 4H 8 EMA retest, inside a bullish weekly, is a high-quality confluence. A hammer against the weekly is just a bounce.',
    ],
    avoid: [
      'Buying a hammer in the middle of nowhere — no level, no volume.',
      'Placing the stop inside the wick. The whole point of the wick is that price already went there.',
    ],
    diagram: 'hammer',
    tags: ['hammer', 'inverted hammer', 'shooting star', 'hanging man', 'pin bar', 'rejection'],
  },
  {
    id: 'engulfing', cat: 'candles', level: 'Core',
    title: 'Engulfing Candles',
    summary: 'One candle swallows the previous body — a fast shift in control.',
    what: [
      'Bullish engulfing: after a decline, a green body opens at/below the prior red close and closes above the prior red open.',
      'Bearish engulfing: after a rally, a red body fully covers the prior green body.',
    ],
    read: [
      'Entry is after the engulfing candle closes — never while it is still forming.',
      'Stop goes just beyond the low (bullish) or high (bearish) of the two-candle pattern.',
      'A higher low that forms with a bullish engulfing is stronger than either signal alone.',
    ],
    system: [
      'The chart detects Bullish/Bearish Engulfing. The app\'s alert engine also only uses closed bars — same principle: the bar must finish before it counts.',
    ],
    avoid: [
      'Calling an engulfing pattern on a bar that has 20 minutes left. Bars change; closes don\'t.',
    ],
    diagram: 'engulfing',
    tags: ['engulfing', 'bullish engulfing', 'bearish engulfing', 'reversal candle'],
  },
  {
    id: 'two-candle', cat: 'candles', level: 'Build',
    title: 'Two-Candle Signals: Harami, Tweezers, Piercing, Dark Cloud, Kicker',
    summary: 'Two-bar patterns that hint the move is losing steam or flipping.',
    what: [
      'Harami: a small body sitting inside the prior large body. Momentum paused. Bullish after a decline, bearish after a rally.',
      'Tweezer top/bottom: two candles with matching highs (top) or lows (bottom) — the same price rejected twice.',
      'Piercing line: after a decline, a green candle opens lower and closes above the middle of the prior red body.',
      'Dark cloud cover: the bearish mirror — a red candle opens higher and closes below the middle of the prior green body.',
      'Kicker: a gap in the opposite direction with a strong body — one of the sharpest sentiment flips.',
    ],
    read: [
      'Harami and tweezers are "pause" signals; they need a follow-through candle. Piercing, dark cloud and kickers are stronger on their own but still want a level behind them.',
    ],
    system: [
      'The chart detects Bullish/Bearish Harami, Piercing Line and Dark Cloud Cover. Treat them as timing help inside an already-open Gate 1 and Gate 2.',
    ],
    avoid: [
      'Trading a harami as if it were an engulfing. It is weaker — wait for confirmation.',
    ],
    tags: ['harami', 'tweezer', 'piercing line', 'dark cloud cover', 'kicker'],
  },
  {
    id: 'three-candle', cat: 'candles', level: 'Build',
    title: 'Three-Candle Signals: Stars, Soldiers, Crows & Friends',
    summary: 'Three-bar patterns show a complete turn: push, pause, reversal.',
    what: [
      'Morning star: big red → small-bodied candle (indecision) → big green closing well into the first candle. Evening star is the bearish mirror at a top.',
      'Abandoned baby: like a star, but the middle candle (a doji) is gapped away from both neighbors — rare and strong.',
      'Three white soldiers: three strong green candles closing near their highs. Three black crows: three strong red candles closing near their lows.',
      'Three inside up/down: a harami followed by a confirming candle. Three outside up/down: an engulfing followed by a confirming candle.',
      'Breakaway: a five-candle pattern where a trend accelerates with a gap, stalls, then reverses back into the gap.',
    ],
    read: [
      'These are already "confirmed" by the third candle, so the entry is the close of candle three; the stop is beyond the pattern\'s extreme.',
      'Soldiers/crows that appear far from the 8 EMA are often exhausted — the move may already be done.',
    ],
    system: [
      'The chart detects Morning Star, Evening Star, Three White Soldiers and Three Black Crows.',
      'The alert engine refuses ENTRY alerts when price is more than 1.5% stretched from the 4H 8 EMA — a built-in guard against buying the third soldier at the top.',
    ],
    avoid: [
      'Trusting reliability statistics you see on social media at face value. Candle patterns work best at levels, with volume, and in trend direction — context matters more than the pattern\'s name.',
    ],
    tags: ['morning star', 'evening star', 'abandoned baby', 'three white soldiers', 'three black crows', 'three inside', 'three outside', 'breakaway', 'three line strike'],
  },
  {
    id: 'continuation-candles', cat: 'candles', level: 'Advanced',
    title: 'Continuation Candles: Rising/Falling Three, Mat Hold, Tasuki Gap',
    summary: 'Patterns that say "the trend is just resting".',
    what: [
      'Rising three methods: a strong green candle, then several small candles drifting down but staying inside its range, then another strong green candle breaking out. Falling three methods is the mirror.',
      'Mat hold: similar, but the small candles gap up first — an even stronger pause.',
      'Upside tasuki gap / rising window: a gap up that a later pullback does not fully close — the gap acts as support.',
      'Bullish three line strike (continuation version): three green candles, one red candle that wipes them out, then the trend resumes. Treat it as a shakeout only if price reclaims the red candle quickly.',
    ],
    read: [
      'The key is that the pullback stays inside the first big candle and on lighter volume. If it closes below that candle\'s low, the pattern failed.',
    ],
    system: [
      'On the 4H these resting phases usually hold above the 8 or 15 EMA. If the pause closes two 4H bars below the 8 EMA, your exit rule fires regardless of the candle pattern.',
    ],
    avoid: [
      'Holding through a "continuation" that has already broken the first candle\'s low.',
    ],
    tags: ['rising three', 'falling three', 'mat hold', 'tasuki', 'rising window', 'continuation', 'on neck'],
  },

  // ───────────────────────── LEVELS & ZONES ─────────────────────────
  {
    id: 'sr-basics', cat: 'levels', level: 'Core',
    title: 'Support, Resistance & the Flip',
    summary: 'Levels are where decisions were made before. Trade the bounce or the break — never the middle.',
    what: [
      'Support = a price where buyers stepped in before. Resistance = a price where sellers stepped in before.',
      'Two ways to trade a level: bounce/rejection (it holds) or breakout/breakdown (it fails).',
      'Role reversal: once resistance breaks, it often becomes support on the retest (and vice versa). The retest is the confirmation.',
    ],
    read: [
      'The best breaks come with high volume. A break on weak volume is suspect.',
      'Enter on the retest of the broken level, not on the breakout candle.',
      'Use zones, not razor-thin lines — price respects areas.',
    ],
    system: [
      'The Exit Plan takes its targets from the nearest Fibonacci levels in your direction (falling back to volume-profile VAH/VAL), and the Stock Trade Plan anchors its stop and targets to the opening range.',
      'A clean 4H level flip lining up with two closes above the 8 EMA is Gate 3 with a level behind it — that is what you want.',
    ],
    avoid: [
      'Buying right under resistance or shorting right above support. You are entering where the other side is strongest.',
      'Trading inside a tight, choppy range (overlapping candles, doji everywhere). Wait for one side to win.',
    ],
    diagram: 'flip',
    tags: ['support', 'resistance', 'flip', 'role reversal', 'breakout', 'retest', 'key level'],
  },
  {
    id: 'level-strength', cat: 'levels', level: 'Build',
    title: 'Is This Level Strong or Weak?',
    summary: 'How price reacts at a level tells you how many orders are left there.',
    what: [
      'Strong reaction: price touches the edge of the zone, bounces fast, closes the candle in the bounce direction, and follows through.',
      'Weak reaction: price spends many candles inside the zone and tests all of it. Each test uses up the orders sitting there.',
      'Time at the zone: the less time price spends at a supply/demand zone before leaving it, the stronger that zone is.',
      'Shrinking time between touches of a resistance (e.g. 13 days, then 8, then 4) often comes before a breakout — buyers are getting more aggressive.',
    ],
    read: [
      'Rejection quality, from best to worst: an immediate strong close away from the level → a close away after one small candle → a slow drift away → many small candles sitting on the level (no trade).',
      'Every re-test of the same level makes it weaker, not stronger.',
    ],
    system: [
      'Use this when the app shows a valid setup but price is sitting at a level: a fast rejection supports the trade, a slow grind on the level is a reason to wait.',
    ],
    avoid: [
      'Thinking "it held 4 times so it must hold again". Often the 5th test breaks it.',
    ],
    tags: ['zone strength', 'rejection', 'time at zone', 'touches', 'breakout sign'],
  },
  {
    id: 'supply-demand', cat: 'levels', level: 'Build',
    title: 'Supply & Demand Zones (RBR, DBD, RBD, DBR)',
    summary: 'A zone is the base a strong move launched from. Price often returns there before continuing.',
    what: [
      'Rally-Base-Rally (RBR): up move → short pause → up move. The base becomes a demand zone (continuation).',
      'Drop-Base-Drop (DBD): the mirror — a supply zone (continuation).',
      'Drop-Base-Rally (DBR): demand at a bottom (reversal). Rally-Base-Drop (RBD): supply at a top (reversal).',
      'The base usually forms on low volume; the move away from it comes with a volume breakout.',
    ],
    read: [
      'Draw the zone from the base candles\' bodies to their wicks. Fresh (untested) zones are best.',
      'Trust demand zones in uptrends and supply zones in downtrends — fighting the trend at a zone is lower odds.',
      'A higher timeframe can hide a zone: two red 2H candles with a small green between them might be one big red 4H candle — the supply is still there.',
      'Compression: in a rally, price can clear many small demand zones on the way up; when it finally reaches a big supply zone, nothing is left underneath and the drop can be fast (and the mirror for supply).',
    ],
    system: [
      'Use zones to place entries during the 15M swing / 5M snipe steps and to sanity-check the Exit Plan stop (a stop just beyond a fresh zone is better than one in the middle of nowhere).',
    ],
    avoid: [
      'Drawing zones on every pause. The move AWAY from the base must be strong, or it is not a zone.',
    ],
    diagram: 'demand',
    tags: ['supply', 'demand', 'rbr', 'dbd', 'rbd', 'dbr', 'base', 'compression', 'hidden supply', 'zone'],
  },
  {
    id: 'opening-range', cat: 'levels', level: 'Core',
    title: 'Opening Range & Market Open Levels',
    summary: 'The first 30 minutes set levels that matter for the rest of the day.',
    what: [
      'The open is the highest-volume part of the day, so the high and low it sets are significant all day.',
      'Opening Range High (ORH) and Low (ORL) act like support/resistance until one of them breaks.',
      'Once a side breaks with conviction, the retest of that line is a common entry; the opposite line becomes the stop area.',
    ],
    read: [
      'Inside the range: treat ORH as resistance and ORL as support.',
      'After a break: close beyond the line → retest → hold = entry. A break that falls back inside is a fakeout.',
    ],
    system: [
      'Your ORB uses the first 30 minutes (the first two 15-minute bars). The Stock Trade Plan places the stop at the opposite side of that range and anchors 15M swing targets to it.',
      'ORB break + retest is one of the Gate 3 triggers. The app sends info alerts for ORB breaks and VWAP crosses during market hours.',
      'RiskGuard warns against entering in the first 30 minutes — that is the range being built, not the trade.',
    ],
    avoid: [
      'Entering during the first 30 minutes before the range exists.',
      'Chasing the break candle instead of waiting for the retest.',
    ],
    diagram: 'orb',
    tags: ['orb', 'opening range', 'orh', 'orl', 'market open', 'intraday', 'first 30 minutes'],
  },
  {
    id: 'gaps', cat: 'levels', level: 'Build',
    title: 'Gaps: Types and How to Trade Them',
    summary: 'Not all gaps fill. The type of gap tells you what to expect.',
    what: [
      'Common gap: inside a range, small, usually fills soon.',
      'Breakaway gap: price gaps out of a range or base, often on news and volume. Starts a new trend; may not fill for a long time.',
      'Runaway (continuation) gap: in the middle of a strong trend — the trend is accelerating.',
      'Exhaustion gap: late in a long move, followed quickly by a reversal. Often fills fast.',
    ],
    read: [
      'Gap up into an old supply zone and fails = a "gap retest" short setup. Gap down into old demand and holds = the mirror long.',
      'Simple intraday framework: after a gap down, a break above the first candle\'s high is a long trigger with the stop under that candle\'s low, targeting the prior day\'s low (gap fill zone). Mirror it after a gap up.',
    ],
    system: [
      'The Scanner has a Gap Scanner. For earnings gaps, wait for the 30-min opening range to fully form, then trade the ORB direction.',
      'Remember the earnings rule: 14 days or fewer to earnings = NO new trade; 30 days or fewer = CAUTION.',
    ],
    avoid: [
      'Assuming every gap fills. Breakaway gaps on big volume often run.',
    ],
    tags: ['gap', 'breakaway', 'runaway', 'exhaustion', 'gap fill', 'common gap'],
  },

  // ───────────────────────── MOVING AVERAGES ─────────────────────────
  {
    id: 'ema-stack', cat: 'ema', level: 'Core',
    title: 'Your EMA Stack: 8 · 15 · 30 · 65 · 200',
    summary: 'Five EMAs, five jobs. Every moving-average idea in your study images maps onto one of them.',
    what: [
      'EMA 8 — the momentum line. Trigger and trailing stop. (Wherever a lesson says "9 EMA", use your 8.)',
      'EMA 15 — the trend line. The app\'s trend reads use the 15. (Use it where lessons say 13 or 20.)',
      'EMA 30 — the midfield. Above it, bulls control the swing; below it, bears do.',
      'EMA 65 — the major pullback line. Deep pullbacks often stop here. (Use it where lessons say 50.)',
      'EMA 200 — the long-term regime line.',
    ],
    read: [
      'Bullish stack: price > 8 > 15 > 30 > 65 > 200, all rising. Each EMA out of order is overhead traffic.',
      'Fanned-out, rising EMAs = strong trend. Flat, tangled EMAs = chop; stand aside.',
    ],
    system: [
      'Gate 1 checks price vs the weekly 15 EMA and the 8-over-15 order. Gate 2 scores the daily stack (MA Stack = 10 Trade Score points).',
      'You can hide/show any EMA on the Charts tab by clicking it in the legend.',
    ],
    avoid: [
      'Adding more moving averages "for confirmation". More lines means more conflicting signals — your five already cover every job.',
    ],
    tags: ['ema', 'moving average', 'stack', '8', '15', '30', '65', '200', '9 ema', '50 ema', '20 ema'],
  },
  {
    id: 'ema8-flip', cat: 'ema', level: 'Core',
    title: 'The EMA 8 Flip & Rally (Your 4H Trigger)',
    summary: 'Break the 8, hold the 8, ride the 8. This is the 4H two-close rule in picture form.',
    what: [
      'Flip = price was below the 8 EMA, closes above it, then retests it from above and holds. The 8 has flipped from resistance into support.',
      'Once flipped, strong trends ride the 8 — pullbacks touch it and bounce.',
      'Bearish mirror: break below, retest from below, rejection, then the selloff.',
    ],
    read: [
      'The first close above is a warning. The second close above is the trigger. A retest that holds is the confirmation.',
    ],
    system: [
      'Your rule: two 4H closes above the 8 EMA = LONG; two 4H closes below = EXIT (and the mirror for PUTs).',
      'One close = "1 BAR" (watch). Two closes = Gate 3 open. The alert engine also waits for two refreshes and skips entries stretched more than 1.5% from the 4H 8 EMA.',
    ],
    avoid: [
      'Entering on the first close — that is exactly the noise the two-close rule filters out.',
      'Entering when price is already far above the 8. Wait for the next retest.',
    ],
    diagram: 'ema8',
    tags: ['ema 8', '9 ema', 'flip', 'two close', '4h', 'trigger', 'rally'],
  },
  {
    id: 'ema8-stop', cat: 'ema', level: 'Build',
    title: 'Trailing Stops with the EMA 8',
    summary: 'Let the 8 EMA carry your stop so you stay in the trend but get out when it ends.',
    what: [
      'Keep the 8 EMA between price and your stop. As the 8 moves, move the stop with it.',
      'This avoids getting stopped on normal wicks — the 8 acts as a buffer the market has to break first.',
    ],
    read: [
      'Pullbacks that touch the 8 and bounce = hold. Closes through the 8 = get ready.',
    ],
    system: [
      'Your exit: two 4H closes below the 8 EMA ends a CALL (two closes above ends a PUT).',
      'Before that, the Exit Plan\'s 1.5×ATR stop is your hard stop, and Target 1 is where you sell half and move the stop to breakeven.',
    ],
    avoid: [
      'Moving the stop further away when price comes near it. Stops only move in the direction of the trade.',
    ],
    tags: ['trailing stop', 'ema 8', 'exit', 'stop loss'],
  },
  {
    id: 'ema-cross', cat: 'ema', level: 'Build',
    title: 'Crossovers: 8/15, 15/30, 65/200',
    summary: 'Crosses tell you the trend changed — they confirm, they do not predict.',
    what: [
      'Short-term shift: 8 crossing 15, with the 30 sloping the same way, near a support/resistance area. (This replaces 5-8-13 style crosses.)',
      'Mid-term: price reclaiming the 30, or the 15 crossing the 30.',
      'Long-term "golden cross": 65 crossing above 200 on the daily. "Death cross": 65 crossing below 200. (Replaces the classic 50/200.)',
      'Crossovers make great exit signals too: a fast EMA crossing back through a slower one says the move is over.',
    ],
    read: [
      'The faster the EMAs, the earlier and the noisier the signal. The 65/200 cross is slow and late but sets the big regime.',
      'Best use: the cross sets the bias, then you enter on the first pullback after it (for example, to the 65), not on the cross itself.',
    ],
    system: [
      'Crosses are lagging. Your actual entries still need the gates and a trigger; crosses help you decide which side to look for.',
    ],
    avoid: [
      'Buying every golden cross. By the time 65 crosses 200, a big part of the move can be done.',
    ],
    tags: ['crossover', 'golden cross', 'death cross', '50 200', '65 200', '8 15', 'triple ma', 'scalping'],
  },
  {
    id: 'indicators-less', cat: 'ema', level: 'Core',
    title: 'Less Is More: Lagging Indicators',
    summary: 'A clean chart with structure, levels and your EMAs beats a chart full of indicators.',
    what: [
      'Moving averages, MACD, Bollinger Bands, Keltner Channels and Parabolic SAR are all lagging — built from past prices.',
      'They help confirm trend and volatility, but stacking many of them gives conflicting signals and late entries.',
      'Keltner/Bollinger idea: a strong close outside the band in trend direction = momentum; a close back through the middle line = momentum is fading. Your 15/30 EMA does the same job as a middle line.',
      'Money Flow Index (MFI) = RSI with volume. Divergence between price and RSI/MFI is an early warning, not a trigger.',
    ],
    read: [
      'If you can\'t explain in one sentence why an indicator is on your chart, take it off.',
    ],
    system: [
      'The app keeps it to: EMAs (8/15/30/65/200), RSI(14) with an EMA(20) signal line, ADX/DI, volume, volume profile and VWAP.',
    ],
    avoid: [
      'Adding a new indicator after every losing trade.',
    ],
    tags: ['indicators', 'macd', 'bollinger', 'keltner', 'parabolic sar', 'mfi', 'lagging', 'new trader', 'pro trader'],
  },

  // ───────────────────────── FIBONACCI ─────────────────────────
  {
    id: 'fib-retracement', cat: 'fib', level: 'Core',
    title: 'Fibonacci Retracements: Where Pullbacks Stop',
    summary: 'Draw from the swing low to the swing high (uptrend). The levels show where a pullback may end.',
    what: [
      'Key levels: 23.6%, 38.2%, 50%, 61.8%, 78.6% (some traders add 88.6%).',
      'The 50–61.8% area is often called the "golden zone".',
      'In an uptrend: start the tool at the most recent swing low, finish it at the most recent swing high. Downtrend: high to low.',
    ],
    read: [
      'Shallow pullbacks (under 38.2%) = strong trend. 38.2–50% = normal, healthy. 50–61.8% = deep. Past 61.8% = the trend is in question.',
      'A Fibonacci level alone is not a reason to buy. Wait for a reaction: a rejection candle, a level flip, or your 4H trigger.',
      'Some sources call 78.6–88.6% "the best entry" for counter-moves. That conflicts with how this app treats deep pullbacks — see the System note.',
    ],
    system: [
      'The Move Classifier measures how far price has pulled back from the swing high (uptrend) and grades it:',
      'Under 23.6% = micro pullback (highest conviction). 23.6–38.2% = tight. 38.2–50% = normal — the "prime entry zone" when the 15 EMA holds.',
      '50–61.8% = deep: caution — the 65 EMA is the last major support; enter only on a strong 2-bar close back above the 15 EMA.',
      '61.8–78.6% = full retracement: avoid, wait for new structure. 78.6% or more = potential reversal: do not enter in the old direction.',
      'So the popular "golden zone" (50–61.8%) is a caution zone in this system, not an automatic buy.',
      'On the Charts tab, the PULLBACK strip above each chart grades how much of the last swing has been retraced on THAT timeframe, using these same bands. On 4H, 1H, 15M and 5M it also shades the 38.2–50% zone ("CALL ZONE" after a swing up, "PUT ZONE" after a swing down) and draws a dashed 61.8% "past here = avoid" line from the swing extreme.',
    ],
    avoid: [
      'Drawing the tool on random points. Use clear swing highs/lows on the timeframe you are trading.',
    ],
    diagram: 'fib',
    tags: ['fibonacci', 'retracement', 'golden zone', '0.618', '0.5', '0.382', '0.786', 'pullback'],
  },
  {
    id: 'fib-extension', cat: 'fib', level: 'Core',
    title: 'Fibonacci Extensions: Where to Take Profit',
    summary: 'Retracements find entries. Extensions find exits.',
    what: [
      'Extensions project beyond the prior swing: 127.2% and 161.8% are the most used.',
      'Put another way: once price clears the old high (0%), the first target is about 27.2% of the swing beyond it, the second about 61.8% beyond it.',
    ],
    read: [
      'Extensions are stronger when they line up with a higher-timeframe level (old resistance, a volume shelf).',
      'Scale out into extensions rather than waiting for the last penny.',
    ],
    system: [
      'The options Trade Plan uses the 127.2% extension as its target when no 15M swing target (from the opening range) is available.',
      'The Exit Plan picks Target 1 and Target 2 from the nearest Fibonacci levels ahead of price — an overhead retracement, the swing extreme, then the 127.2% and 161.8% extensions.',
      'Its rule for any target: at Target 1 sell half and move your stop to breakeven; at Target 2 exit the rest.',
    ],
    avoid: [
      'Holding everything for 161.8% and watching a winner turn into a loser. Take half at Target 1.',
    ],
    tags: ['fibonacci', 'extension', 'target', 'take profit', '127.2', '161.8', '1.272', '1.618'],
  },
  {
    id: 'fib-confluence', cat: 'fib', level: 'Build',
    title: 'Confluence: Fibonacci + Candle + Zone + EMA',
    summary: 'The best setups are several independent reasons pointing at the same price.',
    what: [
      'Example "perfect setup": a pullback reaches 61.8%, the same spot is a prior demand zone, and a bullish engulfing candle forms there.',
      'Fibonacci + EMA pullback: in an uptrend, price pulls back to a Fibonacci level, holds above the 8 EMA, and the 65 and 200 EMAs are rising underneath. Exit when price closes below the 8.',
      'Measured move (AB=CD): leg A→B, pullback B→C (often 38.2–61.8%), then C→D tends to be about the same size as A→B. Entry on the break of the pullback channel, stop at C.',
    ],
    read: [
      'Count reasons: level, Fibonacci, candle, EMA, volume. Two is okay, three is good, four is A+.',
    ],
    system: [
      'This is what the Trade Score does for you in numbers. Your eyes add the levels and candles the score can\'t see.',
      'The chart marks this for you with a gold "★ A+" tag: a reversal candle that tests at least two of — a 38.2/50/61.8% Fibonacci level, the 15/30/65 EMA, or a zone (order block, prior-day high/low, VWAP) — and closes back on the right side, with the trend (above the 65 EMA for longs, below for shorts). Hover it to see which levels lined up. It is a spot to watch, not an entry by itself.',
    ],
    avoid: [
      'Forcing confluence by drawing more Fibonacci tools until one lines up.',
    ],
    tags: ['confluence', 'perfect setup', 'measured move', 'abcd', 'fibonacci ema', 'a+ setup'],
  },
  {
    id: 'harmonics', cat: 'fib', level: 'Advanced',
    title: 'Harmonic Patterns (Gartley, Bat, Butterfly) — Awareness Only',
    summary: 'Fibonacci-ratio patterns that try to predict exact reversal points.',
    what: [
      'Harmonics are five-point patterns (X-A-B-C-D) where each leg must hit specific Fibonacci ratios. Point D is the projected reversal zone.',
      'Gartley, Bat and Butterfly differ mainly in how deep the B and D points go.',
    ],
    read: [
      'They need precise measurement and still require a reaction at D before entry.',
    ],
    system: [
      'The app does not use harmonics. If you spot one, treat D only as a level to watch for your normal triggers — never as an entry by itself.',
    ],
    avoid: [
      'Shorting a strong uptrend because a ratio "completed". Trend and gates come first.',
    ],
    tags: ['harmonic', 'gartley', 'bat', 'butterfly', 'xabcd'],
  },

  // ───────────────────────── CHART PATTERNS ─────────────────────────
  {
    id: 'reversal-patterns', cat: 'patterns', level: 'Core',
    title: 'Reversal Patterns: Double/Triple Tops & Bottoms, Head & Shoulders',
    summary: 'Patterns where a trend fails to make a new extreme, then breaks the neckline.',
    what: [
      'Double bottom (W): two lows near the same level; the high between them is the neckline. Double top (M) is the mirror.',
      'Triple bottom/top: three tests of the same level.',
      'Inverse head & shoulders: a low, a lower low (head), then a higher low (right shoulder) at about the same level as the left. Head & shoulders is the mirror at tops.',
      'Rounding bottom/top and cup & handle: slow, curved versions of the same idea.',
      'Diamond: a widening then narrowing range — rare, at turning points.',
    ],
    read: [
      'Entry is after the neckline breaks (ideally on the retest). Not at the second bottom.',
      'Stop below the retest low (or beyond the right shoulder).',
      'Minimum target = the pattern\'s height (neckline to low) projected from the breakout.',
      'Begin taking profit when price returns to the highs/lows of the previous trend.',
    ],
    system: [
      'On the daily/weekly, a confirmed neckline break often coincides with Gate 1 or Gate 2 flipping. Use the pattern target as a cross-check on the Exit Plan targets.',
    ],
    avoid: [
      'Calling a double bottom before the neckline breaks — until then it may just be a pause in a downtrend.',
    ],
    diagram: 'doublebottom',
    tags: ['double bottom', 'double top', 'triple bottom', 'head and shoulders', 'inverse head and shoulders', 'cup and handle', 'rounding', 'diamond', 'w pattern', 'm pattern'],
  },
  {
    id: 'continuation-patterns', cat: 'patterns', level: 'Core',
    title: 'Continuation Patterns: Flags, Pennants, Rectangles, Triangles',
    summary: 'Pauses inside a trend. They resolve in the trend direction more often than not — but confirm first.',
    what: [
      'Flag: a sharp move (the pole) followed by a small channel drifting against it. Pennant: same, but the pause is a small symmetrical triangle.',
      'Rectangle: price bounces between flat support and resistance (at least 2–3 tests each side).',
      'Ascending triangle: flat top, rising lows — buyers getting more aggressive (bullish). Descending triangle: flat bottom, falling highs (bearish). Symmetrical triangle: both converge — neutral until it breaks.',
      'Wedges: a falling wedge (two descending, converging lines) usually breaks up; a rising wedge usually breaks down.',
    ],
    read: [
      'A pennant or symmetrical triangle is a 50/50 setup until it breaks. Let it choose.',
      'Entry option 1: a candle closes beyond the pattern. Option 2 (safer): wait for the retest of the broken line.',
      'Target = the pole height (flags/pennants) or the widest part of the pattern (triangles, rectangles), measured from the breakout.',
    ],
    system: [
      'The chart auto-detects Ascending/Descending/Symmetrical Triangles, Rising/Falling Wedges and Bull/Bear Pennants (both trendlines must fit cleanly).',
      'A bull flag on the 4H that breaks out with two closes above the 8 EMA is Gate 3 with a pattern behind it.',
    ],
    avoid: [
      'Treating a flag as bullish when the weekly is bearish. The higher timeframe decides which breaks you take.',
    ],
    diagram: 'flag',
    tags: ['flag', 'pennant', 'rectangle', 'triangle', 'ascending triangle', 'descending triangle', 'symmetrical triangle', 'wedge', 'falling wedge', 'rising wedge', 'measured move'],
  },
  {
    id: 'breakouts', cat: 'patterns', level: 'Build',
    title: 'Breakouts, Retests & Fakeouts',
    summary: 'Most breakout losses come from entering too early. Let the break prove itself.',
    what: [
      'Strong breakout: a decisive close through the level, often with a volume spike, and no return.',
      'Break & retest: price breaks, comes back to test the level from the other side, and holds.',
      'Fakeout: price breaks, then closes back inside the range — trapping breakout buyers. Often a sign of the opposite move.',
    ],
    read: [
      'Great breakouts have: higher lows pressing into resistance, a tight build-up just under it, and no nearby resistance above.',
      'Three simple rules: wait for the trend break, wait for the pullback, enter on multiple wick rejections at the level.',
      'Do not enter immediately after a trendline break; wait for the retest and a resumption in the breakout direction.',
    ],
    system: [
      'The alert engine\'s two-refresh confirmation and closed-bar-only rule exist to avoid acting on fakeouts.',
    ],
    avoid: [
      'Buying the first candle through resistance when it is far extended — that is where fakeouts trap people.',
    ],
    tags: ['breakout', 'retest', 'fakeout', 'false breakout', 'trap', 'range trap', 'trendline'],
  },
  {
    id: 'trendlines', cat: 'patterns', level: 'Core',
    title: 'Drawing & Trading Trendlines',
    summary: 'Two points make a trendline; three or more make it meaningful.',
    what: [
      'Uptrend line: connect at least two higher lows. Downtrend line: connect at least two lower highs.',
      'More touches = more traders watching it = stronger reaction.',
    ],
    read: [
      'Draw it through the lows, not through the middle of candles. If you have to cut through many bodies, it is not a real trendline.',
      'Trend trading: buy the bounce off the support trendline, stop just below it.',
      'Exit/flip: a close below the trendline ends the trend trade; the retest from below can become a short.',
      'Trail your stop to each new higher low as the trend continues.',
    ],
    system: [
      'Trendlines are a visual aid on top of the EMAs. In a healthy 4H trend, the trendline and the 15/30 EMAs often sit close together — that cluster is strong support.',
    ],
    avoid: [
      'Redrawing the line every time price breaks it so it "still holds".',
    ],
    tags: ['trendline', 'channel', 'trend trading', 'higher low', 'trail stop'],
  },

  // ───────────────────────── VOLUME & VWAP ─────────────────────────
  {
    id: 'price-volume', cat: 'volume', level: 'Core',
    title: 'Price + Volume: Is the Move Real?',
    summary: 'Volume is the fuel. Price moves without fuel tend to stall.',
    what: [
      'Use a volume moving average: bars above it are significant, bars below it are not.',
      'Volume climax: an extreme volume spike at the end of a long move often marks exhaustion.',
      'High-volume wick: a long lower wick on the day\'s highest volume shows big buying (the mirror for upper wicks). Enter after the candle closes, stop beyond the wick.',
    ],
    read: [
      'Read the table below as a quick health check of any trend.',
    ],
    table: {
      head: ['Price', 'Volume', 'What it means'],
      rows: [
        ['Rising', 'Rising', 'Uptrend is strong — look for long entries on pullbacks'],
        ['Rising', 'Falling', 'Uptrend is weakening — tighten stops, be ready to exit on reversal signs'],
        ['Rising', 'High on pullbacks', 'Sellers are active on dips — uptrend is weakening'],
        ['Falling', 'Rising', 'Downtrend is strong — look for short/PUT entries on bounces'],
        ['Falling', 'Falling', 'Downtrend is weakening — be ready to exit shorts'],
        ['Falling', 'High on bounces', 'Buyers are active on rallies — downtrend is weakening'],
      ],
    },
    system: [
      'Volume is 5 Trade Score points, and the Move Classifier checks whether a pullback is on declining volume (healthy) or a volume surge (possible distribution).',
    ],
    avoid: [
      'Trusting a breakout on below-average volume.',
    ],
    tags: ['volume', 'volume moving average', 'climax', 'high volume wick', 'obv', 'confirmation'],
  },
  {
    id: 'volume-profile', cat: 'volume', level: 'Core',
    title: 'Volume Profile: POC, Shelves, Deserts & Value Area',
    summary: 'Volume by price (not by time) shows where the market actually did business.',
    what: [
      'Point of Control (POC / VPOC): the price with the most volume. Often the strongest level on the chart.',
      'Shelves (high-volume nodes): prices with lots of trading. They act as key levels — price slows down or reverses there.',
      'Deserts (low-volume nodes): prices with little trading. Price tends to move through them quickly.',
      'Value Area: the range around the POC holding 70% of the volume. VAH = its top, VAL = its bottom.',
    ],
    read: [
      'Price above value (premium) that gets rejected often rotates back toward the POC/VAL; price below value (discount) that holds often rotates back up to VAH.',
      'A break of the POC that then retests and holds often leads to new highs (or lows).',
      'Use shelves for targets and deserts to expect speed.',
    ],
    system: [
      'The Charts tab draws a volume profile with POC, built from real OHLC over a lookback matched to each timeframe (W 26 bars, D 63, 4H 60, 1H 120, 15M/5M 150 bars).',
      'In the profile column: the shaded band is the value area (70% of volume), the gold glowing bar is the POC, cyan bars are high-volume shelves, and the dim grey bars are outside the value area. POC, VAH and VAL carry price labels; when the strongest buying or selling row is the POC itself the label reads POC+BUY or POC+SELL. Hover any bar for its volume.',
      'The Exit Plan falls back to VAH/VAL as a target when no Fibonacci level is ahead of price.',
      'The HEAT ribbon right next to the profile uses the same price rows. Hot (red to orange to yellow to white) means buyers won the bars at that price; cold (indigo to blue to cyan to white) means sellers did. White-hot or icy-white only shows where a strong imbalance happened on heavy volume; thin rows stay dim. The white notch marks the live price, with a BUY / SELL / EVEN chip for the row price is in now. BUYERS and SELLERS callouts mark the strongest buying and selling prices when they are on screen. It is an estimate from where each bar closed in its range, not tick-by-tick order flow. Hover the ribbon for a row\'s buy/sell split.',
    ],
    avoid: [
      'Using a profile from a different timeframe than the one you are trading without realizing it.',
    ],
    diagram: 'profile',
    tags: ['volume profile', 'poc', 'vpoc', 'value area', 'vah', 'val', 'shelf', 'desert', 'hvn', 'lvn', 'market profile', 'tpo'],
  },
  {
    id: 'vwap', cat: 'volume', level: 'Core',
    title: 'VWAP & Anchored VWAP',
    summary: 'VWAP is the day\'s average price weighted by volume — the line institutions measure themselves against.',
    what: [
      'Above VWAP = buyers in control today. Below VWAP = sellers in control.',
      'Bounce/rejection: in an uptrend, pullbacks to VWAP that hold are long entries; in a downtrend, rallies into VWAP that fail are short entries.',
      'Breakout/breakdown: a high-volume move through VWAP, then a retest, is the momentum version.',
      'Anchored VWAP: start the VWAP from a meaningful swing high/low that launched a strong move (not from every minor swing). It shows the average cost of everyone who traded since that event.',
    ],
    read: [
      'Repeated failed retests of an anchored VWAP from below show weakness; when price finally breaks and holds above it, the trend has likely turned.',
      'VWAP is less useful in sideways, choppy markets — price crosses it constantly.',
      'The farther price stretches from VWAP, the more likely a snap back toward it.',
    ],
    system: [
      'A VWAP 2-bar cross is one of the Gate 3 triggers, and the app sends an info alert when price crosses VWAP inside the opening range during market hours.',
    ],
    avoid: [
      'Entering long just because price is above VWAP. Wait for a pullback to it or a fresh trigger.',
    ],
    diagram: 'vwap',
    tags: ['vwap', 'anchored vwap', 'avwap', 'intraday', 'institutional'],
  },
  {
    id: 'divergence', cat: 'volume', level: 'Build',
    title: 'RSI Divergence (Regular & Hidden)',
    summary: 'When price and momentum disagree, momentum usually wins eventually.',
    what: [
      'Regular bearish divergence: price makes a higher high, RSI makes a lower high — the rally is losing steam.',
      'Regular bullish divergence: price makes a lower low, RSI makes a higher low — the selling is losing steam.',
      'Hidden bullish divergence: price makes a higher low, RSI makes a lower low — the uptrend is likely to continue (the mirror is hidden bearish).',
    ],
    read: [
      'Divergence is a warning, not an entry. It can last a long time in strong trends.',
      'Act on divergence only when price confirms with a structure break or your trigger.',
    ],
    system: [
      'The app\'s RSI is RSI(14) with an EMA(20) signal line. Bullish momentum: RSI above its signal line and above 44. Bearish: below the line and below 43.',
    ],
    avoid: [
      'Shorting a strong trend on divergence alone.',
    ],
    tags: ['divergence', 'rsi', 'hidden divergence', 'regular divergence', 'momentum', 'mfi'],
  },

  // ───────────────────────── RISK & EXECUTION ─────────────────────────
  {
    id: 'risk-reward', cat: 'risk', level: 'Core',
    title: 'Risk:Reward — Why You Can Be Wrong Often and Still Win',
    summary: 'With 2:1 reward-to-risk, you only need to win about 1 trade in 3 to break even.',
    what: [
      'Risk (R) = distance from entry to stop. Reward = distance from entry to target.',
      'Break-even win rate = 1 ÷ (1 + reward/risk). At 2:1 that is 1 ÷ 3 ≈ 33%. At 3:1 it is 25%.',
    ],
    read: [
      'Every 10 trades risking 1R to make 2R:',
    ],
    table: {
      head: ['Win rate', 'Losses', 'Wins', 'Net result'],
      rows: [
        ['40%', '6 × −1R = −6R', '4 × +2R = +8R', '+2R'],
        ['50%', '5 × −1R = −5R', '5 × +2R = +10R', '+5R'],
        ['60%', '4 × −1R = −4R', '6 × +2R = +12R', '+8R'],
      ],
    },
    system: [
      'The Exit Plan starts with a stop (1.5×ATR) and two targets, and shows the risk:reward of each. If Target 1 is not at least ~2× the stop distance, the trade is rarely worth taking.',
    ],
    avoid: [
      'Moving a stop to avoid a loss — that quietly turns a 1R loss into a 3R loss and breaks the math.',
    ],
    tags: ['risk reward', 'r multiple', 'win rate', 'expectancy', '2:1', 'position sizing'],
  },
  {
    id: 'entry-checklist', cat: 'risk', level: 'Core',
    title: 'Reasons to Enter: Your Confirmation Checklist',
    summary: 'A trade needs a reason at every level — direction, location and timing.',
    what: [
      'Direction: the trend on the higher timeframes (Gates 1 & 2).',
      'Location: a level — support/demand, a trendline, a Fibonacci zone, VWAP, a key EMA, a volume shelf.',
      'Timing: a confirmation — a pullback/retest holding, a volume spike, a candle pattern, an EMA flip.',
      'Entry styles: enter at the open of the next candle after confirmation, or enter when price breaks the confirmation candle\'s high/low.',
    ],
    read: [
      'Ask: Why here? Why now? Where am I wrong? If you can\'t answer all three, skip it.',
    ],
    system: [
      'All three gates green = TRADE UNLOCKED. Then check the Trade Score (78+ strong, 60–77 confirmed, 42–59 developing, below 42 wait) and Historical Probability.',
      'Block CALLs when VIX is above 28 and the weekly is bearish. No new trades with earnings 14 days or fewer away.',
    ],
    avoid: [
      'Entering because you are bored or because you missed the last move.',
    ],
    tags: ['checklist', 'confirmation', 'entry', 'a+ setup', 'gates', 'reasons to enter'],
  },
  {
    id: 'exits', cat: 'risk', level: 'Core',
    title: 'How to Exit: Letting Winners Run',
    summary: 'Pick the exit rule before you enter. Then follow it.',
    what: [
      'Four common exit styles: (1) break of structure — exit when price makes a lower low after your entry; (2) close beyond a trendline; (3) close beyond a moving average; (4) moving-average crossover.',
      'Partial profits: take some off at the first target, trail the rest.',
    ],
    read: [
      'Choose one primary exit and stick to it. Mixing exit rules mid-trade leads to emotional decisions.',
    ],
    system: [
      'Your primary exit is the 4H 8 EMA rule: two 4H closes below = exit CALLs (above = exit PUTs).',
      'Exit Plan: hard stop 1.5×ATR; at Target 1 sell 50% and move the stop to breakeven; Target 2 = full exit.',
      'Options Trade Plan premium rules: exit at −25% of the premium, trail or take profit at +50%, and get out about 7 days before expiry.',
    ],
    avoid: [
      'Taking the whole position off at the first sign of red, then watching the trend continue.',
      'Refusing to exit when the rule fires because "it will come back".',
    ],
    tags: ['exit', 'take profit', 'partial', 'scale out', 'trail', 'stop'],
  },
  {
    id: 'time-of-day', cat: 'risk', level: 'Build',
    title: 'Time of Day & News',
    summary: 'When you trade matters almost as much as what you trade.',
    what: [
      'Open (first ~30 min): fastest moves, widest spreads, most reversals. Watch, mark the opening range.',
      'Morning momentum (roughly the first 1–3 hours): breakouts with follow-through are most common.',
      'Midday: volume drops, ranges form, more chop and fakeouts.',
      'Power hour (last hour): moves can accelerate into the close; the final minutes are noisy.',
      'News: big releases cause violent, two-way moves. Wait for price to calm down and retest a key level before trading.',
    ],
    read: [
      'If a news candle smashes through a level, do not chase it. Let it settle, then trade the retest.',
    ],
    system: [
      'RiskGuard warns against entries in the first and last 30 minutes.',
      'The Macro Calendar shows FOMC, CPI, NFP, GDP and PPI. Extreme-risk events within 5 days = stand aside or cut size by half or more; plan option expiries to clear high-risk events.',
    ],
    avoid: [
      'Buying options right before a Fed decision — implied volatility often collapses right after, even if you are right on direction.',
    ],
    tags: ['time of day', 'power hour', 'open', 'midday', 'news', 'fomc', 'cpi', 'macro'],
  },
  {
    id: 'order-types', cat: 'risk', level: 'Core',
    title: 'Order Types: Market, Limit, Stop',
    summary: 'How you enter affects your price — especially with options.',
    what: [
      'Market order: fills now at whatever price is available.',
      'Limit order: buy at or below your price (sell at or above). You may not get filled.',
      'Stop order: becomes a market order once price reaches your level — used for breakouts and stop-losses.',
    ],
    read: [
      'Buy limit = you expect a dip to your price. Buy stop = you want in only if price breaks higher.',
    ],
    system: [
      'For options, use limit orders around the mid-price. Market orders on wide option spreads give away money instantly.',
    ],
    avoid: [
      'Market orders on illiquid options or in the first minutes after the open.',
    ],
    tags: ['order types', 'limit order', 'market order', 'stop order', 'fills', 'spread'],
  },
  {
    id: 'daily-rules', cat: 'risk', level: 'Core',
    title: 'Daily Trading Rules',
    summary: 'Simple rules that keep a bad day small.',
    what: [
      'Small red days are fine. Big red days are not. Set a max daily loss and stop trading when you hit it.',
      'Always have a stop. Never trade without one, and never widen it.',
      'Only take A+ setups. It is okay to take a day off. Do not force trades.',
      'Do not trade while the signal bar is still forming. Wait for the close.',
      'Aim for 1–3 of the best setups, not 10 average ones.',
      'Do not trade in congestion (overlapping candles, doji, the middle of a range).',
      'Do not take range breaks without waiting for a retest.',
      'After a trade (win or loss), wait for the next full bar before considering another.',
      'Let big winners run with a trailing stop. Once a trade is done, let it go — no "woulda, coulda, shoulda".',
    ],
    read: [
      'Read these before the open.',
    ],
    system: [
      'The app enforces several of these: closed-bar-only alerts, a 30-minute alert cooldown, RiskGuard time-of-day warnings, and the three-gate unlock.',
    ],
    avoid: [
      'Revenge trading after a loss.',
    ],
    tags: ['rules', 'discipline', 'max daily loss', 'psychology', 'do and dont'],
  },
  {
    id: 'swing-strategies', cat: 'risk', level: 'Build',
    title: 'Three Swing Styles: Range, Trend, Fade',
    summary: 'Know which market you are in and use the matching playbook.',
    what: [
      'Range ("stuck in a box"): buy rejections at support, sell at resistance.',
      'Trend ("catch the wave"): buy pullbacks to a rising moving average or the prior swing level, exit near the next swing high.',
      'Fade ("against the momentum"): sell a strong rejection at resistance in an extended move. Lowest odds — needs the strongest confirmation.',
    ],
    read: [
      'Rising, fanned-out EMAs = trend playbook. Flat, tangled EMAs with clear edges = range playbook.',
    ],
    system: [
      'This app is built for the trend playbook: gates for direction, a pullback, then the 4H trigger. Range and fade trades are outside the system — size them small or skip them.',
    ],
    avoid: [
      'Using the range playbook in a trending market — you will keep selling into a rally.',
    ],
    tags: ['swing trading', 'range', 'trend', 'fade', 'strategy', 'positional'],
  },
  {
    id: 'big-picture', cat: 'risk', level: 'Advanced',
    title: 'The Big Picture: Economic Cycles & Pivot Points',
    summary: 'Background context — useful for perspective, not for timing entries.',
    what: [
      'Investment-clock idea: the economy rotates through recovery → boom → slowdown → recession, and different sectors/assets tend to lead in each phase (for example, cyclicals early, defensives late).',
      'Old cycle charts that predict "panic years" decades ahead are historical curiosities, not trading tools.',
      'Pivot points: support/resistance levels (P, R1–R3, S1–S3) calculated from the prior day\'s high, low and close. Many intraday traders watch them, which can make them self-fulfilling.',
    ],
    read: [
      'Use cycles to understand why some sectors are strong; use the charts and gates to actually trade them.',
    ],
    system: [
      'The Scanner\'s regime playbook and sector flow are the app\'s version of "where are we in the cycle". The app does not use pivot points.',
    ],
    avoid: [
      'Making a trade because a cycle chart says this year should be up or down.',
    ],
    tags: ['economic cycle', 'investment clock', 'sector rotation', 'pivot points', 'benner'],
  },
]
