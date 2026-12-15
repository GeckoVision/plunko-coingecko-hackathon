// kobby.usdcPrice and kobby.ptaxRate: "is my dollar still a dollar", and what a dollar costs in
// reais. USDC's price in USD and BRL comes from CoinGecko's simple price (one fixed route, read
// on the server; the key, when set, travels in a header and never in a URL, a log line or a
// result). The official rate is Banco Central's PTAX (SGS series 1), keyless. Each is cached a
// short while; after a failure the last good reading is served for up to 30 minutes, marked
// stale, and after that the answer is ok: false so the app hides the line. Never a made-up number.
import { redactForLog } from "../_core/errors";
import { coinGeckoGet } from "./coingecko-client";
import type { FetchLike } from "./trade-price";

const BCB_PTAX = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json";

/** A fresh read is reused this long. */
export const USDC_PRICE_TTL_MS = 60_000;
export const PTAX_TTL_MS = 60 * 60_000;
/** After a failure, the last good reading is shown (marked stale) for this long, then hidden. */
export const LAST_GOOD_MAX_MS = 30 * 60_000;
/** PTAX is one figure a day, shown with its own date: yesterday's is still the official rate. */
export const PTAX_LAST_GOOD_MAX_MS = 20 * 60 * 60_000;
/** After Banco Central fails, wait this long before asking again, so a Home open never hangs on it. */
export const PTAX_RETRY_AFTER_MS = 10 * 60_000;
const PTAX_TIMEOUT_MS = 4_000;
/** CoinGecko's own last_updated_at older than this marks the price stale. */
export const PRICE_STALE_AFTER_MS = 15 * 60_000;

export type UsdcPrice =
  | { ok: true; usd: number; brl: number | null; readAt: string; stale: boolean; source: "CoinGecko" }
  | { ok: false; usd: null; brl: null; readAt: null; stale: false; source: "CoinGecko" };

export type PtaxRate =
  | { ok: true; brl: number; day: string; stale: boolean; source: "Banco Central do Brasil" }
  | { ok: false; brl: null; day: null; stale: false; source: "Banco Central do Brasil" };

export type PriceDeps = {
  fetch: FetchLike;
  env: Record<string, string | undefined>;
  now: () => number;
};

export function priceDeps(): PriceDeps {
  return { fetch: globalThis.fetch as unknown as FetchLike, env: process.env, now: () => Date.now() };
}

const USDC_UNAVAILABLE: UsdcPrice = { ok: false, usd: null, brl: null, readAt: null, stale: false, source: "CoinGecko" };
const PTAX_UNAVAILABLE: PtaxRate = { ok: false, brl: null, day: null, stale: false, source: "Banco Central do Brasil" };

class PriceReadError extends Error {}

type Memo<T> = { value: T; at: number } | null;
let usdcFresh: Memo<UsdcPrice> = null;
let usdcLastGood: Memo<UsdcPrice> = null;
let ptaxFresh: Memo<PtaxRate> = null;
let ptaxLastGood: Memo<PtaxRate> = null;
let ptaxFailedAt: number | null = null;

/** Tests start from an empty cache. */
export function resetPriceCache(): void {
  usdcFresh = usdcLastGood = null;
  ptaxFresh = ptaxLastGood = null;
  ptaxFailedAt = null;
}

async function readJson(deps: PriceDeps, url: string, headers: Record<string, string>, timeoutMs = 10_000): Promise<unknown> {
  const response = await deps.fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new PriceReadError(`upstream status ${response.status}`);
  return response.json();
}

/** One read of CoinGecko's simple price for usd-coin in USD and BRL. Throws on anything unusable. */
export async function readUsdcPrice(deps: PriceDeps): Promise<UsdcPrice & { ok: true }> {
  const body = (await coinGeckoGet(deps, "/simple/price", { ids: "usd-coin", vs_currencies: "usd,brl", include_last_updated_at: "true" }, 10_000)) as {
    "usd-coin"?: { usd?: unknown; brl?: unknown; last_updated_at?: unknown };
  } | null;
  const entry = body?.["usd-coin"];
  const usd = Number(entry?.usd);
  // A real depeg is shown as it is; only a number no market could produce is refused.
  if (!Number.isFinite(usd) || usd <= 0 || usd >= 2) throw new PriceReadError("no usable USD price");
  const brlRaw = Number(entry?.brl);
  const brl = Number.isFinite(brlRaw) && brlRaw > 0.5 && brlRaw < 100 ? brlRaw : null;
  const updated = Number(entry?.last_updated_at);
  const nowMs = deps.now();
  const updatedMs = Number.isFinite(updated) && updated > 0 ? Math.min(updated * 1000, nowMs) : nowMs;
  return {
    ok: true,
    usd,
    brl,
    readAt: new Date(updatedMs).toISOString(),
    stale: nowMs - updatedMs > PRICE_STALE_AFTER_MS,
    source: "CoinGecko",
  };
}

/** One read of Banco Central's latest PTAX (reais per dollar, selling). */
export async function readPtax(deps: PriceDeps): Promise<PtaxRate & { ok: true }> {
  const rows = await readJson(deps, BCB_PTAX, {}, PTAX_TIMEOUT_MS);
  const row = Array.isArray(rows) ? (rows[rows.length - 1] as { data?: unknown; valor?: unknown } | undefined) : undefined;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(row?.data ?? ""));
  const brl = Number(row?.valor);
  if (!match || !Number.isFinite(brl) || brl <= 0.5 || brl >= 100) throw new PriceReadError("no usable PTAX");
  return { ok: true, brl, day: `${match[3]}-${match[2]}-${match[1]}`, stale: false, source: "Banco Central do Brasil" };
}

function warn(what: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  console.warn(`[kobby] ${what} unavailable: ${redactForLog(detail)}`);
}

export async function getUsdcPrice(deps: PriceDeps = priceDeps()): Promise<UsdcPrice> {
  const now = deps.now();
  if (usdcFresh && now - usdcFresh.at < USDC_PRICE_TTL_MS) return usdcFresh.value;
  try {
    const value = await readUsdcPrice(deps);
    usdcFresh = usdcLastGood = { value, at: now };
    return value;
  } catch (error) {
    warn("usdc price", error);
    usdcFresh = null;
    if (usdcLastGood && usdcLastGood.value.ok && now - usdcLastGood.at < LAST_GOOD_MAX_MS) return { ...usdcLastGood.value, stale: true };
    return USDC_UNAVAILABLE;
  }
}

export async function getPtaxRate(deps: PriceDeps = priceDeps()): Promise<PtaxRate> {
  const now = deps.now();
  if (ptaxFresh && now - ptaxFresh.at < PTAX_TTL_MS) return ptaxFresh.value;
  if (ptaxFailedAt !== null && now - ptaxFailedAt < PTAX_RETRY_AFTER_MS) return ptaxFallback(now);
  try {
    const value = await readPtax(deps);
    ptaxFresh = ptaxLastGood = { value, at: now };
    ptaxFailedAt = null;
    return value;
  } catch (error) {
    warn("ptax", error);
    ptaxFresh = null;
    ptaxFailedAt = now;
    return ptaxFallback(now);
  }
}

/** The last good PTAX, marked stale (it carries its own day), else nothing to show. */
function ptaxFallback(now: number): PtaxRate {
  if (ptaxLastGood && ptaxLastGood.value.ok && now - ptaxLastGood.at < PTAX_LAST_GOOD_MAX_MS) return { ...ptaxLastGood.value, stale: true };
  return PTAX_UNAVAILABLE;
}
