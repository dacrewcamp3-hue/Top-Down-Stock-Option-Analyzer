import { useState, useCallback, useEffect, useRef, useMemo, lazy, Suspense } from 'react'
import { TIMEFRAMES } from './data/timeframes'
import { SWING_CATEGORIES } from './data/swingCategories'
import { analyzeEntry } from './utils/analyzeEntry'
import { analyzeSwing } from './utils/analyzeSwing'
import { fetchAllTimeframes, fetchIVData, fetchEarningsDate, fetchExtendedBars, filterExtended, fetchSingleBarset } from './utils/fetchTicker'
import { fetchOptionsChain } from './utils/fetchOptionsChain'
import { fetchInsiderActivity } from './utils/fetchInsider'
import { fetchShortInterest } from './utils/fetchShortInterest'
import { fetchBreadth } from './utils/fetchBreadth'
import { calcHistoricalVol, bsPrice } from './utils/fetchOptions'
import { deriveConfluenceSignals, derive4HSwingSignals, derive4HSwingTrendSignals, deriveMarketAndRisk } from './utils/autoSignals'
import { calcFibonacci, calcSwingRSI, calcADX, calcMAStack, calcVWAP, detectDoublePatterns, calcRelativeStrength, calcVolumeSpike, calcORBreakRetest, calcWeeklyAlignment, detectHAndS, detectContinuationPatterns, calcVolumeProfile, VP_LOOKBACK, calc15MSwingTargets, calcTimeframeTargets, calcDayType } from './utils/indicators'
import TimeframePanel from './components/TimeframePanel'
import EntryRecommendation from './components/EntryRecommendation'
import SwingCategoryPanel from './components/SwingCategoryPanel'
import SwingResult, { TimingVerdict } from './components/SwingResult'
import TradeJournal from './components/TradeJournal'
import SignalScoreboard from './components/SignalScoreboard'
const OptionsChain = lazy(() => import('./components/OptionsChain'))
const Scanner = lazy(() => import('./components/Scanner'))
const Backtest = lazy(() => import('./components/Backtest'))
import MethodGuide from './components/MethodGuide'
const FlowScanner = lazy(() => import('./components/FlowScanner'))
import MarketPulse from './components/MarketPulse'
const FlowTape = lazy(() => import('./components/FlowTape'))
import AlignmentMatrix, { ConfluenceVerdict } from './components/AlignmentMatrix'
import InsiderActivity from './components/InsiderActivity'
import RiskGuard from './components/RiskGuard'
import CyclePanel from './components/CyclePanel'
import VolumeProfileCard from './components/VolumeProfileCard'
// Lazy-loaded: PriceChart (~3.4k lines) and TradeBrief (~3.3k lines) are the two
// heaviest components and are tab-gated, so they no longer weigh down the initial bundle.
const PriceChart = lazy(() => import('./components/PriceChart'))
import PriceVolumePanel from './components/PriceVolumePanel'
const SignalScanner = lazy(() => import('./components/SignalScanner'))
const GapScanner = lazy(() => import('./components/GapScanner'))
import SectorRotation from './components/SectorRotation'
import PriceLevelAlerts from './components/PriceLevelAlerts'
const PlaybookPanel = lazy(() => import('./components/PlaybookPanel'))
import EarningsMode from './components/EarningsMode'
import AlertCenter from './components/AlertCenter'
import LastAlertBanner from './components/LastAlertBanner'
const TradeBrief = lazy(() => import('./components/TradeBrief'))
import StockTradePlan from './components/StockTradePlan'
import MarketBreadth from './components/MarketBreadth'
import BestTradeNow from './components/BestTradeNow'
import OnboardingModal from './components/OnboardingModal'
import WatchlistBoard from './components/WatchlistBoard'
import GlobalTooltip from './components/GlobalTooltip'
import ErrorBoundary from './components/ErrorBoundary'
import LivePriceTicker from './components/LivePriceTicker'
import DataHealthLight from './components/DataHealthLight'
import SimpleView from './components/SimpleView'
import { SkeletonCard } from './components/LoadingSkeleton'
import { calcTradeScore } from './utils/calcTradeScore'
import { mapInBatches } from './utils/batch'
import { analyzeCycle } from './utils/cycleAnalysis'
import { getMarketSession } from './utils/marketHours'
import { FAST_EMA } from './utils/fastEma'
import { getEmaWarmup } from './utils/emaWarmup'
import { playTone, isSoundEnabled, setSoundEnabled } from './utils/audioAlerts'
import { requestNotifPermission } from './utils/browserAlerts'
import SignalHistory from './components/SignalHistory'
import WyckoffPanel from './components/WyckoffPanel'
import { detectWyckoff } from './utils/wyckoff'
const SPXGrowth = lazy(() => import('./components/SPXGrowth'))
import SmartAlertToast from './components/SmartAlertToast'
import { pushAlert, expireAlert } from './components/AlertCenter'
import { evaluateAlert, dataFreshness, inCooldown, markCooldown, expiresAt, takeNewToday, ALERT_RULES } from './utils/alertEngine'
import { recordSignal, atr14 } from './utils/signalTracker'
import { buildZoneMap, zonesHit, zoneLabel, tfTag } from './utils/majorZones'
import StandDownBanner, { DailyLossGuard } from './components/StandDownBanner'
const MorningBriefing = lazy(() => import('./components/MorningBriefing'))
import RRPlanner from './components/RRPlanner'
const InsightCenter = lazy(() => import('./components/InsightCenter'))
const Education = lazy(() => import('./components/Education'))
import './App.css'

// ── Market session detection ──────────────────────────────────────────────────
// 'open' | 'pre' | 'after' | 'closed' — holiday- and early-close-aware (see utils/marketHours)
function getMarketStatus() {
  return getMarketSession().session
}

const SMART_INTERVALS = { open: 10, pre: 30, after: 60, closed: 300 }

function buildInitialTfStates() {
  const state = {}
  for (const tf of TIMEFRAMES) {
    state[tf.id] = {}
    for (const field of tf.fields) {
      state[tf.id][field.id] = null
    }
  }
  return state
}

function buildInitialCollapsed() {
  const state = {}
  for (const tf of TIMEFRAMES) state[tf.id] = tf.defaultCollapsed
  return state
}

function buildInitialSwingStates() {
  const state = {}
  for (const cat of SWING_CATEGORIES) {
    state[cat.id] = {}
    for (const field of cat.fields) {
      state[cat.id][field.id] = field.type === 'multi' ? [] : null
    }
  }
  return state
}

function buildInitialSwingCollapsed() {
  const state = {}
  for (const cat of SWING_CATEGORIES) state[cat.id] = cat.defaultCollapsed
  return state
}

// ── Combined trade signal: confluence direction × swing timing ─────────────────
function TradeSignalBar({ cf, sw, swConfirmed }) {
  if (!cf || cf === 'NO TRADE') return (
    <div className="tsb tsb-neutral">
      <span className="tsb-icon">—</span>
      <div className="tsb-body">
        <span className="tsb-main">NO TRADE</span>
        <span className="tsb-sub">Confluence unclear · wait for stronger alignment across timeframes</span>
      </div>
    </div>
  )

  // Both agree — clear entry
  if (cf === 'CALL' && sw === 'LONG') return (
    <div className="tsb tsb-bull">
      <span className="tsb-icon">✓</span>
      <div className="tsb-body">
        <span className="tsb-main">ENTER CALLS{!swConfirmed ? ' · WAIT FOR 2ND BAR' : ''}</span>
        <span className="tsb-sub">Confluence bullish + 4H entry signal aligned · {swConfirmed ? 'fully confirmed' : '1 bar confirmed — wait for close'}</span>
      </div>
    </div>
  )

  if (cf === 'PUT' && sw === 'EXIT') return (
    <div className="tsb tsb-bear">
      <span className="tsb-icon">✓</span>
      <div className="tsb-body">
        <span className="tsb-main">ENTER PUTS{!swConfirmed ? ' · WAIT FOR 2ND BAR' : ''}</span>
        <span className="tsb-sub">Confluence bearish + 4H exit signal aligned · {swConfirmed ? 'fully confirmed' : '1 bar confirmed — wait for close'}</span>
      </div>
    </div>
  )

  // Conflict — direction and timing disagree
  if (cf === 'CALL' && sw === 'EXIT') return (
    <div className="tsb tsb-conflict">
      <span className="tsb-icon">!</span>
      <div className="tsb-body">
        <span className="tsb-main">DO NOT ENTER · PULLBACK IN PROGRESS</span>
        <span className="tsb-sub">Overall structure is bullish but 4H momentum broke down · wait for LONG ENTRY signal before buying calls</span>
      </div>
    </div>
  )

  if (cf === 'PUT' && sw === 'LONG') return (
    <div className="tsb tsb-conflict">
      <span className="tsb-icon">!</span>
      <div className="tsb-body">
        <span className="tsb-main">DO NOT ENTER · BOUNCE IN PROGRESS</span>
        <span className="tsb-sub">Overall structure is bearish but 4H is bouncing · wait for EXIT signal before buying puts</span>
      </div>
    </div>
  )

  // Direction confirmed, no timing trigger yet
  const isBull = cf === 'CALL'
  return (
    <div className="tsb tsb-watch">
      <span className="tsb-icon">◷</span>
      <div className="tsb-body">
        <span className="tsb-main">{isBull ? 'BULLISH' : 'BEARISH'} · WAITING FOR ENTRY</span>
        <span className="tsb-sub">{isBull ? 'Confluence says CALL' : 'Confluence says PUT'} · swing has no confirmed signal yet · do not enter early</span>
      </div>
    </div>
  )
}

