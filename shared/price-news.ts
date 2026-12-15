// Price news (founder, 15 Dec 2026): a notification when the dollar moves against the saver's own
// currency over a week, or when USDC is off its dollar price. No push server and no device token:
// Android wakes Plunko in the background a few times a day (expo-background-task), the phone reads
// two public answers from Plunko's server (CoinGecko prices, the same the Home cards show) and
// posts the notification itself. Nothing about the saver leaves the phone.
//
// Pure: the rules, the stored shapes and the words' inputs. lib/notifications/price-news-runner.ts
// runs it against the real (or a fake) storage, network and notification API.
import type { FxCurrency, FxPoint } from './fx'
import { FX_CURRENCIES } from './fx'

/** The background task's name (TaskManager.defineTask and BackgroundTask.registerTaskAsync). */
export const PRICE_NEWS_TASK = 'plunko-price-news'
export const PRICE_NEWS_CONFIG_KEY = 'kobby:price-news:config:v1'
export const PRICE_NEWS_STATE_KEY = 'kobby:price-news:state:v1'
export const PRICE_NEWS_WEEK_ID = 'plunko-price-week'
export const PRICE_NEWS_PEG_ID = 'plunko-price-peg'

/** A week's move worth a notification: 1% or more, either way. */
export const WEEK_MOVE_PCT = 1
/** USDC this far from $1.00, either way, is "off its price": half a cent. */
export const PEG_OFF_PCT = 0.5
/** At most one weekly note every 6 days, and one off-price note a day. */
export const WEEK_QUIET_MS = 6 * 24 * 60 * 60 * 1000
export const PEG_QUIET_MS = 24 * 60 * 60 * 1000
/** How often Android is asked to wake the check, in minutes. Android decides the real moment. */
export const PRICE_NEWS_INTERVAL_MINUTES = 6 * 60

/** What the open app leaves for the background check: it has no screen and no store to ask. */
export type PriceNewsConfig = {
  /** The saver turned reminders on and the phone allows notifications. */
  enabled: boolean
  /** The saver's own currency when the server reads its prices (reais, pesos); null otherwise. */
  vs: FxCurrency | null
  /** The language the words are written in ("en", "pt-BR", "es"). */
  locale: string
  /** Plunko's server, for the two public price answers. */
  apiBase: string
}

export type PriceNewsState = {
  /** When the last weekly note was posted (ms), and the price day it was about. */
  weekAt: number | null
  weekDay: string | null
  /** When the last off-price note was posted (ms). */
  pegAt: number | null
}

export const EMPTY_PRICE_NEWS_STATE: PriceNewsState = Object.freeze({
  weekAt: null,
  weekDay: null,
  pegAt: null,
}) as PriceNewsState

export function parsePriceNewsConfig(raw: string | null | undefined): PriceNewsConfig | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<PriceNewsConfig>
    if (typeof value.apiBase !== 'string' || !/^https:\/\//.test(value.apiBase)) return null
    const vs = (FX_CURRENCIES as readonly string[]).includes(value.vs as string) ? (value.vs as FxCurrency) : null
    return {
      enabled: value.enabled === true,
      vs,
      locale: typeof value.locale === 'string' ? value.locale : 'en',
      apiBase: value.apiBase.replace(/\/+$/, ''),
    }
  } catch {
    return null
  }
}

export function parsePriceNewsState(raw: string | null | undefined): PriceNewsState {
  if (!raw) return { ...EMPTY_PRICE_NEWS_STATE }
  try {
    const value = JSON.parse(raw) as Partial<PriceNewsState>
    const time = (at: unknown) => (typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : null)
    return {
      weekAt: time(value.weekAt),
      weekDay: typeof value.weekDay === 'string' ? value.weekDay : null,
      pegAt: time(value.pegAt),
    }
  } catch {
    return { ...EMPTY_PRICE_NEWS_STATE }
  }
}

