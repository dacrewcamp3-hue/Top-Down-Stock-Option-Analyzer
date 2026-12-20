// The fast entry/exit EMA ("Sister") used across the entire system: chart line and
// 2-bar ENTRY/EXIT markers, 5M SNIPE markers, the 4H 2-bar LONG/EXIT rule, per-timeframe
// confluence signals, opening-range inside-range signal, MA stack, weekly alignment,
// scanner, quick scan and backtest.
//
// Change it here only — every one of those reads this value, so the chart and the
// signals can never disagree about which line they mean.
//
// Note: explanatory copy (Method Guide, tooltips, gate text, swing labels) says "EMA 8" /
// "8 EMA" literally. If this value ever changes, also search the UI text for those strings.
// (EMA 5 → 8 on 2026-12-20, restoring the original 4H 8-EMA rule.)
export const FAST_EMA = 8