export default function App() {
  const [activeTab, setActiveTab] = useState(() => localStorage.getItem('tdsa-active-tab') ?? 'analyze')
  const [ticker, setTicker] = useState('')

  // Live-data state
  const [isLoading, setIsLoading] = useState(false)
  const [fetchError, setFetchError] = useState(null)
  const [liveLoaded, setLiveLoaded] = useState(false)
  const [primaryRec, setPrimaryRec] = useState(null)

  // Confluence tab state
  const [tfStates, setTfStates] = useState(buildInitialTfStates)
  const [collapsed, setCollapsed] = useState(buildInitialCollapsed)

  // Swing tab state
  const [swingStates, setSwingStates] = useState(buildInitialSwingStates)
  const [swingCollapsed, setSwingCollapsed] = useState(buildInitialSwingCollapsed)
  const [fibLevels, setFibLevels] = useState(null)
  const [rsiSignal, setRsiSignal] = useState(null)
  const [adxSignal, setAdxSignal] = useState(null)
  const [maStack, setMaStack]     = useState(null)
  const [patterns, setPatterns]     = useState(null)
  const [vwapSignal, setVwapSignal] = useState(null)
  const [rsScore, setRsScore]       = useState(null)
  const [volumeSpike, setVolumeSpike] = useState(null)
  const [vixData, setVixData]       = useState(null)
  const [gapResults, setGapResults]       = useState([])
  const [flowSentiment, setFlowSentiment] = useState({})
  const [orbRetest, setOrbRetest]   = useState(null)
  const [ivData, setIvData]         = useState(null)
  const [weeklyAlign, setWeeklyAlign]   = useState(null)
  const [hsPatterns, setHsPatterns]     = useState(null)
  const [contPatterns, setContPatterns] = useState(null)
  const [currentPrice, setCurrentPrice] = useState(null)
  const [quoteChangePct, setQuoteChangePct] = useState(null)
  const [sectorRS, setSectorRS]         = useState(null)

  const [historicalVol, setHistoricalVol] = useState(null)

  const [isEnriching, setIsEnriching] = useState(false)

  const [showGuide, setShowGuide] = useState(
    () => !localStorage.getItem('tdsa-guide-dismissed')
  )
  const [showGuideModal,    setShowGuideModal]    = useState(false)
  const [showOnboarding,    setShowOnboarding]    = useState(() => !localStorage.getItem('tda_onboarded'))
  const [analyzeView,    setAnalyzeView]    = useState(() => localStorage.getItem('tdsa-analyze-view') ?? (window.matchMedia?.('(max-width: 700px)').matches ? 'simple' : 'brief'))
  const [scannerView,    setScannerView]    = useState(() => localStorage.getItem('tdsa-scanner-view') ?? 'market')
  const [showSettings,    setShowSettings]    = useState(false)
  const [earningsDate,   setEarningsDate]   = useState(null)
  const [backtestResult, setBacktestResult] = useState(null)
  const [optionsChain,   setOptionsChain]   = useState(null)
  const [chainFetchDone, setChainFetchDone] = useState(false)
  const [insiderData,    setInsiderData]    = useState(null)
  const [insiderLoading, setInsiderLoading] = useState(false)
  const [shortInterest,  setShortInterest]  = useState(null)
  const [weeklyBars,     setWeeklyBars]     = useState(null)
  const [cycleData,      setCycleData]      = useState(null)
  // volumeProfile is derived from the active-timeframe chart bars (see useMemo below)
  const [dailyBars,      setDailyBars]      = useState(null)
  const [spyDailyBars,  setSpyDailyBars]  = useState(null)
  const [fourHBars,      setFourHBars]      = useState(null)
  const [oneHBars,       setOneHBars]       = useState(null)
  const [fifteenMBars,   setFifteenMBars]   = useState(null)
  const [fiveMBars,      setFiveMBars]      = useState(null)
  const [showPreMarket,  setShowPreMarket]  = useState(false)
  const [showAfterHours, setShowAfterHours] = useState(false)
  const [pmBars,         setPmBars]         = useState(null)   // extended-hours bars (pre + regular + after), 1h/15m/5m
  const [pmLoading,      setPmLoading]      = useState(false)
  const [pmFetchError,   setPmFetchError]   = useState(null)
  const [chartTf,        setChartTf]        = useState(() => localStorage.getItem('tdsa-chart-tf') ?? 'D')
  const [breadthData,    setBreadthData]    = useState(null)
  const [breadthLoading, setBreadthLoading] = useState(false)
  const [wyckoffData,    setWyckoffData]    = useState(null)
  const [compareInput,    setCompareInput]    = useState('')
  const [compareSymbol,   setCompareSymbol]   = useState(null)
  const [compareBarsByTf, setCompareBarsByTf] = useState({})
  const [compareLoading,  setCompareLoading]  = useState(false)

  // ── Alerts & watchlist ───────────────────────────────────────────────────
  const [alertsOn, setAlertsOn]   = useState(isSoundEnabled)
  const [notifEnabled, setNotifEnabled] = useState(() => localStorage.getItem('tdsa-notif-enabled') === 'true')
  const [watchlist, setWatchlist] = useState(() => {
    try { return JSON.parse(localStorage.getItem('wl') ?? '[]') } catch { return [] }
  })

  // ── Auto-refresh state ───────────────────────────────────────────────────
  const [autoInterval,  setAutoInterval]  = useState(() => +(localStorage.getItem('tdsa-auto-interval') ?? 60))
  const [smartRefresh,  setSmartRefresh]  = useState(() => localStorage.getItem('tdsa-smart-refresh') === 'true')
  const [countdown,     setCountdown]     = useState(null)
  const [lastUpdated,   setLastUpdated]   = useState(null)
  const [dataAge,       setDataAge]       = useState(null)
  const fetchingRef   = useRef(false)
  const tickerInputRef = useRef(null)
  const countdownRef  = useRef(null)
  const prevOrbRef       = useRef(null)
  const lastEma8AlertRef = useRef(null)   // direction ('bull'|'bear') of last VWAP-cross alert fired
  const zoneWatchRef     = useRef({ ticker: null, zones: new Map() })   // target zones being watched for a hit
  // CALL/PUT alert engine state (see utils/alertEngine.js)
  const entryStreakRef   = useRef({ key: null, count: 0, lastRefresh: null })  // consecutive ENTRY refreshes
  const cancelStreakRef  = useRef({ count: 0, lastRefresh: null })             // consecutive "setup broken" refreshes
  const activeEntryRef   = useRef(null)   // { ticker, dir, id, expires } of the live ENTRY alert
  const showPreMarketRef = useRef(false)

  // Keep ref in sync so handleFetch (stale closure) can always read current value
  useEffect(() => { showPreMarketRef.current = showPreMarket }, [showPreMarket])
  const showAfterHoursRef = useRef(false)
  useEffect(() => { showAfterHoursRef.current = showAfterHours }, [showAfterHours])

  // ── Persist UI preferences to localStorage ────────────────────────────────
  useEffect(() => { try { localStorage.setItem('tdsa-active-tab',    activeTab)    } catch {} }, [activeTab])
  useEffect(() => { try { localStorage.setItem('tdsa-analyze-view',  analyzeView)  } catch {} }, [analyzeView])
  useEffect(() => { try { localStorage.setItem('tdsa-scanner-view',  scannerView)  } catch {} }, [scannerView])
  useEffect(() => { try { localStorage.setItem('tdsa-chart-tf',      chartTf)      } catch {} }, [chartTf])
  useEffect(() => { try { localStorage.setItem('tdsa-auto-interval', String(autoInterval)) } catch {} }, [autoInterval])
  useEffect(() => { try { localStorage.setItem('tdsa-smart-refresh', String(smartRefresh))  } catch {} }, [smartRefresh])
  useEffect(() => { try { localStorage.setItem('tdsa-notif-enabled', String(notifEnabled))  } catch {} }, [notifEnabled])

  // ── Smart auto-refresh: adjust interval based on market session ──────────
  useEffect(() => {
    if (!smartRefresh) return
    const update = () => {
      const target = SMART_INTERVALS[getMarketStatus()]
      setAutoInterval(target)
    }
    update()
    const id = setInterval(update, 60_000)
    return () => clearInterval(id)
  }, [smartRefresh])

  // ── Data freshness counter (live "Xs ago" in header) ─────────────────────
  useEffect(() => {
    if (!lastUpdated) { setDataAge(null); return }
    const tick = () => setDataAge(Math.round((Date.now() - lastUpdated.getTime()) / 1000))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [lastUpdated])

  // ── Live data fetch — two-phase progressive load ──────────────────────────
  // Phase 1: OHLCV only → signal appears fast (usually < 1s)
  // Phase 2: IV, options chain, earnings → enriches cards while visible
  const handleFetch = useCallback(async (overrideTicker, { silent = false } = {}) => {
    // Only a string is a ticker override — the Fetch button passes its click event here.
    const sym = (typeof overrideTicker === 'string' ? overrideTicker : ticker).trim().toUpperCase()
    if (!sym || fetchingRef.current) return
    fetchingRef.current = true
    // Silent refresh (auto-interval): skip all loading indicators and don't blank
    // out visible content — data updates in-place without disrupting the UI.
    if (!silent) {
      setIsLoading(true)
      setOptionsChain(null)
      setChainFetchDone(false)
    }
    setFetchError(null)

    try {
      // ── Phase 1: price/OHLCV data ──────────────────────────────────────
      const tfDataMap = await fetchAllTimeframes(sym)

      // Confluence signals
      const newTfStates = deriveConfluenceSignals(tfDataMap, TIMEFRAMES)
      setTfStates(newTfStates)

      const { signal, confluence } = analyzeEntry(newTfStates, TIMEFRAMES)
      setWatchlist(prev => {
        const entry   = { ticker: sym, signal, score: Math.round(50 + confluence * 50) }
        const updated = [...prev.filter(w => w.ticker !== sym), entry].slice(-15)
        try { localStorage.setItem('wl', JSON.stringify(updated)) } catch {}
        return updated
      })

      // Swing signals
      const swingPartial = {
        ...derive4HSwingSignals(tfDataMap['4h']),
        ...derive4HSwingTrendSignals(tfDataMap.daily, tfDataMap.weekly),
        ...deriveMarketAndRisk(tfDataMap.spy, tfDataMap['4h']),
      }
      setSwingStates(prev => {
        const next = { ...prev }
        for (const [catId, fields] of Object.entries(swingPartial)) {
          next[catId] = { ...next[catId], ...fields }
        }
        return next
      })

      // Technical indicators (all synchronous)
      const cp = tfDataMap.daily.closes[tfDataMap.daily.closes.length - 1]
      setCurrentPrice(cp)

      setHistoricalVol(calcHistoricalVol(tfDataMap.daily.closes))
      setFibLevels(calcFibonacci(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes))
      setRsiSignal(calcSwingRSI(tfDataMap.daily.closes))
      setAdxSignal(calcADX(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes))
      setMaStack(calcMAStack(tfDataMap.daily.closes))
      setPatterns(detectDoublePatterns(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes, tfDataMap.daily.timestamps))
      setVwapSignal(calcVWAP(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes, tfDataMap.daily.volumes))
      setRsScore(tfDataMap.spy ? calcRelativeStrength(tfDataMap.daily.closes, tfDataMap.spy.closes) : null)
      setVolumeSpike(calcVolumeSpike(tfDataMap.daily.volumes))
      setVixData(tfDataMap.vix ?? null)
      setOrbRetest(calcORBreakRetest(tfDataMap['5m'], tfDataMap['15m']))
      setWeeklyAlign(calcWeeklyAlignment(tfDataMap.weekly.closes, tfDataMap.weekly.highs, tfDataMap.weekly.lows))
      setWeeklyBars(tfDataMap.weekly)
      setCycleData(analyzeCycle(tfDataMap.weekly))
      setDailyBars(tfDataMap.daily)
      setFourHBars(tfDataMap['4h'] ?? null)
      setOneHBars(tfDataMap['1h'] ?? null)
      setFifteenMBars(tfDataMap['15m'] ?? null)
      setFiveMBars(tfDataMap['5m'] ?? null)
      if (!silent) setPmBars(null)  // reset pre-market cache on ticker change only — silent refreshes keep existing bars
      setHsPatterns(detectHAndS(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes, tfDataMap.daily.timestamps))
      setContPatterns(detectContinuationPatterns(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes, tfDataMap.daily.volumes))
      setWyckoffData(detectWyckoff(tfDataMap.daily.highs, tfDataMap.daily.lows, tfDataMap.daily.closes, tfDataMap.daily.volumes))
      if (tfDataMap.sectorETF && tfDataMap.spy) {
        setSectorRS({
          stockVsSector: calcRelativeStrength(tfDataMap.daily.closes, tfDataMap.sectorETF.closes),
          sectorVsSpy:   calcRelativeStrength(tfDataMap.sectorETF.closes, tfDataMap.spy.closes),
          etf:    tfDataMap.sectorETF.etf,
          sector: tfDataMap.sectorETF.sector,
        })
      } else {
        setSectorRS(null)
      }

      // Signal is ready — show the UI immediately
      setLastUpdated(new Date())
      setLiveLoaded(true)
      if (!silent) setIsLoading(false)

      // ── Phase 2: network enrichment (IV, options chain, earnings, insider) ──
      if (!silent) setIsEnriching(true)
      try {
        const [ivResult, earnDate, optChain] = await Promise.all([
          fetchIVData(sym),
          fetchEarningsDate(sym),
          fetchOptionsChain(sym),   // already has auto-retry on 401 via yfFetch
        ])
        setIvData(ivResult)
        setEarningsDate(earnDate)
        setOptionsChain(optChain)
        // Use the live quote price as the authoritative current price (more real-time than
        // the daily chart bar close, and already accounts for same-day splits/events).
        if (optChain?.S != null) setCurrentPrice(optChain.S)
        if (optChain?.quoteChangePct != null) setQuoteChangePct(optChain.quoteChangePct)
        setChainFetchDone(true)
      } catch (enrichErr) {
        // Enrichment failure is non-fatal — signals are already shown
        console.warn('[handleFetch phase 2]', enrichErr.message)
        setChainFetchDone(true)
      } finally {
        if (!silent) setIsEnriching(false)
      }

      // Pre-market bars — re-fetch silently if PRE is active so data stays current
      // Use ref (not closure) because handleFetch is useCallback([ticker]) — showPreMarket would be stale
      if (silent && (showPreMarketRef.current || showAfterHoursRef.current)) {
        fetchExtendedBars(sym)
          .then(bars => setPmBars(bars))
          .catch(() => {})
      }

      // Insider + short interest — skip on silent auto-refresh (SEC filings don't change minute-to-minute)
      if (!silent) {
        setInsiderLoading(true)
        setInsiderData(null)
        setShortInterest(null)
        fetchInsiderActivity(sym)
          .then(d => setInsiderData(d))
          .catch(() => setInsiderData(null))
          .finally(() => setInsiderLoading(false))
        fetchShortInterest(sym)
          .then(d => setShortInterest(d))
          .catch(() => setShortInterest(null))
      }

    } catch (err) {
      if (!silent) setFetchError(err.message)
    } finally {
      fetchingRef.current = false
      if (!silent) setIsLoading(false)
      if (!silent) setIsEnriching(false)
    }
  }, [ticker])

  // ── Options chain retry (targeted — does not reload the whole ticker) ───────
  const handleRetryOptionsChain = useCallback(async () => {
    if (!ticker) return
    setOptionsChain(null)
    setChainFetchDone(false)
    setIsEnriching(true)
    try {
      const optChain = await fetchOptionsChain(ticker)
      setOptionsChain(optChain)
    } catch (e) {
      console.warn('[options chain retry]', e.message)
    } finally {
      setIsEnriching(false)
      setChainFetchDone(true)
    }
  }, [ticker])


  // ── Auto-refresh countdown ────────────────────────────────────────────────
  // NOTE: uses a closure variable `remaining` — NEVER call handleFetch inside a
  // React state updater because StrictMode invokes updaters twice, causing double fetches.
  useEffect(() => {
    clearInterval(countdownRef.current)
    if (!liveLoaded || autoInterval === 0) {
      setCountdown(null)
      return
    }
    let remaining = autoInterval
    setCountdown(remaining)
    countdownRef.current = setInterval(() => {
      remaining -= 1
      if (remaining <= 0) {
        handleFetch(undefined, { silent: true })
        remaining = autoInterval
      }
      setCountdown(remaining)
    }, 1000)
    return () => clearInterval(countdownRef.current)
  }, [liveLoaded, autoInterval, handleFetch])

  // ── Market breadth — fetch on mount and expose refresh ───────────────────
  const refreshBreadth = useCallback(async () => {
    setBreadthLoading(true)
    try {
      const data = await fetchBreadth()
      setBreadthData(data)
    } catch (e) {
      console.warn('[breadth]', e.message)
    } finally {
      setBreadthLoading(false)
    }
  }, [])

  useEffect(() => { refreshBreadth() }, [refreshBreadth])

  // Auto-load SPY on every fresh page load so new visitors immediately see the app working.
  // The override param bypasses the stale ticker closure; fetchingRef prevents double-runs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setTicker('SPY'); handleFetch('SPY') }, [])

  // ── Keyboard-first ticker loading ─────────────────────────────────────────
  // Any alphanumeric key typed while no interactive element is focused
  // immediately routes to the ticker input so users never need to click it first.
  useEffect(() => {
    const onGlobalKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const active = document.activeElement
      const inInteractive = active && active !== document.body &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' ||
         active.tagName === 'BUTTON' || active.tagName === 'SELECT' ||
         active.contentEditable === 'true')
      if (inInteractive) return

      if (/^[A-Za-z0-9]$/.test(e.key)) {
        e.preventDefault()
        tickerInputRef.current?.focus()
        setTicker(prev => (prev + e.key).toUpperCase().slice(0, 6))
        setLiveLoaded(false)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        tickerInputRef.current?.focus()
        setTicker(prev => prev.slice(0, -1))
      } else if (e.key === 'Escape') {
        tickerInputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [])

  // ── Scoring ───────────────────────────────────────────────────────────────
  const confluenceResult = analyzeEntry(tfStates, TIMEFRAMES)
  const swingResult      = analyzeSwing(swingStates, SWING_CATEGORIES, vwapSignal)

  // ── Best available sigma — no hardcoded fallback ──────────────────────────
  const sigmaResult = useMemo(() => {
    if (ivData?.atmIV != null && ivData.atmIV > 0) {
      return { sigma: ivData.atmIV / 100, source: 'live_iv', label: `Market IV ${(+ivData.atmIV).toFixed(1)}%` }
    }
    if (dailyBars?.closes?.length >= 31) {
      const c = dailyBars.closes.slice(-31)
      const rets = c.slice(1).map((v, i) => Math.log(v / c[i]))
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length
      const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length
      const hv = Math.sqrt(variance * 252)
      return { sigma: hv, source: 'computed_hvol', label: `30d HVol ${(hv * 100).toFixed(1)}%` }
    }
    if (historicalVol != null && historicalVol > 0) {
      return { sigma: historicalVol, source: 'computed_hvol', label: `30d HVol ${(historicalVol * 100).toFixed(1)}%` }
    }
    return { sigma: 0.25, source: 'estimated', label: 'Est. Vol 25.0%' }
  }, [ivData, dailyBars, historicalVol])

  // ── Regime filter — blocks CALL signals when VIX > 28 + weekly net bearish ─
  const regimeBlocked = (() => {
    if (!liveLoaded) return false
    const vixLevel  = vixData?.current ?? 0
    const weeklyBD  = confluenceResult.breakdown?.find(b => b.id === 'weekly')
    const weeklyNet = weeklyBD ? weeklyBD.bull - weeklyBD.bear : 0
    return vixLevel > 28 && weeklyNet < 0 && confluenceResult.signal === 'CALL'
  })()

  // ── Intraday info alerts (ORB break, VWAP cross) ──────────────────────────
  // Informational only — never worded as a buy. Fire only on fresh data while the
  // market is open, with a per-ticker cooldown so a choppy tape can't spam them.
  useEffect(() => {
    const orb = orbRetest?.signal ?? null
    if (!liveLoaded) { prevOrbRef.current = orb; lastEma8AlertRef.current = null; return }
    const sessionOpen = getMarketSession().session === 'open'
    const fresh = dataFreshness({
      lastUpdatedMs: lastUpdated?.getTime() ?? null,
      lastBarMs: fiveMBars?.timestamps?.length ? fiveMBars.timestamps[fiveMBars.timestamps.length - 1] * 1000 : null,
      sessionOpen,
    }).fresh
    if (sessionOpen && fresh) {
      if (prevOrbRef.current === 'INSIDE' && orb === 'BREAK') {
        const dir = orbRetest?.breakDir
        const key = `${ticker}|ORB|${dir}`
        if (!inCooldown(key)) {
          markCooldown(key)
          playTone('orb')
          const level    = dir === 'bull' ? orbRetest?.orHigh : orbRetest?.orLow
          const dirLabel = dir === 'bull' ? '↑ above' : dir === 'bear' ? '↓ below' : 'through'
          pushAlert({
            title:     `${ticker} — ORB BREAK`,
            body:      `Price broke ${dirLabel}${level ? ` $${level.toFixed(2)}` : ''} opening range — watch for retest (not an entry yet)`,
            type:      'orb', ticker, notify: notifEnabled,
            direction: dir === 'bull' ? 'CALL' : dir === 'bear' ? 'PUT' : null,
            expiresAt: expiresAt('ORB'),
          })
        }
      }
      const vwapCross = orbRetest?.vwapCrossSignal ?? null
      if (orb === 'INSIDE' && (vwapCross === 'bull' || vwapCross === 'bear') && vwapCross !== lastEma8AlertRef.current) {
        lastEma8AlertRef.current = vwapCross
        const key = `${ticker}|VWAP|${vwapCross}`
        if (!inCooldown(key)) {
          markCooldown(key)
          playTone('ema8')
          pushAlert({
            title:     `${ticker} — VWAP CROSS`,
            body:      `Price crossed ${vwapCross === 'bull' ? '↑ above' : '↓ below'} VWAP inside the opening range — intraday momentum shifting`,
            type:      'ema8', ticker, notify: notifEnabled,
            direction: vwapCross === 'bull' ? 'CALL' : 'PUT',
            expiresAt: expiresAt('VWAP'),
          })
        }
      }
    }
    prevOrbRef.current = orb
  }, [orbRetest, liveLoaded, notifEnabled, ticker, lastUpdated, fiveMBars])

  // ── Log Trade → writes a quick-entry note to the journal ─────────────────
  function logTrade(entry) {
    try {
      const existing = JSON.parse(localStorage.getItem('tj_notes_v2') ?? '[]')
      const t = ticker || entry.ticker || '—'

      // Options trade snapshot (from "Log This Trade" button on RecCard)
      const isOptionSnap = !!entry.strike
      const text = isOptionSnap
        ? [
            `📋 OPTIONS TRADE LOGGED · ${entry.direction} · ${entry.label ?? 'Pick'}`,
            `Strike: $${entry.strike} · Exp: ${entry.expDate} · DTE: ${entry.dte}`,
            `Premium: ~$${entry.premium?.toFixed(2) ?? '?'}/sh · $${entry.contractCost?.toFixed(0) ?? '?'}/contract`,
            `Size: ${entry.qty ?? 0} contract${(entry.qty ?? 0) !== 1 ? 's' : ''} · Total: $${entry.totalCost?.toFixed(0) ?? '?'}`,
            entry.isQuickPlay ? '⚡ QUICK PLAY — confirm 4H first' : '',
            `Signal at entry: ${entry.direction} · Logged ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          ].filter(Boolean).join('\n')
        : [
            `${entry.action} · ${entry.pattern ?? 'Setup'} · Grade ${entry.grade}`,
            `Entry: $${entry.entryPrice} · Stop: $${entry.stopPrice} · Target: $${entry.targetPrice}`,
            `R:R ${entry.rrRatio}:1 · Max risk $${entry.maxRisk}`,
          ].join('\n')

      const note = {
        id:              String(entry.id ?? Date.now()),
        date:            new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        ticker:          t,
        text,
        // Structured snapshot for post-trade audit
        tradeSnap:       isOptionSnap ? {
          timestamp:  entry.timestamp,
          direction:  entry.direction,
          strike:     entry.strike,
          expDate:    entry.expDate,
          dte:        entry.dte,
          premium:    entry.premium,
          qty:        entry.qty,
          isQuickPlay: entry.isQuickPlay,
          signalState: masterSignal ? {
            direction:  masterSignal.direction,
            confidence: masterSignal.confidence,
            tfScore:    masterSignal.tfScore,
            blocked:    masterSignal.blocked,
            sigmaLabel: masterSignal.sigmaLabel,
            conflicts:  masterSignal.conflicts,
          } : null,
        } : null,
      }
      localStorage.setItem('tj_notes_v2', JSON.stringify([note, ...existing].slice(0, 200)))
    } catch {}
  }

  function handleLoadTicker(sym) {
    setLiveLoaded(false); setLastUpdated(null); setIvData(null)
    setFetchError(null); setRsiSignal(null); setFibLevels(null)
    setAdxSignal(null); setMaStack(null); setPatterns(null)
    setVwapSignal(null); setRsScore(null); setVolumeSpike(null)
    setVixData(null); setOrbRetest(null)
    setWeeklyAlign(null); setHsPatterns(null); setContPatterns(null)
    setCurrentPrice(null); setSectorRS(null); setHistoricalVol(null)
    setOptionsChain(null)
    setTicker(sym)
    handleFetch(sym)
  }

  const CMP_CFG = { W: ['1wk','5y'], D: ['1d','1y'], '4H': ['1h','60d'], '1H': ['1h','5d'], '15M': ['15m','5d'], '5M': ['5m','5d'] }

  async function handleCompare(sym) {
    const s = sym.trim().toUpperCase()
    if (!s) { setCompareInput(''); setCompareSymbol(null); setCompareBarsByTf({}); return }
    setCompareLoading(true)
    const [iv, rv] = CMP_CFG[chartTf] ?? CMP_CFG.D
    const bars = await fetchSingleBarset(s, iv, rv)
    if (bars) { setCompareSymbol(s); setCompareBarsByTf({ [chartTf]: bars }) }
    else       { setCompareSymbol(null); setCompareBarsByTf({}) }
    setCompareLoading(false)
  }

  // PRE / AH toggles share one extended-hours fetch (4:00 AM – 8:00 PM ET); each just picks its session
  async function toggleSession(kind) {
    const next = kind === 'pre' ? !showPreMarket : !showAfterHours
    if (kind === 'pre') setShowPreMarket(next); else setShowAfterHours(next)
    setPmFetchError(null)
    if (next) {
      // Auto-switch to 1H so extended-hours bars are actually visible (D/W/4H don't show them)
      if (!['1H', '15M', '5M'].includes(chartTf)) setChartTf('1H')
      if (ticker && !pmBars) {
        setPmLoading(true)
        try {
          const bars = await fetchExtendedBars(ticker)
          setPmBars(bars)
          const hasAny = bars?.['1h']?.closes?.length || bars?.['15m']?.closes?.length || bars?.['5m']?.closes?.length
          if (!hasAny) setPmFetchError('No extended-hours data available for this ticker')
        } catch {
          setPmFetchError('Extended-hours data unavailable — try again')
        }
        setPmLoading(false)
      }
    }
  }
  const togglePreMarket  = () => toggleSession('pre')
  const toggleAfterHours = () => toggleSession('post')

  // ── Refresh every watchlist chip with the full 6-timeframe confluence ────
  // Same engine as handleFetch (fetchAllTimeframes → deriveConfluenceSignals →
  // analyzeEntry), so a chip never shows a different verdict than loading the
  // ticker would. Updates in place (no reordering); a failed fetch keeps the
  // chip's previous signal. Small batches + a pause keep Yahoo from throttling.
  const wlRefreshRef = useRef(false)
  const [wlRefresh, setWlRefresh] = useState(null)   // null | { done, total }
  const refreshWatchlistSignals = useCallback(async () => {
    if (wlRefreshRef.current) return
    const tickers = watchlist.map(w => w.ticker)
    if (!tickers.length) return
    wlRefreshRef.current = true
    setWlRefresh({ done: 0, total: tickers.length })
    const updates = {}
    try {
      await mapInBatches(tickers, async sym => {
        try {
          const tfDataMap = await fetchAllTimeframes(sym)
          const { signal, confluence } = analyzeEntry(deriveConfluenceSignals(tfDataMap, TIMEFRAMES), TIMEFRAMES)
          updates[sym] = { signal, score: Math.round(50 + confluence * 50) }
        } catch { /* keep the chip's last known signal */ }
      }, { size: 2, delayMs: 400, onBatch: (_r, done, total) => setWlRefresh({ done, total }) })
    } finally {
      setWatchlist(prev => {
        const updated = prev.map(w => updates[w.ticker] ? { ...w, ...updates[w.ticker] } : w)
        try { localStorage.setItem('wl', JSON.stringify(updated)) } catch {}
        return updated
      })
      wlRefreshRef.current = false
      setWlRefresh(null)
    }
  }, [watchlist])

  function removeFromWatchlist(t) {
    setWatchlist(prev => {
      const updated = prev.filter(w => w.ticker !== t)
      try { localStorage.setItem('wl', JSON.stringify(updated)) } catch {}
      return updated
    })
  }

  function handleTickerKeyDown(e) {
    if (e.key === 'Enter') handleFetch()
  }

  // ── Manual overrides ─────────────────────────────────────────────────────
  const handleFieldChange = useCallback((tfId, fieldId, value) => {
    setTfStates(prev => ({ ...prev, [tfId]: { ...prev[tfId], [fieldId]: value } }))
  }, [])

  const handleToggleCollapse = useCallback((tfId) => {
    setCollapsed(prev => ({ ...prev, [tfId]: !prev[tfId] }))
  }, [])

  const handleSwingFieldChange = useCallback((catId, fieldId, value) => {
    setSwingStates(prev => ({ ...prev, [catId]: { ...prev[catId], [fieldId]: value } }))
  }, [])

  const handleSwingToggleCollapse = useCallback((catId) => {
    setSwingCollapsed(prev => ({ ...prev, [catId]: !prev[catId] }))
  }, [])

  function handleReset() {
    setTfStates(buildInitialTfStates())
    setSwingStates(buildInitialSwingStates())
    setFibLevels(null); setRsiSignal(null); setAdxSignal(null)
    setMaStack(null); setPatterns(null); setVwapSignal(null)
    setRsScore(null); setVolumeSpike(null); setVixData(null)
    setOrbRetest(null); setIvData(null); setLastUpdated(null)
    setCountdown(null); setTicker(''); setFetchError(null)
    setLiveLoaded(false)
    setWeeklyAlign(null); setHsPatterns(null); setContPatterns(null)
    setCurrentPrice(null); setSectorRS(null); setHistoricalVol(null)
    setEarningsDate(null); setBacktestResult(null)
    setOptionsChain(null); setChainFetchDone(false); setInsiderData(null); setInsiderLoading(false); setShortInterest(null)
    setWyckoffData(null)  // volumeProfile is derived from chartBars — clears itself
  }

  // ── Setup Grade ──────────────────────────────────────────────────────────
  const setupGrade = (() => {
    const dir = swingResult?.signal
    if (dir !== 'LONG' && dir !== 'EXIT') return null
    const bull = dir === 'LONG'
    const checks = []
    const add = (name, pass) => checks.push({ name, pass: !!pass })

    add('4H Confirmed', swingResult.confirmed)

    if (rsiSignal) {
      add('RSI Signal',  bull ? rsiSignal.signal === 'BULLISH' : rsiSignal.signal === 'BEARISH')
      add('RSI 44 gate', bull ? rsiSignal.above44 : rsiSignal.below43)
    }
    if (adxSignal) {
      add('ADX 21 Savage', bull ? adxSignal.adx >= 21 && adxSignal.plusDI >= 21 : adxSignal.adx >= 21 && adxSignal.minusDI >= 21)
      add('ADX Rising',    adxSignal.adxRising)
    }
    if (maStack) {
      add('30 EMA Midfield', bull ? maStack.above30 === true : maStack.above30 === false)
      add('MA Stack aligned', bull ? maStack.signal === 'BULLISH' : maStack.signal === 'BEARISH')
    }
    if (vwapSignal) {
      add('VWAP position', bull ? vwapSignal.aboveVwap : !vwapSignal.aboveVwap)
      add('VWAP cross',    bull ? vwapSignal.crossAbove : vwapSignal.crossBelow)
    }
    if (patterns) {
      add('Pattern confirmed', bull ? !!patterns.doubleBottom?.confirmed : !!patterns.doubleTop?.confirmed)
      if (bull && patterns.doubleBottom?.isBigW) {
        add('Big W detected', true)
      }
      if (bull && patterns.doubleBottom?.isAdamAdam) {
        add('Adam & Adam detected', true)
      }
      if (bull && patterns.doubleBottom?.isAdamEve) {
        add('Adam & Eve detected', true)
      }
      if (bull && patterns.doubleBottom?.isEveAdam) {
        add('Eve & Adam detected', true)
      }
      if (bull && patterns.doubleBottom?.isEveEve) {
        add('Eve & Eve detected', true)
      }
      if (!bull && patterns.doubleTop?.isBigM)        add('Big M detected', true)
      if (!bull && patterns.doubleTop?.isAdamEveTop)  add('Adam & Eve Top detected', true)
      if (!bull && patterns.doubleTop?.isEveAdamTop)  add('Eve & Adam Top detected', true)
      if (!bull && patterns.doubleTop?.isAdamAdamTop) add('Adam & Adam Top detected', true)
      if (!bull && patterns.doubleTop?.isEveEveTop)   add('Eve & Eve Top detected', true)
    }
    if (hsPatterns?.headAndShoulders && !bull) add('H&S pattern detected',   true)
    if (hsPatterns?.inverseHAndS     && bull)  add('Inv H&S detected',       true)
    if (contPatterns?.bullFlag       && bull)  add('Bull flag detected',      true)
    if (contPatterns?.bearFlag       && !bull) add('Bear flag detected',      true)
    if (rsScore) {
      add('RS vs SPY',   bull ? ['BULL','STRONG BULL'].includes(rsScore.signal) : ['BEAR','STRONG BEAR'].includes(rsScore.signal))
      add('RS Strong',   bull ? rsScore.signal === 'STRONG BULL' : rsScore.signal === 'STRONG BEAR')
    }
    if (volumeSpike) {
      add('Volume spike', volumeSpike.spike)
    }

    const passing = checks.filter(c => c.pass).length
    const total   = checks.length
    const pct     = total > 0 ? passing / total : 0

    let grade, color, bg, border
    if      (pct >= 0.80) { grade = 'A+'; color = '#10b981'; bg = '#011c10'; border = '#065f46' }
    else if (pct >= 0.65) { grade = 'A';  color = '#34d399'; bg = '#011c10'; border = '#047857' }
    else if (pct >= 0.50) { grade = 'B';  color = '#f59e0b'; bg = '#1a1000'; border = '#4d3000' }
    else                  { grade = 'C';  color = '#6b7280'; bg = '#0f1623'; border = '#1e2d45' }

    return { grade, color, bg, border, passing, total, pct: Math.round(pct * 100), checks }
  })()

  // ── Trade score (0-100) — must be after setupGrade ───────────────────────
  const tradeScore = calcTradeScore({
    confluenceResult, setupGrade, ivData, adxSignal, sectorRS, insiderData,
    rsiSignal, weeklyAlign, maStack, volumeSpike, shortInterest, wyckoff: wyckoffData,
  })

  // ── 15M swing targets anchored to the 30-min Opening Range (TradeBrief / StockTradePlan) ──
  const swingTargets = useMemo(() => {
    if (!orbRetest?.orHigh || !orbRetest?.orLow || !fifteenMBars) return []
    // Use actual ORB break direction first; fall back to confluence direction
    const dir = orbRetest?.breakDir ?? (tradeScore?.direction === 'CALL' ? 'bull' : 'bear')
    const { highs: h15, lows: l15, closes: c15 } = fifteenMBars
    let atr15 = 0
    if (h15?.length >= 15 && c15?.length >= 15) {
      for (let i = h15.length - 13; i < h15.length; i++) {
        atr15 += Math.max(
          h15[i] - l15[i],
          Math.abs(h15[i] - c15[i - 1]),
          Math.abs(l15[i] - c15[i - 1])
        )
      }
      atr15 /= 13
    }
    return calc15MSwingTargets(fifteenMBars, orbRetest.orHigh, orbRetest.orLow, dir, atr15)
  }, [orbRetest, fifteenMBars, tradeScore?.direction])

  // ── Timeframe-native chart targets — powers the PriceChart T1–T5 lines ──────
  // Intraday chart bars with the extended sessions the user switched on (null = regular hours only)
  const sessionBars = useMemo(() => {
    if (!pmBars || (!showPreMarket && !showAfterHours)) return null
    const f = b => (b ? filterExtended(b, { pre: showPreMarket, post: showAfterHours }) : null)
    return { '1h': f(pmBars['1h']), '15m': f(pmBars['15m']), '5m': f(pmBars['5m']) }
  }, [pmBars, showPreMarket, showAfterHours])

  const chartTargets = useMemo(() => {
    // Direction: intraday uses actual ORB break dir; higher TFs use confluence
    const dir = (() => {
      if (chartTf === '15M' || chartTf === '5M') {
        if (orbRetest?.breakDir) return orbRetest.breakDir
      }
      if (tradeScore?.direction === 'CALL') return 'bull'
      if (tradeScore?.direction === 'PUT')  return 'bear'
      return null
    })()
    if (!dir) return []

    // Mirror chartBarsMap: use pre-market bars when active
    const bars = (() => {
      if (chartTf === '1H'  && sessionBars?.['1h']?.closes?.length)  return sessionBars['1h']
      if (chartTf === '15M' && sessionBars?.['15m']?.closes?.length) return sessionBars['15m']
      if (chartTf === '5M'  && sessionBars?.['5m']?.closes?.length)  return sessionBars['5m']
      const base = {
        W: weeklyBars, D: dailyBars, '4H': fourHBars,
        '1H': oneHBars, '15M': fifteenMBars, '5M': fiveMBars,
      }
      return base[chartTf] ?? null
    })()
    if (!bars) return []

    const { highs: hh, lows: ll, closes: cc } = bars
    const n = hh?.length ?? 0
    if (!n || !cc) return []

    const currentPrice = cc[n - 1]
    let atr = 0
    if (n >= 16 && ll) {
      for (let i = n - 14; i < n; i++) {
        atr += Math.max(hh[i] - ll[i], Math.abs(hh[i] - cc[i - 1]), Math.abs(ll[i] - cc[i - 1]))
      }
      atr /= 14
    }

    return calcTimeframeTargets(bars, dir, currentPrice, chartTf, orbRetest?.orHigh, orbRetest?.orLow, atr)
  }, [chartTf, weeklyBars, dailyBars, fourHBars, oneHBars, fifteenMBars, fiveMBars,
      orbRetest, tradeScore?.direction, sessionBars])

  // ── Active chart bars for the current TF (mirrors chartBarsMap logic in render) ──
  const chartBars = useMemo(() => {
    const m = {
      W: weeklyBars, D: dailyBars, '4H': fourHBars,
      '1H':  sessionBars?.['1h']?.closes?.length  ? sessionBars['1h']  : oneHBars,
      '15M': sessionBars?.['15m']?.closes?.length ? sessionBars['15m'] : fifteenMBars,
      '5M':  sessionBars?.['5m']?.closes?.length  ? sessionBars['5m']  : fiveMBars,
    }
    return m[chartTf] ?? dailyBars
  }, [chartTf, weeklyBars, dailyBars, fourHBars, oneHBars, fifteenMBars, fiveMBars, sessionBars])

  // ── Volume profile for the ACTIVE timeframe (F) ────────────────────────────
  // Previously fixed to daily; now it matches whatever chart you're viewing.
  // Lookback scales so intraday profiles still span multiple sessions.
  const volumeProfile = useMemo(() => {
    if (!chartBars?.highs?.length) return null
    const lookback = VP_LOOKBACK[chartTf] ?? 60
    return calcVolumeProfile(chartBars.highs, chartBars.lows, chartBars.closes, chartBars.volumes, { lookback })
  }, [chartBars, chartTf])

  // ── R:R Planner auto-fill suggestions from the app's computed levels (D) ───
  const rrSuggestions = useMemo(() => {
    const cb = chartBars
    if (!cb?.closes?.length) return null
    const n = cb.closes.length
    const price = cb.closes[n - 1]
    if (!price) return null
    // ATR(14) on the active timeframe
    let atr = 0, cnt = 0
    for (let i = Math.max(1, n - 14); i < n; i++) {
      atr += Math.max(cb.highs[i] - cb.lows[i], Math.abs(cb.highs[i] - cb.closes[i - 1]), Math.abs(cb.lows[i] - cb.closes[i - 1]))
      cnt++
    }
    atr = cnt ? atr / cnt : 0
    if (atr <= 0) return null
    const long = tradeScore?.direction !== 'PUT'   // default long/CALL
    const stop = long ? price - 1.5 * atr : price + 1.5 * atr
    // Targets: prefer the app's chart targets in the trade direction, else 2R / 3R off ATR
    const beyond = (chartTargets || [])
      .filter(t => long ? t > price : t < price)
      .sort((a, b) => long ? a - b : b - a)
    const t1 = beyond[0] ?? (long ? price + 3 * atr : price - 3 * atr)
    const t2 = beyond[1] ?? (long ? price + 4.5 * atr : price - 4.5 * atr)
    return {
      entry:   +price.toFixed(2),
      stop:    +stop.toFixed(2),
      target1: +t1.toFixed(2),
      target2: +t2.toFixed(2),
      source:  beyond.length ? 'chart targets · 1.5× ATR stop' : '1.5× ATR stop · 2R / 3R targets',
    }
  }, [chartBars, chartTargets, tradeScore?.direction])

  // Align comparison bars to the main chart's timestamp grid
  const compareAligned = useMemo(() => {
    const bars = compareBarsByTf[chartTf]
    if (!bars?.timestamps?.length || !chartBars?.timestamps?.length) return null
    const isIntraday = !['D', 'W'].includes(chartTf)
    const fmt = new Intl.DateTimeFormat('en-US', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      ...(isIntraday ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
      timeZone: 'America/New_York',
    })
    const cmpMap = {}
    bars.timestamps.forEach((ts, i) => {
      if (bars.closes[i] != null) cmpMap[fmt.format(new Date(ts * 1000))] = bars.closes[i]
    })
    return chartBars.timestamps.map(ts => cmpMap[fmt.format(new Date(ts * 1000))] ?? null)
  }, [compareBarsByTf, chartTf, chartBars])

  // ── Day Type from Initial Balance (5M chart first 30 min) ───────────────────
  const dayType = useMemo(() => calcDayType(fiveMBars), [fiveMBars])

  // Re-fetch comparison bars when the chart TF switches while a compare symbol is active
  useEffect(() => {
    if (!compareSymbol || compareBarsByTf[chartTf]) return
    const [iv, rv] = CMP_CFG[chartTf] ?? CMP_CFG.D
    setCompareLoading(true)
    fetchSingleBarset(compareSymbol, iv, rv).then(bars => {
      if (bars) setCompareBarsByTf(prev => ({ ...prev, [chartTf]: bars }))
      setCompareLoading(false)
    })
  }, [chartTf, compareSymbol]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch SPY daily closes for RS line — fires when dailyBars loads for a non-SPY ticker
  useEffect(() => {
    if (!dailyBars?.timestamps?.length || ticker === 'SPY' || ticker === 'SPXL' || ticker === 'SPXS') {
      setSpyDailyBars(null)
      return
    }
    let cancelled = false
    async function fetchSPY() {
      try {
        const r = await fetch('/yf-api/v8/finance/chart/SPY?range=1y&interval=1d&includePrePost=false')
        if (!r.ok) return
        const j = await r.json()
        const res = j?.chart?.result?.[0]
        if (!res) return
        const ts  = res.timestamp ?? []
        const q   = res.indicators?.quote?.[0] ?? {}
        const closes = q.close ?? []
        if (!cancelled) setSpyDailyBars({ timestamps: ts, closes })
      } catch {}
    }
    fetchSPY()
    return () => { cancelled = true }
  }, [dailyBars, ticker])

  const tfAlignment = useMemo(() => {
    const computeAlign = (bars) => {
      if (!bars?.closes?.length || bars.closes.length < 10) return null
      const w = getEmaWarmup(bars.closes)               // full-history EMA accuracy
      const c = w.length ? w.concat(bars.closes) : bars.closes
      const emaLast = (n) => {
        if (c.length < n) return null
        const k = 2 / (n + 1)
        let e = c.slice(0, n).reduce((a, b) => a + b, 0) / n
        for (let i = n; i < c.length; i++) e = c[i] * k + e * (1 - k)
        return e
      }
      const e5 = emaLast(FAST_EMA), e15 = emaLast(15), e30 = emaLast(30)
      const e65 = emaLast(65), e200 = emaLast(200)
      let score = 0
      if (e5  != null && e15  != null && e5  > e15)  score++
      if (e15 != null && e30  != null && e15 > e30)  score++
      if (e30 != null && e65  != null && e30 > e65)  score++
      if (e65 != null && e200 != null && e65 > e200) score++
      return {
        score,
        label: score >= 3 ? 'BULL' : score <= 1 ? 'BEAR' : 'NEUT',
        col:   score >= 3 ? '#10b981' : score <= 1 ? '#ef4444' : '#60a5fa',
        bg:    score >= 3 ? '#0c1e12' : score <= 1 ? '#1e0a0a' : '#0a1422',
      }
    }
    return {
      W:    computeAlign(weeklyBars),
      D:    computeAlign(dailyBars),
      '4H': computeAlign(fourHBars),
      '1H': computeAlign(oneHBars),
      '15M': computeAlign(fifteenMBars),
    }
  }, [weeklyBars, dailyBars, fourHBars, oneHBars, fifteenMBars])

  // ── Master Signal Resolver — single source of truth for direction ─────────
  // Must be after tfAlignment (uses it) and sigmaResult (uses it).
  const masterSignal = useMemo(() => {
    const cfSig   = confluenceResult?.signal
    const swSig   = swingResult?.signal
    const swConf  = swingResult?.confirmed ?? false
    const vix     = vixData?.current ?? null
    const ivRank  = ivData?.ivRank ?? null
    const wyPhase = wyckoffData?.phase ?? null

    const conflicts = []
    let direction = null
    let blocked = false
    let blockReason = null

    if (cfSig === 'CALL' || cfSig === 'PUT') {
      direction = cfSig
      if ((cfSig === 'CALL' && swSig === 'EXIT') || (cfSig === 'PUT' && swSig === 'LONG')) {
        blocked = true
        blockReason = `${cfSig} signal conflicts with 4H timing — wait for alignment`
        direction = null
        conflicts.push(`Confluence says ${cfSig} but 4H timing says ${swSig === 'LONG' ? 'LONG' : 'EXIT'} — do not trade`)
      }
      if (!blocked && swSig === 'NEUTRAL') {
        conflicts.push(`4H timing is NEUTRAL — ${cfSig} direction valid but no confirmed entry trigger yet`)
      }
    }

    if (!blocked && direction === 'CALL' && vix != null && vix > 28) {
      const weeklyBD  = confluenceResult?.breakdown?.find(b => b.id === 'weekly')
      const weeklyNet = weeklyBD ? weeklyBD.bull - weeklyBD.bear : 0
      if (weeklyNet < 0) {
        blocked = true
        blockReason = `VIX ${vix.toFixed(0)} with bearish weekly — market risk too high for calls`
        direction = null
        conflicts.push(`VIX ${vix.toFixed(0)} blocks CALL — weekly breadth is bearish`)
      }
    }

    const bearPhases = ['distribution', 'markdown', 'redistribution', 'utad']
    const bullPhases = ['accumulation', 'markup', 'reaccumulation', 'spring']
    const wyckoffConflict = (() => {
      if (!wyPhase || !direction) return false
      const wp = wyPhase.toLowerCase()
      if (direction === 'CALL' && bearPhases.some(p => wp.includes(p))) {
        conflicts.push(`Wyckoff phase (${wyPhase}) signals distribution — conflicts with CALL`)
        return true
      }
      if (direction === 'PUT' && bullPhases.some(p => wp.includes(p))) {
        conflicts.push(`Wyckoff phase (${wyPhase}) signals accumulation — conflicts with PUT`)
        return true
      }
      return false
    })()

    const tfScore = (() => {
      if (!tfAlignment || !direction) return 0
      const isBull = direction === 'CALL'
      return ['W', 'D', '4H', '1H'].filter(tf => {
        const a = tfAlignment[tf]
        return a != null && (isBull ? a.label === 'BULL' : a.label === 'BEAR')
      }).length
    })()

    if (direction && tfScore < 2) {
      conflicts.push(`Only ${tfScore}/4 timeframes aligned with ${direction} direction`)
    }

    const rawConf = Math.abs(confluenceResult?.confluence ?? 0)
    let confidence = Math.round(rawConf * 60)
    if (swSig === 'LONG' && direction === 'CALL') confidence += 15
    if (swSig === 'EXIT' && direction === 'PUT')  confidence += 15
    if (swConf) confidence += 5
    confidence += tfScore * 5
    if (!wyckoffConflict && wyPhase) confidence += 5
    if (vix != null && vix < 18) confidence += 5
    if (vix != null && vix > 25) confidence -= 10
    if (ivRank != null && ivRank > 70) confidence -= 5
    if (swSig === 'NEUTRAL') confidence -= 10
    confidence = Math.max(0, Math.min(100, confidence))

    const regime = (() => {
      const bull = confluenceResult?.totalBull ?? 0
      const bear = confluenceResult?.totalBear ?? 0
      if (bull > bear + 2) return 'bull'
      if (bear > bull + 2) return 'bear'
      return 'neutral'
    })()

    return {
      direction, confidence, blocked, blockReason, conflicts, regime,
      sigma:       sigmaResult.sigma,
      sigmaSource: sigmaResult.source,
      sigmaLabel:  sigmaResult.label,
      tfScore, wyckoffConflict,
      neutralSwing: swSig === 'NEUTRAL',
    }
  }, [confluenceResult, swingResult, vixData, ivData, wyckoffData, tfAlignment, sigmaResult])

  // ── CALL/PUT alerts — ENTRY / WATCH / CANCELLED ──────────────────────────────
  // Only ENTRY says "BUY": all 3 gates on CLOSED bars, master signal agrees, not extended,
  // earnings clear, options exist, fresh data, market open — and still true on 2
  // consecutive refreshes. 30-minute cooldown; alerts expire. See utils/alertEngine.js.
  useEffect(() => {
    if (!liveLoaded || !ticker) {
      entryStreakRef.current  = { key: null, count: 0, lastRefresh: null }
      cancelStreakRef.current = { count: 0, lastRefresh: null }
      activeEntryRef.current  = null
      return
    }
    const now         = Date.now()
    const refreshMs   = lastUpdated?.getTime() ?? null
    const sessionOpen = getMarketSession().session === 'open'
    const freshness   = dataFreshness({
      lastUpdatedMs: refreshMs,
      lastBarMs: fiveMBars?.timestamps?.length ? fiveMBars.timestamps[fiveMBars.timestamps.length - 1] * 1000 : null,
      sessionOpen, now,
    })
    const earningsDays = earningsDate ? Math.round((earningsDate.getTime() - now) / 86400000) : null
    const ev = evaluateAlert({
      confluenceSignal: confluenceResult.signal,
      master:           masterSignal,
      weeklySignal:     weeklyAlign?.signal ?? null,
      dailyGate:        confluenceResult.dailyGate,
      adx:              adxSignal,
      fourHBars,
      orbSignal:        orbRetest?.signal ?? null,
      orbBreakDir:      orbRetest?.breakDir ?? null,
      earningsDays,
      chainLoaded:      chainFetchDone,
      optionsEmpty:     !!optionsChain?.empty,
      freshness, sessionOpen,
    })

    // A live ENTRY belongs to one ticker; drop it on ticker change or once it expires
    if (activeEntryRef.current && (activeEntryRef.current.ticker !== ticker || now > activeEntryRef.current.expires)) {
      activeEntryRef.current = null
    }

    // Count consecutive REFRESHES (not re-renders) that agree on ENTRY
    const streakKey = ev.level === 'ENTRY' ? `${ticker}|${ev.direction}` : null
    const st = entryStreakRef.current
    if (streakKey !== st.key) entryStreakRef.current = { key: streakKey, count: streakKey ? 1 : 0, lastRefresh: refreshMs }
    else if (streakKey && refreshMs !== st.lastRefresh) entryStreakRef.current = { key: streakKey, count: st.count + 1, lastRefresh: refreshMs }

    const isCall = ev.direction === 'CALL'
    if (ev.level === 'ENTRY' && entryStreakRef.current.count >= ALERT_RULES.confirmRefreshes) {
      const key = `${ticker}|ENTRY|${ev.direction}`
      if (activeEntryRef.current?.dir !== ev.direction && !inCooldown(key, now)) {
        markCooldown(key, now)
        const trigger = ev.checks.find(c => c.id === 'gate3')?.detail ?? ''
        const ext     = ev.checks.find(c => c.id === 'extended')?.detail ?? ''
        const exp     = expiresAt('ENTRY', now)
        const a = pushAlert({
          title:     `${ticker} — ${isCall ? 'BUY CALLS' : 'BUY PUTS'}`,
          body:      `All 3 gates passed · ${trigger} · ${ext}`,
          type:      'signal', level: 'ENTRY', ticker, notify: notifEnabled,
          direction: ev.direction,
          score:     masterSignal?.confidence ?? null,
          bull:      confluenceResult.totalBull ?? 0,
          bear:      confluenceResult.totalBear ?? 0,
          expiresAt: exp,
        })
        playTone(isCall ? 'call' : 'put')
        recordSignal({                                // Signal Scoreboard — graded automatically later
          ticker, kind: 'ENTRY', direction: ev.direction,
          price: fiveMBars?.closes?.[fiveMBars.closes.length - 1] ?? null,
          atr: atr14(fourHBars), t1: swingTargets?.[0] ?? null,
          confidence: masterSignal?.confidence ?? null, grade: setupGrade?.grade ?? null, now,
        })
        activeEntryRef.current  = { ticker, dir: ev.direction, id: a.id, expires: exp }
        cancelStreakRef.current = { count: 0, lastRefresh: null }
      }
    } else if (ev.level === 'WATCH' && !activeEntryRef.current) {
      const key = `${ticker}|WATCH|${ev.direction}`
      if (!inCooldown(key, now)) {
        markCooldown(key, now)
        const waiting = ev.failed.map(c => c.label.replace(/^Gate \d · /, '')).join(', ')
        pushAlert({                                   // quiet: no sound, never worded as a buy
          title:     `${ticker} — ${ev.direction} SETUP FORMING`,
          body:      `Not an entry yet · waiting on: ${waiting}`,
          type:      'watch', level: 'WATCH', ticker, notify: false,
          direction: ev.direction,
          expiresAt: expiresAt('WATCH', now),
        })
      }
    }

    // CANCELLED — the live ENTRY's setup broke (direction lost, master blocked, or the
    // closed-bar trigger failed) on 2 consecutive fresh refreshes
    const act = activeEntryRef.current
    if (act && act.ticker === ticker && freshness.fresh) {
      const pass   = id => ev.checks.find(c => c.id === id)?.pass === true
      const broken = ev.direction !== act.dir || !pass('master') || !pass('gate3')
      const cs = cancelStreakRef.current
      if (!broken) cancelStreakRef.current = { count: 0, lastRefresh: null }
      else if (refreshMs !== cs.lastRefresh) cancelStreakRef.current = { count: cs.count + 1, lastRefresh: refreshMs }
      if (broken && cancelStreakRef.current.count >= ALERT_RULES.confirmRefreshes) {
        const why = ev.direction !== act.dir ? `signal is now ${ev.direction ?? confluenceResult.signal}`
          : !pass('master') ? (ev.checks.find(c => c.id === 'master')?.detail ?? 'master signal blocked')
          : 'entry trigger lost'
        expireAlert(act.id)
        pushAlert({
          title:     `${ticker} — ${act.dir} CANCELLED`,
          body:      `Earlier ${act.dir === 'CALL' ? 'BUY CALLS' : 'BUY PUTS'} alert no longer valid · ${why}`,
          type:      'cancel', level: 'CANCELLED', ticker, notify: notifEnabled,
          direction: act.dir,
          expiresAt: expiresAt('CANCELLED', now),
        })
        activeEntryRef.current  = null
        cancelStreakRef.current = { count: 0, lastRefresh: null }
      }
    }
  }, [liveLoaded, ticker, lastUpdated, masterSignal, confluenceResult.signal, confluenceResult.dailyGate,
      confluenceResult.totalBull, confluenceResult.totalBear, weeklyAlign, adxSignal, fourHBars, orbRetest,
      earningsDate, chainFetchDone, optionsChain, fiveMBars, notifEnabled, swingTargets, setupGrade?.grade])

  // ── Shared inputs for the data health light and the Simple View ──────────────
  const healthProps = useMemo(() => ({
    sessionOpen:   getMarketSession().session === 'open',
    lastUpdatedMs: lastUpdated?.getTime() ?? null,
    tfBars:        { W: weeklyBars, D: dailyBars, '4H': fourHBars, '1H': oneHBars, '15M': fifteenMBars, '5M': fiveMBars },
    livePrice:     currentPrice,
    vixData, breadthData, optionsChain, chainFetchDone, earningsDate,
  }), [lastUpdated, weeklyBars, dailyBars, fourHBars, oneHBars, fifteenMBars, fiveMBars, currentPrice,
      vixData, breadthData, optionsChain, chainFetchDone, earningsDate])

  // ── Major buy / sell zones (W / D / 4H / 1H), drawn on every timeframe ──────────
  // Zone 1 / Zone 2 above price (SELL) and below price (BUY). Live quote, unless it disagrees
  // with the daily bars by > 5% (a stale quote from the previous ticker while switching).
  const zoneMap = useMemo(() => {
    const dc = dailyBars?.closes?.filter(v => v != null)
    const lastD = dc?.length ? dc[dc.length - 1] : null
    const px = currentPrice != null && lastD != null && Math.abs(currentPrice - lastD) / lastD < 0.05 ? currentPrice : lastD
    return buildZoneMap({ W: weeklyBars, D: dailyBars, '4H': fourHBars, '1H': oneHBars }, px)
  }, [weeklyBars, dailyBars, fourHBars, oneHBars, currentPrice])

  // Zone hit alert — once per zone per day, on fresh data in the regular session.
  // A zone stays watched after it stops being Zone 1/2 until it is gone from the map,
  // so a fast move (or a gap) straight through it still alerts.
  useEffect(() => {
    const watch = zoneWatchRef.current
    if (!zoneMap || !liveLoaded || !ticker) return
    if (watch.ticker !== ticker) { watch.ticker = ticker; watch.zones = new Map() }
    const px = zoneMap.price
    if (watch.zones.size && healthProps.sessionOpen) {
      const fresh = dataFreshness({
        lastUpdatedMs: healthProps.lastUpdatedMs,
        lastBarMs: fiveMBars?.timestamps?.length ? fiveMBars.timestamps[fiveMBars.timestamps.length - 1] * 1000 : null,
        sessionOpen: true,
      }).fresh
      if (fresh) {
        for (const z of zonesHit([...watch.zones.values()], px)) {
          if (!takeNewToday([`${ticker}|ZONE|${z.id}`]).length) continue
          const sell = z.kind === 'sell'
          playTone('price')
          pushAlert({
            title:  `${ticker} — HIT ${z.label}`,
            body:   `Price $${px.toFixed(2)} reached the ${sell ? 'sell' : 'buy'} zone $${z.bot.toFixed(2)}–${z.top.toFixed(2)} (${tfTag(z)}). `
                  + (sell ? 'Sellers stepped in here before — take profit on calls / watch for a rejection.'
                          : 'Buyers stepped in here before — take profit on puts / watch for a bounce.'),
            type:   'price', ticker, notify: notifEnabled,
            expiresAt: expiresAt('ZONE'),
          })
        }
      }
    }
    // Watch the current Zone 1 / Zone 2 targets; drop zones that left the map (broken)
    const live = new Set(zoneMap.all.map(z => z.id))
    for (const id of [...watch.zones.keys()]) if (!live.has(id)) watch.zones.delete(id)
    for (const z of [...zoneMap.up, ...zoneMap.down]) watch.zones.set(z.id, { ...z, label: zoneLabel(z) })
  }, [zoneMap, liveLoaded, ticker, healthProps.sessionOpen, healthProps.lastUpdatedMs, fiveMBars, notifEnabled])

  // Same entry checks as the BUY CALLS / BUY PUTS alert, for the Simple View's GO / WAIT
  const simpleAlertEval = useMemo(() => {
    if (!liveLoaded || !ticker) return null
    const now = Date.now()
    const sessionOpen = healthProps.sessionOpen
    return evaluateAlert({
      confluenceSignal: confluenceResult.signal,
      master:           masterSignal,
      weeklySignal:     weeklyAlign?.signal ?? null,
      dailyGate:        confluenceResult.dailyGate,
      adx:              adxSignal,
      fourHBars,
      orbSignal:        orbRetest?.signal ?? null,
      orbBreakDir:      orbRetest?.breakDir ?? null,
      earningsDays:     earningsDate ? Math.round((earningsDate.getTime() - now) / 86400000) : null,
      chainLoaded:      chainFetchDone,
      optionsEmpty:     !!optionsChain?.empty,
      freshness: dataFreshness({
        lastUpdatedMs: healthProps.lastUpdatedMs,
        lastBarMs: fiveMBars?.timestamps?.length ? fiveMBars.timestamps[fiveMBars.timestamps.length - 1] * 1000 : null,
        sessionOpen, now,
      }),
      sessionOpen,
    })
  }, [liveLoaded, ticker, healthProps, confluenceResult.signal, confluenceResult.dailyGate, masterSignal, weeklyAlign,
      adxSignal, fourHBars, orbRetest, earningsDate, chainFetchDone, optionsChain, fiveMBars])

  // ── Signal Scoreboard — record the day's CALL / PUT verdict for this ticker ──
  // Once per ticker + direction per ET day, only in the regular session on fresh data,
  // and only when the master signal is not blocked. Graded later on real bars.
  useEffect(() => {
    if (!liveLoaded || !ticker) return
    const dir = masterSignal?.direction
    if ((dir !== 'CALL' && dir !== 'PUT') || masterSignal?.blocked) return
    if (getMarketSession().session !== 'open') return
    const lastBarMs = fiveMBars?.timestamps?.length ? fiveMBars.timestamps[fiveMBars.timestamps.length - 1] * 1000 : null
    if (!dataFreshness({ lastUpdatedMs: lastUpdated?.getTime() ?? null, lastBarMs, sessionOpen: true }).fresh) return
    recordSignal({
      ticker, kind: 'VERDICT', direction: dir,
      price: fiveMBars?.closes?.[fiveMBars.closes.length - 1] ?? null,
      atr: atr14(fourHBars), t1: swingTargets?.[0] ?? null,
      confidence: masterSignal?.confidence ?? null, grade: setupGrade?.grade ?? null,
    })
  }, [liveLoaded, ticker, lastUpdated, masterSignal, fiveMBars, fourHBars, swingTargets, setupGrade?.grade])

  const tickerGapClass = useMemo(() =>
    gapResults.find(r => r.ticker === ticker)?.gapClass ?? null,
    [gapResults, ticker]
  )

  // Yesterday's close for % calculations.
  // Priority order:
  //   1. Phase 2 live quote: S - regularMarketChange. Split-adjusted, matches all major platforms.
  //   2. Phase 1 chart meta: regularMarketPreviousClose (official but unadjusted for same-day splits).
  //   3. Bar-derived fallback from the daily OHLCV array.
  const prevDayCloseValue = (() => {
    if (!dailyBars?.closes?.length || !dailyBars?.timestamps?.length) return null
    // Phase 2 wins — split-adjusted and authoritative
    if (optionsChain?.quotePrevClose != null) return optionsChain.quotePrevClose
    // Phase 1 chart meta
    if (dailyBars.prevClose != null) return dailyBars.prevClose
    // Bar-derived fallback: during the regular session the last bar is today's in-progress bar,
    // so [length-2] = yesterday's close. Pre-market: no today bar yet, use [length-1].
    const lastDailyTs   = dailyBars.timestamps[dailyBars.timestamps.length - 1]
    const lastDailyDate = new Date(lastDailyTs * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
    const todayDate     = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York' })
    return lastDailyDate === todayDate
      ? (dailyBars.closes.length >= 2 ? dailyBars.closes[dailyBars.closes.length - 2] : null)
      : dailyBars.closes[dailyBars.closes.length - 1]
  })()

  return (
    <div className="app">
      <GlobalTooltip />

      {/* Smart alert toasts — fixed bottom-right, blinking on trigger */}
      <SmartAlertToast
        onLoadTicker={t => { handleLoadTicker(t); setActiveTab('analyze'); setAnalyzeView('brief') }}
      />

      {/* Settings backdrop — closes popover on outside click */}
      {showSettings && (
        <div className="settings-backdrop" onClick={() => setShowSettings(false)} />
      )}

      {/* Onboarding modal — auto-shows on first visit, re-openable */}
      {showOnboarding && (
        <OnboardingModal onClose={() => {
          localStorage.setItem('tda_onboarded', '1')
          setShowOnboarding(false)
        }} />
      )}

      {/* Method Guide modal */}
      {showGuideModal && (
        <div className="guide-modal-overlay" onClick={() => setShowGuideModal(false)}>
          <div className="guide-modal" onClick={e => e.stopPropagation()}>
            <button className="guide-modal-close" onClick={() => setShowGuideModal(false)}>✕</button>
            <MethodGuide />
          </div>
        </div>
      )}

      <header className="app-header">
        <div className="app-header-left">
          <div className="app-title">Top-Down Analyzer</div>
          {ticker && liveLoaded
            ? <div className="app-ticker-display">
                {ticker}
                {tradeScore?.score > 0 && (
                  <span className="app-score-pill"
                    data-tip="Trade Score (0–100): weighted composite of confluence, weekly alignment, RSI, ADX, MA stack, setup grade, IV conditions, volume, sector RS, insider flow, and squeeze risk. ≥78 = Strong · ≥60 = Confirmed · ≥42 = Developing · ≥20 = Weak."
                    style={{ color: tradeScore.color, background: tradeScore.bg, border: `1px solid ${tradeScore.border}` }}>
                    {tradeScore.score}
                  </span>
                )}
                <LivePriceTicker
                  currentPrice={currentPrice}
                  prevDayClose={prevDayCloseValue}
                  changePct={quoteChangePct}
                />
                {dataAge != null && (
                  <span
                    className={`data-age-pill${dataAge > 300 ? ' data-age-stale' : ''}`}
                    title={`Data last updated at ${lastUpdated?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
                  >
                    {dataAge < 60
                      ? `${dataAge}s ago`
                      : dataAge < 3600
                        ? `${Math.round(dataAge / 60)}m ago`
                        : `${Math.round(dataAge / 3600)}h ago`}
                  </span>
                )}
                <DataHealthLight {...healthProps} />
              </div>
            : <div className="app-subtitle">Stock &amp; Options Signal Confluence</div>
          }
        </div>

        <div className="app-header-right">
          <div className="ticker-group">
            <input
              ref={tickerInputRef}
              className="ticker-input"
              type="text"
              placeholder="TICKER"
              maxLength={6}
              value={ticker}
              onChange={e => {
                setTicker(e.target.value.toUpperCase())
                setLiveLoaded(false); setLastUpdated(null); setIvData(null)
                setRsiSignal(null); setFibLevels(null); setAdxSignal(null)
                setMaStack(null); setPatterns(null); setVwapSignal(null)
                setRsScore(null); setVolumeSpike(null); setVixData(null)
                setOrbRetest(null); setWeeklyAlign(null); setHsPatterns(null)
                setContPatterns(null); setCurrentPrice(null); setQuoteChangePct(null); setSectorRS(null)
                setHistoricalVol(null)
              }}
              onKeyDown={handleTickerKeyDown}
              spellCheck={false}
            />
            {liveLoaded && <span className="live-badge">LIVE</span>}
          </div>

          <button
            className={`fetch-btn${isLoading ? ' loading' : ''}`}
            onClick={handleFetch}
            disabled={isLoading || !ticker.trim()}
          >
            {isLoading
              ? <span className="fetch-spinner" />
              : countdown != null
                ? `↻ ${countdown}s`
                : liveLoaded ? '↻ Reload' : 'Load'}
          </button>

          {isEnriching && !isLoading && (
            <span className="enriching-pill" title="Loading options chain & IV data...">
              <span className="fetch-spinner" style={{ width: 10, height: 10, borderWidth: 1.5 }} />
              IV
            </span>
          )}

          <AlertCenter onLoadTicker={handleLoadTicker} />

          <div className="settings-wrap">
            <button
              className={`gear-btn${showSettings ? ' active' : ''}`}
              onClick={() => setShowSettings(v => !v)}
              title="Settings"
            >⚙</button>

            {showSettings && (
              <div className="settings-popover">
                <div className="settings-row">
                  <span className="settings-lbl">AUTO</span>
                  <div className="arf-pills">
                    {[[0,'Off'],[10,'10s'],[15,'15s'],[30,'30s'],[60,'1m'],[120,'2m']].map(([s, label]) => (
                      <button
                        key={s}
                        className={`arf-pill${!smartRefresh && autoInterval === s ? ' active' : ''}`}
                        onClick={() => { setSmartRefresh(false); setAutoInterval(s) }}
                      >{label}</button>
                    ))}
                    <button
                      className={`arf-pill${smartRefresh ? ' active' : ''}`}
                      onClick={() => setSmartRefresh(v => !v)}
                      title="Smart: 10s during market hours, 30s pre-market, 60s after hours, 5m when closed"
                    >Smart</button>
                  </div>
                </div>
                {smartRefresh && (
                  <div className="settings-smart-note">
                    Smart: {getMarketStatus() === 'open' ? '10s (market open)' : getMarketStatus() === 'pre' ? '30s (pre-market)' : getMarketStatus() === 'after' ? '60s (after hours)' : '5m (market closed)'}
                  </div>
                )}
                <div className="settings-row">
                  <span className="settings-lbl">SOUND</span>
                  <button
                    className={`arf-pill${alertsOn ? ' active' : ''}`}
                    onClick={() => setAlertsOn(v => { setSoundEnabled(!v); return !v })}
                    title="Sound alert when CALL/PUT fires, ORB breaks, or price crosses VWAP in the ORB"
                  >{alertsOn ? 'On' : 'Off'}</button>
                </div>
                <div className="settings-row">
                  <span className="settings-lbl">BROWSER</span>
                  <button
                    className={`arf-pill${notifEnabled ? ' active' : ''}`}
                    onClick={async () => {
                      if (!notifEnabled) {
                        const granted = await requestNotifPermission()
                        if (granted) setNotifEnabled(true)
                        else alert('Browser notifications were denied. Enable them in your browser settings and try again.')
                      } else {
                        setNotifEnabled(false)
                      }
                    }}
                    title="Browser push notification when signal flips, ORB breaks, or price crosses VWAP in the ORB — works while tab is open"
                  >{notifEnabled ? 'Alerts On' : 'Alerts Off'}</button>
                </div>

                {lastUpdated && (
                  <div className="settings-ts">
                    {getMarketStatus() === 'open' ? '🟢' : getMarketStatus() === 'pre' ? '🟡' : getMarketStatus() === 'after' ? '🟠' : '⚫'}&nbsp;
                    Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    {dataAge != null && dataAge > 300 && (
                      <span style={{ color: '#ef4444', marginLeft: 6 }}>— DATA STALE</span>
                    )}
                  </div>
                )}
                <button
                  className="settings-reset-btn"
                  onClick={() => { handleReset(); setShowSettings(false) }}
                >Reset All</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <MarketPulse breadthData={breadthData} vixData={breadthData?.vix ?? vixData} />
      <StandDownBanner breadthData={breadthData} vixData={vixData} />
      <DailyLossGuard />

      <div className="watchlist-bar">
        <span className="wl-label">WATCHLIST</span>
        <div className="wl-pills">
          {watchlist.map(w => (
            <div key={w.ticker} className={`wl-pill wl-${w.signal === 'CALL' ? 'call' : w.signal === 'PUT' ? 'put' : 'no-trade'}`}>
              <button className="wl-load" onClick={() => handleLoadTicker(w.ticker)}>
                <span className="wl-ticker">{w.ticker}</span>
                <span className="wl-sig">{w.signal}</span>
              </button>
              <button className="wl-rm" onClick={() => removeFromWatchlist(w.ticker)}>×</button>
            </div>
          ))}
          {liveLoaded && ticker && !watchlist.find(w => w.ticker === ticker) && (
            <button
              className="wl-add-btn"
              onClick={() => setWatchlist(prev => {
                const entry   = { ticker, signal: confluenceResult.signal, score: Math.round(50 + (confluenceResult.confluence ?? 0) * 50) }
                const updated = [...prev, entry].slice(-15)
                try { localStorage.setItem('wl', JSON.stringify(updated)) } catch {}
                return updated
              })}
              title={`Add ${ticker} to watchlist`}
            >+ {ticker}</button>
          )}
          {watchlist.length === 0 && !liveLoaded && (
            <span className="wl-empty-hint">Load a ticker then press + to add it</span>
          )}
        </div>
        {watchlist.length > 0 && (
          <button
            className={`wl-refresh-btn${wlRefresh ? ' wl-refreshing' : ''}`}
            onClick={refreshWatchlistSignals}
            disabled={!!wlRefresh}
            data-tip="Re-check every watchlist ticker with the full 6-timeframe confluence (same as loading it) and update the chips. Also runs when you press Scan All on the Watchlist board."
          >
            {wlRefresh ? `↻ ${wlRefresh.done}/${wlRefresh.total}` : '↻ Refresh'}
          </button>
        )}
      </div>

      {fetchError && (
        <div className="fetch-error">
          <span className="fetch-error-icon">⚠</span>
          {fetchError}
        </div>
      )}

      <div className="tab-nav">
        {[
          ['analyze',  'Analyze',  'Load any ticker to get a directional signal, trade score, chart read, and a complete entry and exit plan.'],
          ['options',  'Options',  'Options chain — pick a strike and expiry, see your break-even price, and get a full trade plan with stops.'],
          ['scanner',  'Scanner',  'Find setups across the market, track overall market health, watch where big money is flowing, and run your regime playbook.'],
          ['trades',   'Trades',   'Write your trade thoughts — why you entered, what you saw, why you exited. Your personal record of reasoning.'],
          ['backtest', 'Backtest', 'See how the strategy signals performed historically on the ticker you\'ve loaded — hit rate, average gain, and more.'],
          ['spx',      'S&P 500',  'See what any amount invested in the S&P 500 in any year since 1993 would be worth today — the wealth escalator.'],
          ['briefing', 'AM Brief', 'Pre-market game plan — regime check, economic calendar, and your daily trade plan.'],
          ['insight',  'Insight',  'Weight of evidence, AI analysis, regime memory, outcome range, and decision audit trail.'],
          ['learn',    'Learn',    'Education — market structure, candlesticks, levels, Fibonacci, volume and risk, explained through your own rules and EMAs.'],
        ].map(([id, label, tip]) => (
          <button
            key={id}
            className={`tab-btn${activeTab === id ? ' active' : ''}`}
            onClick={() => setActiveTab(id)}
            data-tip={tip}
          >
            {label}
          </button>
        ))}
        <button className="guide-btn" onClick={() => setShowGuideModal(true)} title="Method Guide">?</button>
        <button className="guide-btn ob-how-btn" onClick={() => setShowOnboarding(true)} title="How it works — system overview">▶</button>
      </div>

      <LastAlertBanner onLoadTicker={t => { setTicker(t); handleFetch(t); setActiveTab('analyze'); setAnalyzeView('brief') }} />
      <RiskGuard />

      <Suspense fallback={<div style={{ padding: '48px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, letterSpacing: 0.5 }}>Loading…</div>}>
      <ErrorBoundary key={activeTab} label={activeTab}>

      {/* ── Analyze tab: Confluence + Swing Score via sub-toggle ── */}
      {activeTab === 'analyze' && (
        <>
          <div className="sub-toggle">
            {/* ── Primary workflow tabs ── */}
            <button
              className={`sub-btn sub-btn-simple${analyzeView === 'simple' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('simple')}
              data-tip="Simple — one screen, one decision: GO, WAIT, NO TRADE or STOP, why in one sentence, your entry, stop and targets, how much to buy, and a risk check. Best place to start if you're new."
            >Simple</button>
            <button
              className={`sub-btn${analyzeView === 'brief' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('brief')}
              data-tip="Overview — your complete trade summary: signal direction, score, recommended strike, and a ready-to-use entry and exit plan. Start here every time."
            >
              Overview
              {liveLoaded && tradeScore?.score > 0 && (
                <span className="tab-badge" style={{ background: tradeScore.color }}>{tradeScore.score}</span>
              )}
            </button>
            <button
              className={`sub-btn${analyzeView === 'confluence' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('confluence')}
              data-tip="Signals — timeframe breakdown showing what the weekly, daily, 4-hour, 1-hour, and 30-minute charts are each saying, and how many are aligned in the same direction."
            >Signals</button>
            <button
              className={`sub-btn${analyzeView === 'swing' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('swing')}
              data-tip="Timing — confirms whether right now is the right moment to enter, or if you should wait for a stronger signal on the 4-hour chart."
            >Timing</button>
            <button
              className={`sub-btn${analyzeView === 'chart' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('chart')}
              data-tip="Chart — price chart with your EMA family overlays, Fibonacci levels, gap markers, and volume. Switch between weekly, daily, 4H, 1H, 15M, and 5M."
            >Chart</button>
            <button
              className={`sub-btn${analyzeView === 'market' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('market')}
              data-tip="Market — overall market health: VIX fear level, how many stocks are rising vs falling, and which sectors are leading. Check this before every trade."
            >Market</button>
            <button
              className={`sub-btn${analyzeView === 'stock' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('stock')}
              data-tip="Stock Plan — share-size calculator, daily profit goal, scaled exit rules (stop / T1 / T2 / trail), and how your stock exits coordinate with your option exits."
            >Stock Plan</button>

            {/* ── Divider between primary and research tabs ── */}
            <span className="sub-divider" />

            {/* ── Research tabs (less frequently needed) ── */}
            <button
              className={`sub-btn sub-btn-secondary${analyzeView === 'watchlist' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('watchlist')}
              data-tip="Watchlist — all your saved tickers ranked by signal strength. Run this before the market opens each day to find the day's strongest setups."
            >
              Watchlist
              {watchlist.length > 0 && (
                <span className="tab-badge">{watchlist.length}</span>
              )}
            </button>
            <button
              className={`sub-btn sub-btn-secondary${analyzeView === 'earnings' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('earnings')}
              data-tip="Earnings — upcoming earnings date and the expected price move. Helps you decide whether to hold through the report or exit before it."
            >Earnings</button>
            <button
              className={`sub-btn sub-btn-secondary${analyzeView === 'insider' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('insider')}
              data-tip="Insiders — recent buying and selling by company executives and board members. Heavy insider buying is one of the strongest bullish signals available."
            >
              Insiders
              {insiderData?.total90d > 0 && (
                <span className="tab-badge">{insiderData.total90d}</span>
              )}
            </button>
            <button
              className={`sub-btn sub-btn-secondary${analyzeView === 'history' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('history')}
              data-tip="History — EMA 15/30 cross win rate for this ticker: how often past bull and bear signals moved ≥3% in the right direction within 10 trading days."
            >History</button>
            <button
              className={`sub-btn sub-btn-secondary${analyzeView === 'wyckoff' ? ' active' : ''}`}
              onClick={() => setAnalyzeView('wyckoff')}
              data-tip="Wyckoff — identifies whether smart money is accumulating (Spring = buy), distributing (UTAD = sell), or in markup/markdown. The most direct read on institutional intent."
            >Wyckoff</button>
          </div>

          {analyzeView === 'simple' && isLoading && <SkeletonCard rows={6} title />}
          {analyzeView === 'simple' && !isLoading && (
            <SimpleView
              ticker={liveLoaded ? ticker : ''}
              price={currentPrice ?? fiveMBars?.closes?.[fiveMBars.closes.length - 1] ?? null}
              masterSignal={masterSignal}
              alertEval={simpleAlertEval}
              weeklySignal={weeklyAlign?.signal ?? null}
              earningsDays={earningsDate ? Math.round((earningsDate.getTime() - Date.now()) / 86400000) : null}
              vix={vixData?.current ?? null}
              sessionOpen={healthProps.sessionOpen}
              atr={atr14(fourHBars)}
              targets={swingTargets}
              healthProps={healthProps}
              onFullView={() => setAnalyzeView('brief')}
              onChart={() => setAnalyzeView('chart')}
            />
          )}

          {analyzeView === 'brief' && isLoading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <SkeletonCard rows={4} title />
              <SkeletonCard rows={6} title />
              <SkeletonCard rows={3} title />
            </div>
          )}

          {analyzeView === 'brief' && (
            <BestTradeNow
              watchlist={watchlist}
              onLoadTicker={t => { handleLoadTicker(t); setAnalyzeView('brief') }}
              currentTicker={ticker}
              masterSignal={masterSignal}
            />
          )}

          {analyzeView === 'brief' && !isLoading && (
            <TradeBrief
              ticker={ticker}
              currentPrice={currentPrice}
              tradeScore={tradeScore}
              confluenceResult={confluenceResult}
              swingResult={swingResult}
              setupGrade={setupGrade}
              ivData={ivData}
              historicalVol={historicalVol}
              adxSignal={adxSignal}
              fibLevels={fibLevels}
              orbRetest={orbRetest}
              earningsDate={earningsDate}
              vixData={vixData}
              weeklyAlign={weeklyAlign}
              insiderData={insiderData}
              sectorRS={sectorRS}
              regimeBlocked={regimeBlocked}
              lastUpdated={lastUpdated}
              isEnriching={isEnriching}
              cycleData={cycleData}
              dailyBars={dailyBars}
              shortInterest={shortInterest}
              breadthData={breadthData}
              breadthLoading={breadthLoading}
              vwapSignal={vwapSignal}
              onRefreshBreadth={refreshBreadth}
              onNavigate={v => setAnalyzeView(v)}
              onRec={r => setPrimaryRec(r)}
              optionsChain={optionsChain}
              volumeSpike={volumeSpike}
              volumeProfile={volumeProfile}
              wyckoff={wyckoffData}
              swingTargets={swingTargets}
              dayType={dayType}
              masterSignal={masterSignal}
            />
          )}

          {analyzeView === 'stock' && (
            <StockTradePlan
              currentPrice={currentPrice}
              direction={tradeScore?.direction}
              ticker={ticker}
              rec={primaryRec}
              orbRetest={orbRetest}
              swingTargets={swingTargets}
              volumeSpike={volumeSpike}
              adxSignal={adxSignal}
              fibLevels={fibLevels}
              dailyBars={dailyBars}
              ivData={ivData}
              earningsDate={earningsDate}
            />
          )}

          {analyzeView === 'confluence' && (
            <>
              <ConfluenceVerdict
                confluenceResult={confluenceResult}
                swingResult={swingResult}
                orbRetest={orbRetest}
                lastUpdated={lastUpdated}
                isEnriching={isEnriching}
              />
              <AlignmentMatrix
                tfStates={tfStates}
                timeframes={TIMEFRAMES}
                weeklyGate={confluenceResult.weeklyGate}
                dailyGate={confluenceResult.dailyGate}
              />
              {optionsChain?.ivLean && optionsChain.ivLean.dir !== 'neutral' && (() => {
                const { dir, strength, pcv, skew } = optionsChain.ivLean
                const isBull = dir === 'bull'
                const color  = isBull ? '#10b981' : '#ef4444'
                const bg     = isBull ? '#011c10' : '#1a0000'
                const border = isBull ? '#065f46' : '#7f1d1d'
                return (
                  <div className="iv-lean-bar" style={{ borderColor: border, background: bg }}>
                    <span className="iv-lean-icon" style={{ color }}>{isBull ? '▲' : '▼'}</span>
                    <span className="iv-lean-label" style={{ color }}>
                      {strength === 'strong' ? 'STRONG' : 'MILD'} {isBull ? 'CALL' : 'PUT'} FLOW
                    </span>
                    <span className="iv-lean-detail">
                      {pcv != null && <span>P/C Vol: <b>{pcv.toFixed(2)}</b></span>}
                      {skew != null && <span>IV Skew: <b style={{ color: skew > 0 ? '#10b981' : '#ef4444' }}>{skew > 0 ? '+' : ''}{skew.toFixed(1)}%</b></span>}
                    </span>
                    <span className="iv-lean-note">Options market is pricing in {isBull ? 'upside' : 'downside'} demand</span>
                  </div>
                )
              })()}
              <div className="main-layout">
                <div className="tf-panels">
                  {TIMEFRAMES.map(tf => (
                    <TimeframePanel
                      key={tf.id}
                      tf={tf}
                      values={tfStates[tf.id]}
                      onFieldChange={(fieldId, value) => handleFieldChange(tf.id, fieldId, value)}
                      collapsed={collapsed[tf.id]}
                      onToggleCollapse={() => handleToggleCollapse(tf.id)}
                    />
                  ))}
                </div>
                <aside className="rec-aside">
                  <EntryRecommendation
                    result={confluenceResult}
                    ticker={ticker}
                    orbRetest={orbRetest}
                    ivData={ivData}
                    regimeBlocked={regimeBlocked}
                    swingResult={swingResult}
                    vwapSignal={vwapSignal}
                  />
                </aside>
              </div>
            </>
          )}

          {analyzeView === 'insider' && (
            <div style={{ maxWidth: 720, margin: '0 auto' }}>
              <InsiderActivity
                data={insiderData}
                ticker={ticker}
                isLoading={insiderLoading}
                shortInterest={shortInterest}
              />
            </div>
          )}

          {analyzeView === 'watchlist' && (
            <WatchlistBoard watchlist={watchlist} onLoadTicker={handleLoadTicker} onScan={refreshWatchlistSignals} />
          )}

          {analyzeView === 'market' && (
            <MarketBreadth
              data={breadthData}
              isLoading={breadthLoading}
              onRefresh={refreshBreadth}
              vixData={vixData}
              tradeScore={tradeScore}
            />
          )}

          {analyzeView === 'history' && (
            <SignalHistory
              closes={dailyBars?.closes}
              highs={dailyBars?.highs}
              lows={dailyBars?.lows}
              volumes={dailyBars?.volumes}
              timestamps={dailyBars?.timestamps}
              ticker={ticker}
            />
          )}

          {analyzeView === 'wyckoff' && (
            <WyckoffPanel wyckoff={wyckoffData} ticker={ticker} lastUpdated={lastUpdated} />
          )}

          {analyzeView === 'earnings' && (
            <EarningsMode
              ticker={ticker}
              currentPrice={currentPrice}
              ivData={ivData}
              dailyCloses={dailyBars?.closes}
              dailyTimestamps={dailyBars?.timestamps}
            />
          )}

          {analyzeView === 'chart' && (() => {
            const isPmTf = ['1H', '15M', '5M'].includes(chartTf)
            const chartBarsMap = {
              W: weeklyBars, D: dailyBars, '4H': fourHBars,
              '1H':  sessionBars?.['1h']?.closes?.length  ? sessionBars['1h']  : oneHBars,
              '15M': sessionBars?.['15m']?.closes?.length ? sessionBars['15m'] : fifteenMBars,
              '5M':  sessionBars?.['5m']?.closes?.length  ? sessionBars['5m']  : fiveMBars,
            }
            return (
              <>
                <div className="chart-tf-row">
                  <span className="chart-tf-group-label">TREND</span>
                  {['W','D'].map(tf => (
                    <button
                      key={tf}
                      className={`chart-tf-btn${chartTf === tf ? ' active' : ''}`}
                      onClick={() => setChartTf(tf)}
                      disabled={!chartBarsMap[tf]}
                    >{tf}</button>
                  ))}
                  <span className="chart-tf-sep" />
                  <span className="chart-tf-group-label">ENTRY</span>
                  {['4H','1H','15M','5M'].map(tf => (
                    <button
                      key={tf}
                      className={`chart-tf-btn${chartTf === tf ? ' active' : ''}`}
                      onClick={() => setChartTf(tf)}
                      disabled={!chartBarsMap[tf]}
                    >{tf}</button>
                  ))}
                  <span className="chart-tf-sep" />
                  <button
                    className={`chart-tf-btn${showPreMarket ? (pmFetchError ? ' pm-error' : ' active') : ''}`}
                    onClick={togglePreMarket}
                    disabled={!ticker || pmLoading}
                    title={pmFetchError || 'Show pre-market session (4:00 AM – 9:30 AM ET) on 1H, 15M, and 5M charts'}
                    style={showPreMarket && !pmFetchError ? { borderColor: '#3b82f6', color: '#60a5fa' } : {}}
                  >
                    {pmLoading ? '…' : 'PRE'}
                  </button>
                  <button
                    className={`chart-tf-btn${showAfterHours ? (pmFetchError ? ' pm-error' : ' active') : ''}`}
                    onClick={toggleAfterHours}
                    disabled={!ticker || pmLoading}
                    title={pmFetchError || 'Show after-hours session (4:00 PM – 8:00 PM ET; 1:00 – 5:00 PM on early-close days) on 1H, 15M, and 5M charts'}
                    style={showAfterHours && !pmFetchError ? { borderColor: '#8b5cf6', color: '#a78bfa' } : {}}
                  >
                    {pmLoading ? '…' : 'AH'}
                  </button>
                  <span className="chart-tf-sep" />
                  <div className="chart-compare-wrap">
                    <input
                      className={`chart-compare-input${compareSymbol ? ' has-symbol' : ''}`}
                      placeholder={compareLoading ? '…' : 'VS'}
                      value={compareInput}
                      onChange={e => setCompareInput(e.target.value.toUpperCase())}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleCompare(compareInput)
                        if (e.key === 'Escape') handleCompare('')
                      }}
                      maxLength={5}
                      disabled={compareLoading}
                      title="Overlay a second ticker (Enter to load, Esc to clear)"
                    />
                    {compareSymbol && (
                      <button className="chart-compare-clear" onClick={() => handleCompare('')} title="Remove comparison">×</button>
                    )}
                  </div>
                </div>
                <PriceChart
                  key={`${ticker}-${chartTf}`}
                  closes={chartBars?.closes}
                  highs={chartBars?.highs}
                  lows={chartBars?.lows}
                  opens={chartBars?.opens}
                  volumes={chartBars?.volumes}
                  timestamps={chartBars?.timestamps}
                  fibLevels={chartTf === 'W' || chartTf === 'D' ? fibLevels : null}
                  orbHigh={orbRetest?.orHigh}
                  orbLow={orbRetest?.orLow}
                  title={ticker}
                  timeframe={chartTf}
                  showPreMarket={showPreMarket && isPmTf}
                  showAfterHours={showAfterHours && isPmTf}
                  sessionClose={dailyBars?.timestamps?.length ? {
                    day:   new Date(dailyBars.timestamps[dailyBars.timestamps.length - 1] * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' }),
                    close: dailyBars.closes[dailyBars.closes.length - 1],
                  } : null}
                  prevDayClose={prevDayCloseValue}
                  swingTargets={chartTargets}
                  gammaFlip={optionsChain?.gammaFlip}
                  callWall={optionsChain?.callWall}
                  putWall={optionsChain?.putWall}
                  maxPain={optionsChain?.maxPain}
                  vixData={vixData}
                  verdict={breadthData?.verdict}
                  flowSentiment={flowSentiment[ticker] ?? null}
                  gapClass={tickerGapClass}
                  tfAlignment={tfAlignment}
                  volumeProfile={volumeProfile}
                  spyCloses={(() => {
                    if (!spyDailyBars?.timestamps?.length || !dailyBars?.timestamps?.length) return null
                    const spyMap = {}
                    spyDailyBars.timestamps.forEach((ts, i) => {
                      const dk = new Date(ts * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
                      if (spyDailyBars.closes[i] != null) spyMap[dk] = spyDailyBars.closes[i]
                    })
                    return dailyBars.timestamps.map(ts => {
                      const dk = new Date(ts * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
                      return spyMap[dk] ?? null
                    })
                  })()}
                  compareCloses={compareAligned}
                  compareLabel={compareSymbol}
                  zoneMap={zoneMap}
                />
                {/* Below-chart deck — one consistent card style for every panel under the chart */}
                <div className="below-chart">
                  <PriceVolumePanel
                    closes={chartBars?.closes}
                    volumes={chartBars?.volumes}
                    chartTf={chartTf}
                  />
                  <CyclePanel cycle={cycleData} ticker={ticker} />
                  <VolumeProfileCard volumeProfile={volumeProfile} />
                  {liveLoaded && chartBars && (
                    <RRPlanner
                      ticker={ticker}
                      currentPrice={chartBars?.closes?.[chartBars.closes.length - 1] ?? null}
                      suggestions={rrSuggestions}
                    />
                  )}
                </div>
              </>
            )
          })()}

          {analyzeView === 'swing' && (
            <>
              <TimingVerdict
                fourHBars={fourHBars}
                orbRetest={orbRetest}
                vwapSignal={vwapSignal}
                lastUpdated={lastUpdated}
              />
              <div className="swing-layout">
              <div className="swing-config-col">
                {SWING_CATEGORIES.map(cat => (
                  <SwingCategoryPanel
                    key={cat.id}
                    cat={cat}
                    values={swingStates[cat.id]}
                    onFieldChange={(fieldId, value) => handleSwingFieldChange(cat.id, fieldId, value)}
                    collapsed={swingCollapsed[cat.id]}
                    onToggleCollapse={() => handleSwingToggleCollapse(cat.id)}
                  />
                ))}
              </div>
              <div className="swing-result-col">
                <SwingResult
                  result={swingResult} ticker={ticker} fibLevels={fibLevels}
                  rsiSignal={rsiSignal} adxSignal={adxSignal} maStack={maStack}
                  patterns={patterns} vwapSignal={vwapSignal} rsScore={rsScore}
                  volumeSpike={volumeSpike} vixData={vixData} setupGrade={setupGrade}
                  ivData={ivData} weeklyAlign={weeklyAlign} hsPatterns={hsPatterns}
                  contPatterns={contPatterns} sectorRS={sectorRS}
                  currentPrice={currentPrice} onLogTrade={logTrade}
                  fourHBars={fourHBars} backtestResult={backtestResult}
                />
              </div>
            </div>
            </>
          )}
        </>
      )}

      {/* ── Options tab ── */}
      {activeTab === 'options' && (
        <OptionsChain
          ticker={ticker}
          currentPrice={currentPrice}
          historicalVol={historicalVol}
          swingResult={swingResult}
          confluenceResult={confluenceResult}
          setupGrade={setupGrade}
          patterns={patterns}
          hsPatterns={hsPatterns}
          ivData={ivData}
          lastUpdated={lastUpdated}
          earningsDate={earningsDate}
          adxSignal={adxSignal}
          optionsChain={optionsChain}
          chainFetchDone={chainFetchDone}
          onRetryChain={handleRetryOptionsChain}
          backtestResult={backtestResult}
          wyckoffData={wyckoffData}
          masterSignal={masterSignal}
          onLogTrade={logTrade}
          swingTargets={swingTargets}
        />
      )}

      {/* ── Scanner tab: Market Scan + Flow via sub-toggle ── */}
      {activeTab === 'scanner' && (
        <>
          <div className="sub-toggle">
            <button
              className={`sub-btn${scannerView === 'market' ? ' active' : ''}`}
              onClick={() => setScannerView('market')}
              data-tip="Market Health — current conditions across SPY, QQQ, VIX, and sector breadth. Check this before any trade to know whether the market is working with you or against you."
            >Market</button>
            <button
              className={`sub-btn${scannerView === 'signal' ? ' active' : ''}`}
              onClick={() => setScannerView('signal')}
              data-tip="Setups — scan your watchlist for tickers showing a bullish or bearish signal right now. Sort by signal strength to find the best opportunities."
            >Setups</button>
            <button
              className={`sub-btn${scannerView === 'gaps' ? ' active' : ''}`}
              onClick={() => setScannerView('gaps')}
              data-tip="Gaps — stocks that opened significantly higher or lower than yesterday's close. Gaps create momentum and are often the fastest-moving trades of the day."
            >Gaps</button>
            <button
              className={`sub-btn${scannerView === 'sectors' ? ' active' : ''}`}
              onClick={() => setScannerView('sectors')}
              data-tip="Sectors — which industry sectors (tech, healthcare, energy, etc.) are outperforming the S&P 500 and which are lagging. Money flows from weak sectors to strong ones."
            >Sectors</button>
            <button
              className={`sub-btn${scannerView === 'alerts' ? ' active' : ''}`}
              onClick={() => setScannerView('alerts')}
              data-tip="Alerts — set a price target on any ticker and get notified the moment it crosses. Works while you're away from the screen."
            >Alerts</button>
            <button
              className={`sub-btn${scannerView === 'flow' ? ' active' : ''}`}
              onClick={() => setScannerView('flow')}
              data-tip="Options Flow — contracts with unusually high volume relative to open interest, often (not always) large or institutional positioning. A net call/put premium read tells you which way the money is leaning. Delayed quotes."
            >Options Flow</button>
            <button
              className={`sub-btn${scannerView === 'tape' ? ' active' : ''}`}
              onClick={() => setScannerView('tape')}
              data-tip="Live Flow — your watchlist's unusual options activity, refreshed every 45s from delayed (~15 min) quotes. New prints surface at the top as the scan detects them. A derived read, not a live exchange tape."
            >Live Flow</button>
            <button
              className={`sub-btn${scannerView === 'playbook' ? ' active' : ''}`}
              onClick={() => setScannerView('playbook')}
              data-tip="Playbook — based on today's market regime (bull, bear, or defensive), see which ETFs to play and the exact entry and exit rules for each using your EMA family."
            >Playbook</button>
          </div>
          {scannerView === 'market' && (
            <Scanner
              onLoadTicker={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('confluence')
              }}
              onLoadAndBrief={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('brief')
              }}
            />
          )}
          {scannerView === 'flow' && (
            <FlowScanner
              onLoadTicker={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('confluence')
              }}
            />
          )}
          {scannerView === 'signal' && (
            <SignalScanner
              watchlist={watchlist}
              onLoadTicker={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('confluence')
              }}
            />
          )}
          {scannerView === 'gaps' && (
            <GapScanner
              watchlist={watchlist}
              vixData={vixData}
              verdict={breadthData?.verdict}
              onScanComplete={r => setGapResults(r)}
              onLoadTicker={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('brief')
              }}
            />
          )}
          {scannerView === 'sectors' && (
            <SectorRotation
              sectors={breadthData?.sectors}
              loading={breadthLoading && !breadthData?.sectors}
            />
          )}
          {scannerView === 'alerts' && (
            <PriceLevelAlerts
              currentTicker={ticker}
              fibLevels={fibLevels}
              orbRetest={orbRetest}
            />
          )}
          {scannerView === 'tape' && (
            <FlowTape
              watchlist={watchlist}
              vixData={vixData}
              verdict={breadthData?.verdict}
              onSentimentUpdate={s => setFlowSentiment(s)}
            />
          )}
          {scannerView === 'playbook' && (
            <PlaybookPanel
              breadthData={breadthData}
              vixData={breadthData?.vix ?? vixData}
              watchlist={watchlist}
              gapResults={gapResults}
              flowSentiment={flowSentiment}
              onLoadTicker={t => {
                setTicker(t); handleFetch(t)
                setActiveTab('analyze'); setAnalyzeView('brief')
              }}
            />
          )}
        </>
      )}

      {/* ── Trades tab: Journal ── */}
      {activeTab === 'trades' && (
        <>
        <div style={{ maxWidth: 1100, margin: '0 auto', padding: '0 12px' }}>
          <SignalScoreboard onLoadTicker={t => { setTicker(t); handleFetch(t); setActiveTab('analyze') }} />
        </div>
        <div style={{ maxWidth: 700, margin: '0 auto', padding: '0 12px' }}>
          <TradeJournal />
        </div>
        </>
      )}

      {/* ── Backtest tab ── */}
      {activeTab === 'backtest' && (
        <Backtest ticker={ticker} onResult={r => setBacktestResult(r)} />
      )}

      {/* ── S&P 500 Wealth Escalator tab ── */}
      {activeTab === 'spx' && (
        <SPXGrowth
          ticker={ticker}
          dailyBars={dailyBars}
          spyDailyBars={spyDailyBars}
        />
      )}

      {/* ── AM Briefing tab ── */}
      {activeTab === 'briefing' && (
        <MorningBriefing
          breadthData={breadthData}
          vixData={vixData}
          ticker={ticker}
          optionsChain={optionsChain}
          verdict={breadthData?.verdict}
        />
      )}

      {/* ── Insight tab ── */}
      {activeTab === 'insight' && (
        <InsightCenter
          ticker={ticker}
          breadthData={breadthData}
          vixData={vixData}
          tfAlignment={tfAlignment}
          flowSentiment={flowSentiment?.[ticker] ?? null}
          optionsChain={optionsChain}
          dailyBars={dailyBars}
          spyDailyBars={spyDailyBars}
          confluenceResult={confluenceResult}
          earningsDate={earningsDate}
          masterSignal={masterSignal}
        />
      )}

      {/* ── Learn tab ── */}
      {activeTab === 'learn' && <Education />}

      </ErrorBoundary>
      </Suspense>

      {/* ── Persistent verdict bar (fixed bottom) ── */}
      {liveLoaded && (
        <div className={`verdict-bar${
          regimeBlocked ? ' verdict-regime'
          : confluenceResult.signal === 'CALL' ? ' verdict-call'
          : confluenceResult.signal === 'PUT'  ? ' verdict-put'
          : ' verdict-neutral'
        }`}>
          <div className="verdict-left">
            <span className="verdict-ticker">{ticker}</span>
            <span className="verdict-signal">
              {regimeBlocked ? 'HIGH RISK' : confluenceResult.signal}
            </span>
            {regimeBlocked && (
              <span className="verdict-gate">VIX TOO HIGH</span>
            )}
            {!regimeBlocked && confluenceResult.gateBlocked && (
              <span className="verdict-gate">WAIT — TIMING</span>
            )}
            {earningsDate && (() => {
              const d = Math.round((earningsDate.getTime() - Date.now()) / 86400000)
              return d > 0 && d <= 21
                ? <span className="verdict-earnings">EARN {d}d</span>
                : null
            })()}
          </div>
          <div className="verdict-detail">
            {regimeBlocked
              ? `VIX ${vixData?.current?.toFixed(0)} — market risk too elevated to enter new positions · wait for VIX to fall below 28`
              : !confluenceResult.gateBlocked
                ? `${confluenceResult.totalBull} bullish · ${confluenceResult.totalBear} bearish · ${Math.round(Math.abs(confluenceResult.confluence) * 100)}% aligned${backtestResult ? ` · Kelly ${backtestResult.kellyOptions}% sizing` : ''}`
                : `Higher timeframe disagrees — wait for alignment before entering`
            }
          </div>
          <div className="verdict-actions">
            <button className="verdict-btn" onClick={() => setActiveTab('options')}>→ Options</button>
            <button className="verdict-btn" onClick={() => setActiveTab('backtest')}>→ Backtest</button>
          </div>
        </div>
      )}
    </div>
  )
}
