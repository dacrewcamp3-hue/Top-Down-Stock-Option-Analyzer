// Simple View — turns the full analysis into one plain-English decision for newer traders.
// No new signals: every input is something the app already computes. The status order is
// "safety first": a reason to stand aside always beats a reason to trade.
//
//   STOP     — don't trade at all right now (stale data, VIX crisis, loss cool-down)
//   NO TRADE — no edge on this ticker (no direction, signal blocked, earnings within 14 days)
//   WAIT     — direction is set but the entry isn't confirmed yet (lists what it's waiting on)
//   GO       — every entry check passed (the same checks as the BUY CALLS / BUY PUTS alert)

import { STOP_ATR_MULT } from './signalTracker'

// Plain-language "waiting on" for each alert-engine check id
const WAIT_TEXT = {
  master:   'the overall signal to confirm this direction',
  gate1:    'the weekly trend to line up',
  gate2:    'the daily trend to gain strength (ADX 21+)',
  gate3:    'two closed 4-hour candles on the right side of the 8 EMA',
  extended: "price to pull back toward the 4H 8 EMA — it's stretched, don't chase",
  earnings: 'earnings to pass',
  options:  'the options chain to load',
  fresh:    'fresh price data',
  session:  'the market to open (9:30 ET)',
}

export const EARNINGS_NO_DAYS = 14
export const EARNINGS_CAUTION_DAYS = 30

/** Entry / stop / targets: 1.5× 4H ATR stop (same as the Signal Scoreboard). Chart targets are
 *  used only when they are at least 1× the risk away — intraday levels a few cents off don't
 *  fit a 4-hour stop — else 2R / 3R. Each target carries its reward-to-risk multiple. */
export function buildPlan({ direction, price, atr, targets = [] }) {
  if ((direction !== 'CALL' && direction !== 'PUT') || !(price > 0) || !(atr > 0)) return null
  const isCall = direction === 'CALL'
  const risk = STOP_ATR_MULT * atr
  const stop = isCall ? price - risk : price + risk
  const beyond = (targets ?? [])
    .filter(t => t != null && isFinite(t) && (isCall ? t - price : price - t) >= risk)
    .sort((a, b) => (isCall ? a - b : b - a))
  const at = k => (isCall ? price + k * risk : price - k * risk)
  const t1 = beyond[0] ?? at(2)
  const further = t => (isCall ? t > t1 : t < t1)
  const t2 = beyond.slice(1).find(further) ?? (further(at(3)) ? at(3) : at(Math.abs(t1 - price) / risk + 1))
  const rOf = t => +(Math.abs(t - price) / risk).toFixed(1)
  return {
    entry: price, stop, risk, t1, t2, r1: rOf(t1), r2: rOf(t2),
    fromChart: beyond.length > 0,
    t1BelowMin: rOf(t1) < 2,
  }
}

/** Shares for a fixed-dollar risk, and the most to put into options for the same risk. */
export function buildSize({ account, riskPct, riskPerShare, price }) {
  if (!(account > 0) || !(riskPct > 0)) return null
  const riskDollars = account * riskPct / 100
  const byRisk = riskPerShare > 0 ? Math.floor(riskDollars / riskPerShare) : 0
  const byCash = price > 0 ? Math.floor(account / price) : byRisk   // can't buy more than the account holds
  const shares = Math.min(byRisk, byCash)
  return {
    riskDollars,
    shares,
    cappedByCash: byCash < byRisk,
    sharesCost: price > 0 ? shares * price : null,
    maxOptionSpend: riskDollars,   // an option can go to zero — the whole premium is the risk
  }
}

