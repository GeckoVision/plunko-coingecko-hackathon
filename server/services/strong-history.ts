// CoinGecko's USDC price in euros, pounds, Singapore dollars and gold, for Simulate's "Dollars next
// to other strong money". Four fixed routes; the client sends nothing. Five years are asked for
// first; a key that only reads one year (the keyless public host) gets one year, and the longer
// periods then say "not enough history" on the screen. Cached 6 hours, the last good answer kept
// up to a day and marked stale.
import { weekly, type FxPoint } from '../../shared/fx'
import {
  STRONG_CURRENCIES,
  type StrongCurrency,
  type StrongHistory,
  type StrongSeries,
} from '../../shared/strong-money'
import { coinGeckoGet, type CoinGeckoDeps } from './coingecko-client'

const TTL_MS = 6 * 60 * 60_000
const LAST_GOOD_MS = 24 * 60 * 60_000
/** Five years and a margin, then one year. */
const DAYS = ['1840', '365'] as const

type Memo = { value: StrongHistory; at: number }
let fresh: Memo | null = null
let lastGood: Memo | null = null

export function resetStrongCache(): void {
  fresh = null
  lastGood = null
}

export type StrongDeps = CoinGeckoDeps & { now: () => number }

/** The points, and which range answered, so the next currency starts from that range. */
async function readOne(
  vs: StrongCurrency,
  deps: StrongDeps,
  from: number,
): Promise<{ points: FxPoint[]; range: number } | null> {
  for (let range = from; range < DAYS.length; range += 1) {
    const days = DAYS[range]
    try {
      const body = (await coinGeckoGet(
        deps,
        '/coins/usd-coin/market_chart',
        { vs_currency: vs, days, interval: 'daily' },
        15_000,
      )) as { prices?: unknown }
      if (!Array.isArray(body?.prices)) continue
      const byDay = new Map<string, number>()
      for (const row of body.prices as unknown[]) {
        const [t, rate] = row as [number, number]
        if (Number.isFinite(t) && Number.isFinite(rate) && rate > 0)
          byDay.set(new Date(t).toISOString().slice(0, 10), rate)
      }
      const points: FxPoint[] = [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, rate]) => ({ day, rate }))
      if (points.length >= 30) return { points: weekly(points), range }
    } catch {
      // The next, shorter range.
    }
  }
  return null
}

export async function readStrongHistory(deps: StrongDeps): Promise<StrongHistory> {
  const now = deps.now()
  if (fresh && now - fresh.at < TTL_MS) return fresh.value
  // One after another: four requests at once trip the keyless host's rate limit.
  const series: StrongSeries = {}
  let range = 0
  for (const vs of STRONG_CURRENCIES) {
    const read = await readOne(vs, deps, range)
    if (!read) continue
    series[vs] = read.points
    range = read.range
  }
  if (Object.keys(series).length === 0) {
    if (lastGood && now - lastGood.at < LAST_GOOD_MS && lastGood.value.ok) return { ...lastGood.value, stale: true }
    return { ok: false, reason: "CoinGecko's price history couldn't be read right now." }
  }
  const value: StrongHistory = {
    ok: true,
    series,
    readAt: new Date(now).toISOString(),
    stale: false,
    source: 'CoinGecko',
  }
  // A partial read is served but not kept for six hours: the missing currency is asked for again.
  if (Object.keys(series).length === STRONG_CURRENCIES.length) fresh = { value, at: now }
  lastGood = { value, at: now }
  return value
}

export function strongDeps(): StrongDeps {
  return { fetch: globalThis.fetch as unknown as CoinGeckoDeps['fetch'], env: process.env, now: () => Date.now() }
}
