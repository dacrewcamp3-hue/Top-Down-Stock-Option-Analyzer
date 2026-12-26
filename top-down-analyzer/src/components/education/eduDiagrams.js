// Diagram specs for EduDiagram. Coordinates: i = candle/bar index, y = price units.
// candles: [open, high, low, close]. Everything here is drawn from scratch.

const UP = '#10b981', DN = '#ef4444', BLUE = '#60a5fa', AMBER = '#f59e0b', LIME = '#84cc16', TXT = '#8aacc8'

// EMA 8 on the ema8 diagram's closes, seeded at 59 — real EMA math so the picture is honest.
const ema8Closes = [57, 55, 56, 55, 60, 61, 59.5, 63, 66, 69]
const ema8Line = (() => {
  const k = 2 / 9; let e = 59
  return ema8Closes.map((c, i) => { e = e + k * (c - e); return [i, +e.toFixed(2)] })
})()

export const EDU_DIAGRAMS = {
  structure: {
    label: 'Uptrend of higher highs and higher lows, a sideways range, then a downtrend of lower highs and lower lows',
    n: 14, yMin: 0, yMax: 85,
    lines: [{ pts: [[0, 10], [1.5, 40], [2.5, 28], [4, 55], [5, 43], [6.5, 70], [7.3, 60], [8, 70], [8.7, 60], [9.4, 70], [10.4, 55], [11.2, 63], [12.2, 40], [12.9, 50], [13.8, 22]] }],
    notes: [
      { i: 1.5, y: 44, text: 'H', color: TXT },
      { i: 2.5, y: 21, text: 'HL', color: UP, bold: true },
      { i: 4, y: 59, text: 'HH', color: UP, bold: true },
      { i: 5, y: 36, text: 'HL', color: UP, bold: true },
      { i: 6.5, y: 74, text: 'HH', color: UP, bold: true },
      { i: 8.35, y: 51, text: 'Sideways', color: TXT },
      { i: 11.2, y: 67, text: 'LH', color: DN, bold: true },
      { i: 12.2, y: 33, text: 'LL', color: DN, bold: true },
      { i: 12.9, y: 54, text: 'LH', color: DN, bold: true },
      { i: 13.6, y: 15, text: 'LL', color: DN, bold: true },
      { i: 3, y: 3, text: 'UPTREND', color: UP, size: 8 },
      { i: 11.6, y: 3, text: 'DOWNTREND', color: DN, size: 8 },
    ],
  },

  anatomy: {
    label: 'Bullish candle, bearish candle, hammer, shooting star and doji',
    n: 5, yMin: 5, yMax: 95,
    candles: [[40, 80, 20, 70], [70, 85, 25, 40], [60, 63, 22, 62], [42, 86, 40, 41], [50, 76, 24, 50.6]],
    notes: [
      { i: 0.18, y: 54, text: '← body', anchor: 'start', size: 8 },
      { i: 0.08, y: 76, text: '← wick', anchor: 'start', size: 8 },
      { i: 0, y: 9, text: 'Bullish', color: UP },
      { i: 1, y: 9, text: 'Bearish', color: DN },
      { i: 2, y: 9, text: 'Hammer' },
      { i: 3, y: 9, text: 'Shooting star' },
      { i: 4, y: 9, text: 'Doji' },
    ],
  },

  hammer: {
    label: 'Downtrend into a support zone, a hammer with a long lower wick, then a rally; stop below the wick',
    yMin: 40, yMax: 84,
    candles: [[80, 81, 72, 73], [73, 74, 64, 66], [66, 67, 58, 59], [58, 60, 46, 59.5], [59.5, 66, 59, 65], [65, 71, 64, 70], [70, 74, 68, 73]],
    zones: [{ y1: 47, y2: 51, color: UP, label: 'Support', opacity: 0.2 }],
    levels: [
      { y: 59.5, color: UP, label: 'Entry (close)' },
      { y: 44, color: DN, label: 'Stop' },
    ],
    notes: [{ i: 3, y: 63, text: 'Hammer', color: AMBER, bold: true }],
  },

  engulfing: {
    label: 'Decline, then a green candle whose body covers the prior red body; entry after the close, stop under the low',
    yMin: 44, yMax: 86,
    candles: [[80, 82, 70, 72], [72, 74, 62, 64], [64, 66, 55, 57], [57, 58, 50, 52], [50, 62, 48, 61], [61, 68, 59, 66], [66, 72, 64, 70]],
    levels: [
      { y: 61, color: UP, label: 'Entry (close)' },
      { y: 47, color: DN, label: 'Stop' },
    ],
    notes: [{ i: 4, y: 65, text: 'Engulfing', color: AMBER, bold: true }],
  },

  ema8: {
    label: 'Price below the EMA 8, first close above, second close above triggers LONG, retest holds, rally',
    yMin: 52, yMax: 72,
    candles: [[60, 61, 56, 57], [57, 58, 54, 55], [55, 57, 53, 56], [56, 57, 54, 55], [55, 61, 55, 60], [60, 62, 58, 61], [61, 61.5, 58.5, 59.5], [59.5, 64, 59, 63], [63, 67, 62, 66], [66, 70, 65, 69]],
    lines: [{ pts: ema8Line, color: LIME, w: 2 }],
    notes: [
      { i: 4, y: 53.6, text: '1st close', color: TXT },
      { i: 5, y: 63.2, text: '2nd close = LONG', color: UP, bold: true },
      { i: 6.3, y: 57, text: 'retest holds', color: TXT },
      { i: 10.1, y: ema8Line[ema8Line.length - 1][1] - 0.2, text: 'EMA 8', color: LIME, anchor: 'start', bold: true },
    ],
  },

  fib: {
    label: 'Fibonacci drawn from swing low to swing high; pullback to the 50–61.8% zone, then a run to the 127.2% extension',
    n: 11, yMin: 12, yMax: 120,
    zones: [{ y1: 42.9, y2: 50, color: AMBER, opacity: 0.14 }],
    levels: [
      { y: 117.1, color: UP, label: '161.8% ext' },
      { y: 96.3, color: UP, label: '127.2% ext' },
      { y: 80, color: TXT, label: '0% high' },
      { y: 65.8, label: '23.6%' },
      { y: 57.1, label: '38.2%' },
      { y: 50, color: AMBER, label: '50%' },
      { y: 42.9, color: AMBER, label: '61.8%' },
      { y: 32.8, label: '78.6%' },
      { y: 20, color: TXT, label: '100% low' },
    ],
    lines: [{ pts: [[0, 20], [4, 80], [6.5, 43], [10, 100]] }],
    notes: [
      { i: 0, y: 14.5, text: 'start', color: TXT },
      { i: 4, y: 84, text: 'finish', color: TXT },
      { i: 6.5, y: 37.5, text: 'golden zone', color: AMBER, bold: true },
    ],
  },

  doublebottom: {
    label: 'Double bottom: two lows at the same level, neckline break, retest, target equals pattern height',
    n: 13, yMin: 22, yMax: 90,
    levels: [
      { y: 80, color: UP, label: 'Target' },
      { y: 55, color: AMBER, label: 'Neckline', dash: '0' },
      { y: 49, color: DN, label: 'Stop' },
    ],
    lines: [
      { pts: [[0, 82], [3, 30], [5, 55], [7, 31], [8.8, 58], [9.6, 52], [12.4, 84]] },
      { pts: [[11.2, 55], [11.2, 80]], color: TXT, w: 1, dash: '2 2' },
    ],
    notes: [
      { i: 3, y: 25, text: 'bottom 1', color: TXT },
      { i: 7, y: 25, text: 'bottom 2', color: TXT },
      { i: 9.7, y: 41.5, text: 'retest = entry', color: UP, bold: true },
      { i: 11.4, y: 67, text: 'height', color: TXT, anchor: 'start', size: 8 },
    ],
  },

  flag: {
    label: 'Bull flag: a sharp pole, a small downward channel, breakout, target equals the pole height',
    n: 13, yMin: 15, yMax: 115,
    levels: [{ y: 111, color: UP, label: 'Target = pole' }],
    lines: [
      { pts: [[0, 20], [1, 26], [3, 70], [4, 62], [5, 67], [6, 59], [7, 64], [8, 56], [9, 66], [12, 108]] },
      { pts: [[3, 70], [9.3, 60.5]], color: AMBER, w: 1.2 },
      { pts: [[4, 62], [9.3, 54]], color: AMBER, w: 1.2 },
    ],
    notes: [
      { i: 1.6, y: 50, text: 'pole', color: TXT, anchor: 'end' },
      { i: 6, y: 75, text: 'flag', color: AMBER, bold: true },
      { i: 10.2, y: 72, text: 'breakout', color: UP, anchor: 'start', bold: true },
    ],
  },

  flip: {
    label: 'Resistance rejects price twice, breaks, then is retested from above as support',
    n: 12, yMin: 22, yMax: 92,
    levels: [{ y: 60, color: AMBER, label: 'Res → Sup', dash: '0', w: 1.5 }],
    lines: [{ pts: [[0, 30], [2, 60], [3, 45], [5, 60], [6, 48], [8, 72], [9.2, 61], [11.6, 88]] }],
    notes: [
      { i: 3.5, y: 66, text: 'rejected twice', color: DN },
      { i: 6.7, y: 66, text: 'break', color: TXT, anchor: 'end' },
      { i: 9.2, y: 54, text: 'retest = entry', color: UP, bold: true },
    ],
  },

  demand: {
    label: 'Rally, base, rally creates a demand zone; price later returns to the zone edge and bounces',
    yMin: 26, yMax: 66,
    candles: [[30, 38, 29, 37], [37, 45, 36, 44], [44, 46, 42, 43], [43, 45, 42, 44.5], [44.5, 46, 42.5, 43.5], [43.5, 56, 43, 55], [55, 63, 54, 62], [62, 63, 55, 56], [56, 57, 48, 49], [49, 50, 45, 47.5], [47.5, 55, 47, 54], [54, 62, 53, 61]],
    zones: [{ y1: 42, y2: 46, i1: 2, i2: 11, color: UP, label: 'Demand', opacity: 0.2 }],
    notes: [
      { i: 0.5, y: 48, text: 'rally', color: TXT },
      { i: 3, y: 48.5, text: 'base', color: AMBER, bold: true },
      { i: 5.5, y: 64.5, text: 'rally', color: TXT },
      { i: 9, y: 39.5, text: 'return = entry', color: UP, bold: true },
    ],
  },

  orb: {
    label: 'Opening range from the first 30 minutes, close above the range high, retest, continuation',
    yMin: 44, yMax: 67,
    candles: [[50, 54, 48, 53], [53, 56, 51, 52], [52, 55, 49, 50], [50, 53, 48.5, 52], [52, 55.5, 51, 54], [54, 55, 50.5, 51], [51, 55, 50.5, 54.5], [54.5, 59, 54, 58.5], [58.5, 59, 55.8, 57], [57, 62, 56.5, 61], [61, 65, 60, 64]],
    zones: [{ y1: 48, y2: 56, i1: 0, i2: 5, color: BLUE, opacity: 0.1 }],
    levels: [
      { y: 56, color: UP, label: 'ORH' },
      { y: 48, color: DN, label: 'ORL' },
    ],
    notes: [
      { i: 2.5, y: 45.6, text: 'first 30 min', color: BLUE },
      { i: 7, y: 60.3, text: 'close above', color: TXT },
      { i: 8.2, y: 54.2, text: 'retest', color: UP, bold: true },
    ],
  },

  vwap: {
    label: 'Price above a rising VWAP pulls back, holds VWAP, and continues higher',
    yMin: 48, yMax: 64,
    candles: [[50, 52, 49, 51.5], [51.5, 54, 51, 53.5], [53.5, 56, 53, 55.5], [55.5, 57, 54.5, 56.5], [56.5, 57, 54, 54.5], [54.5, 55, 52.5, 53], [53, 54, 51.8, 53.6], [53.6, 57, 53.4, 56.6], [56.6, 59, 56, 58.5], [58.5, 61, 58, 60.5], [60.5, 61.5, 59, 59.5], [59.5, 63, 59.3, 62.5]],
    lines: [{ pts: [[0, 50.5], [1, 51.2], [2, 52], [3, 52.6], [4, 52.9], [5, 53], [6, 53], [7, 53.3], [8, 53.8], [9, 54.5], [10, 55], [11, 55.6]], color: BLUE, w: 2 }],
    notes: [
      { i: 6, y: 50.4, text: 'pullback holds VWAP', color: UP, bold: true },
      { i: 12.1, y: 55.4, text: 'VWAP', color: BLUE, anchor: 'start', bold: true },
    ],
  },

  profile: {
    label: 'Volume profile with point of control, value area high and low, a low-volume desert and a high-volume shelf',
    n: 12, yMin: 0, yMax: 100,
    // rows bottom → top, each covers 5 price units
    profile: [1, 2, 3, 6, 10, 16, 22, 30, 26, 18, 10, 5, 2, 1, 2, 4, 6, 4, 2, 1],
    lines: [{ pts: [[0, 20], [1.5, 42], [2.5, 30], [4, 50], [4.8, 45], [5.6, 80], [6.4, 74], [7.2, 84], [8, 76]] }],
    notes: [
      { i: 3.6, y: 68, text: 'desert → fast', color: TXT },
      { i: 6.6, y: 90, text: 'shelf', color: TXT },
    ],
  },

  wyckoff: {
    label: 'Wyckoff cycle: accumulation range with a spring, markup, distribution range, markdown',
    n: 17, yMin: 15, yMax: 100,
    lines: [
      { pts: [[0, 72], [1.2, 30], [2.2, 46], [3.2, 33], [4.2, 45], [5.1, 24], [6, 44], [6.8, 38], [7.6, 50], [9.6, 82], [10.3, 74], [11.1, 88], [11.9, 77], [12.7, 90], [13.5, 76], [14.3, 84], [15, 70], [16.4, 30]] },
      { pts: [[1, 30], [7.4, 30]], color: UP, w: 1, dash: '3 3' },
      { pts: [[1, 46], [7.4, 46]], color: UP, w: 1, dash: '3 3' },
      { pts: [[10.2, 74], [14.6, 74]], color: DN, w: 1, dash: '3 3' },
      { pts: [[10.2, 89], [14.6, 89]], color: DN, w: 1, dash: '3 3' },
    ],
    notes: [
      { i: 4.2, y: 52, text: 'Accumulation', color: UP, bold: true },
      { i: 5.1, y: 18, text: 'spring', color: AMBER },
      { i: 8.4, y: 74, text: 'Markup', color: UP, anchor: 'end' },
      { i: 12.4, y: 96, text: 'Distribution', color: DN, bold: true },
      { i: 16.1, y: 55, text: 'Markdown', color: DN, anchor: 'start' },
    ],
  },
}