/** Risk light items: data, VIX, earnings, market session, loss cool-down. */
export function buildRisk({ healthLevel, vix, earningsDays, sessionOpen, cooldownActive, direction, weeklySignal }) {
  const items = []
  const add = (id, label, level, text) => items.push({ id, label, level, text })
  add('data', 'Data', healthLevel === 'bad' ? 'red' : healthLevel === 'warn' ? 'yellow' : 'green',
    healthLevel === 'bad' ? 'Stale or broken — wait for fresh data' : healthLevel === 'warn' ? 'Something is delayed or missing' : 'Current')
  if (vix == null) add('vix', 'VIX (fear gauge)', 'yellow', 'Not loaded')
  else if (vix > 35) add('vix', 'VIX (fear gauge)', 'red', `${vix.toFixed(1)} — market panic, sit out`)
  else if (vix > 28) add('vix', 'VIX (fear gauge)', 'red', `${vix.toFixed(1)} — very high${direction === 'CALL' && weeklySignal === 'BEARISH' ? ', calls blocked' : ''}`)
  else if (vix > 22) add('vix', 'VIX (fear gauge)', 'yellow', `${vix.toFixed(1)} — above normal, use smaller size`)
  else add('vix', 'VIX (fear gauge)', 'green', `${vix.toFixed(1)} — calm`)
  if (earningsDays == null || earningsDays < 0) add('earnings', 'Earnings', 'gray', 'No upcoming date found — check before holding')
  else if (earningsDays <= EARNINGS_NO_DAYS) add('earnings', 'Earnings', 'red', `in ${earningsDays} days — no new trades`)
  else if (earningsDays <= EARNINGS_CAUTION_DAYS) add('earnings', 'Earnings', 'yellow', `in ${earningsDays} days — exit before the report`)
  else add('earnings', 'Earnings', 'green', `${earningsDays} days away`)
  add('session', 'Market', sessionOpen ? 'green' : 'gray', sessionOpen ? 'Open' : 'Closed — plan now, act at the open')
  if (cooldownActive) add('cooldown', 'Cool-down', 'red', 'You logged a loss — take the break before the next trade')
  const level = items.some(i => i.level === 'red') ? 'red' : items.some(i => i.level === 'yellow') ? 'yellow' : 'green'
  return { level, items }
}

/** The one decision. */
export function buildSimpleView({
  ticker, price, master, alertEval, weeklySignal, earningsDays, vix, healthLevel,
  sessionOpen, cooldownActive, atr, targets, account, riskPct,
}) {
  const dir = master?.direction === 'CALL' || master?.direction === 'PUT' ? master.direction : null
  const risk = buildRisk({ healthLevel, vix, earningsDays, sessionOpen, cooldownActive, direction: dir, weeklySignal })
  const tfScore = master?.tfScore ?? 0
  const conf = master?.confidence ?? null
  const word = dir === 'CALL' ? 'up' : 'down'

  let status, headline, why, waiting = []
  if (healthLevel === 'bad') {
    status = 'STOP'; headline = 'Data is stale'
    why = "The price data isn't current, so every number on screen could be wrong. Reload and wait for the light to turn green."
  } else if (cooldownActive) {
    status = 'STOP'; headline = 'Cool-down after a loss'
    why = 'You logged a loss. Revenge trades are where accounts get hurt — take the break.'
  } else if (vix != null && vix > 35) {
    status = 'STOP'; headline = 'Market panic — sit out'
    why = `VIX is ${vix.toFixed(1)}. In panics prices whip both ways and option prices are inflated. Cash is a position.`
  } else if (!dir || master?.blocked) {
    status = 'NO TRADE'; headline = 'No trade on ' + (ticker || 'this ticker')
    why = master?.blocked && master?.blockReason
      ? `Blocked: ${master.blockReason}.`
      : "The timeframes don't agree on a direction, so there's no edge. Sitting out is a winning move too."
  } else if (earningsDays != null && earningsDays >= 0 && earningsDays <= EARNINGS_NO_DAYS) {
    status = 'NO TRADE'; headline = `Earnings in ${earningsDays} days`
    why = 'Earnings can gap the stock past any stop overnight, and option prices collapse right after the report. Wait until it passes.'
  } else if (alertEval?.level === 'ENTRY' && alertEval.direction === dir) {
    status = 'GO'; headline = dir === 'CALL' ? 'Buy calls — entry confirmed' : 'Buy puts — entry confirmed'
    why = `${tfScore} of 4 big timeframes point ${word}, and every entry check passed${conf != null ? ` · confidence ${conf}/100` : ''}.`
  } else {
    status = 'WAIT'; headline = dir === 'CALL' ? 'Leaning calls — wait for the entry' : 'Leaning puts — wait for the entry'
    why = `${tfScore} of 4 big timeframes point ${word}${conf != null ? ` · confidence ${conf}/100` : ''}, but the entry isn't confirmed yet. Don't buy early.`
    waiting = (alertEval?.failed ?? []).map(c => WAIT_TEXT[c.id] ?? c.label)
  }
  const warning = status === 'GO' || status === 'WAIT' ? (master?.conflicts?.[0] ?? null) : null

  const plan = status === 'GO' || status === 'WAIT' ? buildPlan({ direction: dir, price, atr, targets }) : null
  const size = plan ? buildSize({ account, riskPct, riskPerShare: plan.risk, price }) : null
  return { status, headline, why, waiting, warning, direction: dir, plan, size, risk }
}
