// A year of CoinGecko's USDC price in reais or pesos (one fixed route; the client only picks one of
// two currencies). Cached 6 hours, the last good answer kept up to a day and marked stale.
import { FX_CURRENCIES, weekly, type FxCurrency, type FxHistory, type FxPoint } from "../../shared/fx";
import { coinGeckoGet, type CoinGeckoDeps } from "./coingecko-client";

const TTL_MS = 6 * 60 * 60_000;
const LAST_GOOD_MS = 24 * 60 * 60_000;

type Memo = { value: FxHistory; at: number };
const fresh = new Map<FxCurrency, Memo>();
const lastGood = new Map<FxCurrency, Memo>();

export function resetFxCache(): void {
  fresh.clear();
  lastGood.clear();
}

export type FxDeps = CoinGeckoDeps & { now: () => number };

export async function readFxHistory(vs: FxCurrency, deps: FxDeps): Promise<FxHistory> {
  if (!FX_CURRENCIES.includes(vs)) return { ok: false, vs, reason: "That currency isn't offered." };
  const now = deps.now();
  const hit = fresh.get(vs);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  try {
    const body = (await coinGeckoGet(deps, "/coins/usd-coin/market_chart", { vs_currency: vs, days: "365", interval: "daily" }, 15_000)) as { prices?: unknown };
    if (!Array.isArray(body?.prices)) throw new Error("no prices");
    const byDay = new Map<string, number>();
    for (const row of body.prices as unknown[]) {
      const [t, rate] = row as [number, number];
      if (Number.isFinite(t) && Number.isFinite(rate) && rate > 0) byDay.set(new Date(t).toISOString().slice(0, 10), rate);
    }
    const points: FxPoint[] = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, rate]) => ({ day, rate }));
    if (points.length < 30) throw new Error("too few days");
    const value: FxHistory = { ok: true, vs, points: weekly(points), readAt: new Date(now).toISOString(), stale: false, source: "CoinGecko" };
    fresh.set(vs, { value, at: now });
    lastGood.set(vs, { value, at: now });
    return value;
  } catch {
    const good = lastGood.get(vs);
    if (good && now - good.at < LAST_GOOD_MS && good.value.ok) return { ...good.value, stale: true };
    return { ok: false, vs, reason: "CoinGecko's price history couldn't be read right now." };
  }
}

export function fxDeps(): FxDeps {
  return { fetch: globalThis.fetch as unknown as CoinGeckoDeps["fetch"], env: process.env, now: () => Date.now() };
}
