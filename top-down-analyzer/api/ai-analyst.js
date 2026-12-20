import Anthropic from '@anthropic-ai/sdk'

// AI Brief / Devil's Advocate — Insight tab.
// Served by Vercel in production and mounted by vite.config.js in dev (same handler).
//
// Model notes (Claude Haiku 5.5):
//  • Thinking is on by default and counts toward max_tokens, so the cap leaves headroom
//    above the ~150-token answer; effort 'low' keeps thinking short for a 3–4 sentence brief.
//  • Responses can begin with thinking blocks — text is read by block type, never content[0].
//  • Safety classifiers can decline (stop_reason 'refusal'); Haiku has no server-side fallback.
const MODEL      = 'claude-haiku-5-5'
const MAX_TOKENS = 2048
const MAX_BODY   = 20_000   // bytes — the context payload is ~1KB; reject anything absurd

const BRIEF_SYSTEM = `You are a professional market analyst providing a concise pre-decision brief.
Write exactly 4 sentences. No bullet points. No headers. Plain prose only.
Sentence 1: State the current market environment and what it means for directional trades.
Sentence 2: Describe what the specific ticker's technical and options structure is indicating.
Sentence 3: Identify the single most important risk or confirmation signal to watch.
Sentence 4: Give a plain-English weight-of-evidence conclusion.
Be direct, specific, and actionable. Do not hedge every sentence. Do not use jargon without explanation.`

const DEVIL_SYSTEM = `You are a professional devil's advocate — your job is to argue the OPPOSITE of what the data suggests.
If the evidence points bullish, argue the strongest bearish case. If bearish, argue the strongest bullish case.
Write exactly 3 sentences. No bullet points. No headers. Plain prose only.
Sentence 1: State why the dominant thesis could be completely wrong.
Sentence 2: Identify the specific data point or condition that would cause a reversal.
Sentence 3: Describe the scenario the consensus is ignoring.
Be intellectually honest and specific. This is meant to stress-test a thesis, not to be contrarian for its own sake.`

function send(res, status, obj) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(obj))
}

// Vercel pre-parses JSON into req.body; the Vite dev server hands us the raw stream.
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > MAX_BODY) throw new Error('Request body too large')
  }
  return JSON.parse(raw || '{}')
}

function buildContext(ctx) {
  return `
Ticker: ${ctx.ticker ?? 'N/A'}
Market Regime: ${ctx.verdict ?? 'UNKNOWN'}
VIX: ${ctx.vix ?? 'N/A'}
TRIN: ${ctx.trin ?? 'N/A'}
NYSE A/D Trend: ${ctx.nyadTrend ?? 'N/A'}
New Highs vs Lows: ${ctx.highs ?? 0} highs / ${ctx.lows ?? 0} lows (5-day avg)
MTF EMA Alignment: W=${ctx.tfW ?? '?'} D=${ctx.tfD ?? '?'} 4H=${ctx.tf4H ?? '?'} 1H=${ctx.tf1H ?? '?'} 15M=${ctx.tf15M ?? '?'}
Chart Trend: ${ctx.chartTrend ?? 'N/A'}
Options Flow: ${ctx.flowBias ?? 'N/A'}
Gamma Regime: ${ctx.gammaRegime ?? 'N/A'} (Gamma Flip at ${ctx.gammaFlip ?? 'N/A'}, Current Price ${ctx.currentPrice ?? 'N/A'})
Call Wall: ${ctx.callWall ?? 'N/A'} | Put Wall: ${ctx.putWall ?? 'N/A'} | Max Pain: ${ctx.maxPain ?? 'N/A'}
RSI Divergence: ${ctx.rsiDiv ?? 'None detected'}
Seasonality: ${ctx.monthAvg ?? 'N/A'} historical avg for ${ctx.monthName ?? 'this month'}
Earnings Proximity: ${ctx.earningsIn ?? 'N/A'}
Weight of Evidence: ${ctx.evidenceScore ?? 'N/A'}
`.trim()
}

export default async function handler(req, res) {
  // Same-origin only: no CORS header. This endpoint spends the owner's API key, so it must
  // not be callable from other websites' browsers.
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed — use POST' })

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return send(res, 503, { error: 'ANTHROPIC_API_KEY not configured' })

  let ctx
  try { ctx = await readJson(req) } catch (e) { return send(res, 400, { error: `Bad request: ${e.message}` }) }

  const mode = req.query?.mode ?? new URL(req.url ?? '/', 'http://localhost').searchParams.get('mode')
  const isDevil = mode === 'devil'
  const contextStr = buildContext(ctx)
  const userPrompt = isDevil
    ? `The current data suggests: ${ctx.dominantThesis ?? 'bullish'}. Argue the strongest possible counter-case:\n\n${contextStr}`
    : `Based on the following market data, write the pre-decision brief:\n\n${contextStr}`

  const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 })

  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low' },
      system: isDevil ? DEVIL_SYSTEM : BRIEF_SYSTEM,
      messages: [{ role: 'user', content: userPrompt }],
    })

    if (msg.stop_reason === 'refusal') {
      return send(res, 422, { error: 'The model declined this request. Try again, or adjust the inputs.' })
    }
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('').trim()
    if (!text) {
      return send(res, 502, { error: msg.stop_reason === 'max_tokens'
        ? 'The response was cut off before any text was written — try again.'
        : 'The model returned an empty response — try again.' })
    }
    return send(res, 200, { text, mode: isDevil ? 'devil' : 'brief' })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return send(res, 502, { error: 'Anthropic rejected the API key — check ANTHROPIC_API_KEY.' })
    if (e instanceof Anthropic.RateLimitError)      return send(res, 429, { error: 'Rate limited by Anthropic — wait a moment and retry.' })
    if (e instanceof Anthropic.APIConnectionError)  return send(res, 504, { error: 'Could not reach the Anthropic API — check your connection.' })
    if (e instanceof Anthropic.APIError)            return send(res, 502, { error: `Anthropic API error ${e.status ?? ''}: ${e.message}` })
    return send(res, 500, { error: e.message })
  }
}
