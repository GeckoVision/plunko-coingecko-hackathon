// USDC's price now in a local currency, for the onboarding's amount screen (11 Dec 2026). The
// client only picks a code from RATE_CURRENCIES; every URL here is fixed.
// - reais, pesos, euros: CoinGecko /simple/price, directly.
// - bolivianos, guaraníes (CoinGecko lacks them): ExchangeRate-API's open feed for USD to the
//   currency (the official rate, updated once a day; its terms allow conversion use with
//   attribution and caching, not redistribution), times CoinGecko's USDC price in dollars.
// The answer is cached ten minutes, the feed an hour (it changes once a day and asks to be
// fetched at most hourly). The last good answer is kept up to a day and marked stale.
import { COINGECKO_CURRENCIES, FX_FEED_NAME, RATE_CURRENCIES, combineRate, feedDay, isFeedCurrency, type FeedCurrency, type RateCurrency, type UsdcRate } from "../../shared/country";
import { coinGeckoGet, type CoinGeckoDeps } from "./coingecko-client";

const TTL_MS = 10 * 60_000;
const FEED_TTL_MS = 60 * 60_000;
const LAST_GOOD_MS = 24 * 60 * 60_000;
/** Fixed: no part of it comes from a client. */
export const FX_FEED_URL = "https://open.er-api.com/v6/latest/USD";

type Memo = { value: UsdcRate; at: number };
type Feed = { rates: Record<string, number>; day: string };
const fresh = new Map<RateCurrency, Memo>();
const lastGood = new Map<RateCurrency, Memo>();
let feedMemo: { value: Feed; at: number } | null = null;

export function resetUsdcRateCache(): void {
  fresh.clear();
  lastGood.clear();
  feedMemo = null;
}

export type UsdcRateDeps = CoinGeckoDeps & { now: () => number };

class RateReadError extends Error {}

async function coinGeckoUsdc(vs: string, deps: UsdcRateDeps): Promise<number> {
  const body = (await coinGeckoGet(deps, "/simple/price", { ids: "usd-coin", vs_currencies: vs }, 10_000)) as Record<string, Record<string, unknown>> | null;
  const rate = body?.["usd-coin"]?.[vs];
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) throw new RateReadError("CoinGecko's USDC price couldn't be read right now.");
  return rate;
}

async function readFeed(deps: UsdcRateDeps, now: number): Promise<Feed> {
  if (feedMemo && now - feedMemo.at < FEED_TTL_MS) return feedMemo.value;
  type FeedBody = { result?: unknown; rates?: unknown; time_last_update_utc?: unknown };
  const body: FeedBody | null = await deps
    .fetch(FX_FEED_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) })
    .then(async (response) => (response.ok ? ((await response.json()) as FeedBody) : null))
    .catch(() => null);
  const day = feedDay(body?.time_last_update_utc);
  if (!body || body.result !== "success" || !body.rates || typeof body.rates !== "object" || !day) {
    throw new RateReadError(`${FX_FEED_NAME}'s official rate couldn't be read right now.`);
  }
  const value: Feed = { rates: body.rates as Record<string, number>, day };
  feedMemo = { value, at: now };
  return value;
}

async function feedRate(vs: FeedCurrency, deps: UsdcRateDeps, now: number): Promise<UsdcRate> {
  // Both reads must succeed: a rate made of one dated number and one guess is never shown.
  const [feed, usdcUsd] = await Promise.all([readFeed(deps, now), coinGeckoUsdc("usd", deps)]);
  const usdRate = feed.rates[vs.toUpperCase()];
  const rate = combineRate(usdRate, usdcUsd);
  if (rate === null) throw new RateReadError(`${FX_FEED_NAME} has no official rate for that currency right now.`);
  return {
    ok: true,
    vs,
    rate,
    readAt: new Date(now).toISOString(),
    stale: false,
    source: "CoinGecko",
    feed: { name: FX_FEED_NAME, usdRate, usdcUsd, updatedDay: feed.day },
  };
}

export async function readUsdcRate(vs: RateCurrency, deps: UsdcRateDeps): Promise<UsdcRate> {
  if (!RATE_CURRENCIES.includes(vs)) return { ok: false, vs, reason: "That currency isn't offered." };
  const now = deps.now();
  const hit = fresh.get(vs);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  try {
    let value: UsdcRate;
    if (isFeedCurrency(vs)) value = await feedRate(vs, deps, now);
    else if ((COINGECKO_CURRENCIES as readonly string[]).includes(vs)) {
      value = { ok: true, vs, rate: await coinGeckoUsdc(vs, deps), readAt: new Date(now).toISOString(), stale: false, source: "CoinGecko" };
    } else return { ok: false, vs, reason: "That currency isn't offered." };
    fresh.set(vs, { value, at: now });
    lastGood.set(vs, { value, at: now });
    return value;
  } catch (error) {
    const good = lastGood.get(vs);
    if (good && now - good.at < LAST_GOOD_MS && good.value.ok) return { ...good.value, stale: true };
    const reason = error instanceof RateReadError ? error.message : "CoinGecko's USDC price couldn't be read right now.";
    return { ok: false, vs, reason };
  }
}

export function usdcRateDeps(): UsdcRateDeps {
  return { fetch: globalThis.fetch as unknown as CoinGeckoDeps["fetch"], env: process.env, now: () => Date.now() };
}