const DAY_MS = 24 * 60 * 60 * 1000
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`)

/**
 * The move over the last week of a price series: the newest point against the one 6 to 8 days
 * before it. Null when the series has no such pair (too short, a gap, an unreadable price).
 */
export function weekMove(points: readonly FxPoint[]): { now: number; before: number; pct: number; day: string } | null {
  const last = points[points.length - 1]
  if (!last || !(last.rate > 0) || !Number.isFinite(dayMs(last.day))) return null
  for (let i = points.length - 2; i >= 0; i -= 1) {
    const days = Math.round((dayMs(last.day) - dayMs(points[i].day)) / DAY_MS)
    if (days > 8) return null
    if (days >= 6 && points[i].rate > 0)
      return { now: last.rate, before: points[i].rate, pct: (last.rate / points[i].rate - 1) * 100, day: last.day }
  }
  return null
}

export type PriceNews =
  { kind: 'peg'; usd: number } | { kind: 'week'; vs: FxCurrency; now: number; before: number; pct: number; day: string }

/**
 * The one note this check posts, or null. Off its price comes first (it is the rarer and the more
 * important). Each kind keeps its own quiet time, and a weekly note is never repeated for the
 * same price day. A price older than 3 days says nothing: stale news is not news.
 */
export function priceNewsDue(input: {
  now: number
  state: PriceNewsState
  vs: FxCurrency | null
  points: readonly FxPoint[] | null
  usdcUsd: number | null
}): { news: PriceNews; state: PriceNewsState } | null {
  const { now, state, vs, points, usdcUsd } = input
  if (usdcUsd !== null && Number.isFinite(usdcUsd) && usdcUsd > 0 && Math.abs(usdcUsd - 1) * 100 >= PEG_OFF_PCT) {
    if (state.pegAt === null || now - state.pegAt >= PEG_QUIET_MS)
      return { news: { kind: 'peg', usd: usdcUsd }, state: { ...state, pegAt: now } }
  }
  if (vs && points) {
    const move = weekMove(points)
    const fresh = move !== null && now - dayMs(move.day) < 3 * DAY_MS
    const quiet = state.weekAt !== null && now - state.weekAt < WEEK_QUIET_MS
    if (move && fresh && !quiet && move.day !== state.weekDay && Math.abs(move.pct) >= WEEK_MOVE_PCT) {
      return { news: { kind: 'week', vs, ...move }, state: { ...state, weekAt: now, weekDay: move.day } }
    }
  }
  return null
}

/** The two public answers the check reads (tRPC over GET, the same the Home cards use). */
export function priceNewsUrls(apiBase: string, vs: FxCurrency | null): { week: string; fx: string | null } {
  const base = `${apiBase.replace(/\/+$/, '')}/api/trpc`
  return {
    week: `${base}/kobby.weekNews`,
    fx: vs ? `${base}/kobby.fxHistory?input=${encodeURIComponent(JSON.stringify({ json: { vs } }))}` : null,
  }
}

/** A tRPC answer's payload: `result.data.json` (superjson), or `result.data`. */
function payload(body: unknown): Record<string, unknown> | null {
  const data = (body as { result?: { data?: unknown } } | null)?.result?.data
  if (!data || typeof data !== 'object') return null
  const json = (data as { json?: unknown }).json
  return (json && typeof json === 'object' ? json : data) as Record<string, unknown>
}

/** USDC's dollar price from the weekNews answer; null when it is not there. */
export function usdcUsdFrom(body: unknown): number | null {
  const coins = payload(body)?.coins
  if (!Array.isArray(coins)) return null
  const usdc = coins.find((coin) => (coin as { symbol?: unknown })?.symbol === 'USDC') as
    { priceUsd?: unknown } | undefined
  return typeof usdc?.priceUsd === 'number' && Number.isFinite(usdc.priceUsd) && usdc.priceUsd > 0
    ? usdc.priceUsd
    : null
}

/** The price points from the fxHistory answer; null when the read failed or is not for `vs`. */
export function fxPointsFrom(body: unknown, vs: FxCurrency): FxPoint[] | null {
  const data = payload(body)
  if (!data || data.ok !== true || data.vs !== vs || !Array.isArray(data.points)) return null
  const points = (data.points as unknown[]).filter(
    (point): point is FxPoint =>
      typeof (point as FxPoint)?.day === 'string' &&
      typeof (point as FxPoint)?.rate === 'number' &&
      Number.isFinite((point as FxPoint).rate),
  )
  return points.length >= 2 ? points : null
}
