// Yahoo's 1wk feed can append the latest live quote as an extra row inside the current week
// (e.g. a "Dec 24" bar right after the "Dec 21" week bar, same close). That duplicate inflates
// bar counts and nudges weekly EMAs/signals. This folds any bar that falls in the same ET
// calendar week (Mon–Sun) as the bar before it back into that week's bar.
//
// Merge rule: keep the week's open and timestamp, take the wider high/low, the later close,
// and the week bar's volume (the extra row is today's slice, already counted in the week).

const ET_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })

// Monday-based week number for the ET calendar date of a unix-seconds timestamp
export function etWeekIndex(ts) {
  const [y, m, d] = ET_DATE.format(new Date(ts * 1000)).split('-').map(Number)
  const dayNum = Math.floor(Date.UTC(y, m - 1, d) / 86400000)   // days since 1970-01-01 (a Thursday)
  return Math.floor((dayNum + 3) / 7)                           // +3 → weeks start on Monday
}

export function mergeSameWeekBars(bars) {
  const ts = bars?.timestamps
  if (!ts || ts.length < 2) return bars
  const out = { ...bars, timestamps: [], opens: [], highs: [], lows: [], closes: [], volumes: [] }
  let lastWeek = null
  for (let i = 0; i < ts.length; i++) {
    const wk = etWeekIndex(ts[i])
    const n = out.timestamps.length
    if (n && wk === lastWeek) {
      out.highs[n - 1]  = Math.max(out.highs[n - 1], bars.highs[i])
      out.lows[n - 1]   = Math.min(out.lows[n - 1],  bars.lows[i])
      out.closes[n - 1] = bars.closes[i]
      out.volumes[n - 1] = Math.max(out.volumes[n - 1] ?? 0, bars.volumes?.[i] ?? 0)
      continue
    }
    out.timestamps.push(ts[i]); out.opens.push(bars.opens[i]); out.highs.push(bars.highs[i])
    out.lows.push(bars.lows[i]); out.closes.push(bars.closes[i]); out.volumes.push(bars.volumes?.[i] ?? 0)
    lastWeek = wk
  }
  return out
}
