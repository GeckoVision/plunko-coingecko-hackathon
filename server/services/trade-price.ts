import { JITOSOL_MINT, USDC_MINT, WSOL_MINT } from "../../shared/trade";
import type { TradeEnv } from "./trade-config";
import { serverErrorEnglish } from "../../shared/server-errors";

/**
 * The price the $50 cap and the 2% check measure against: CoinGecko's simple price, read by
 * the server. It never comes from the Jupiter quote or from the instruction being checked, so
 * a forged quote cannot also forge the yardstick.
 *
 * Same settings as server/services/coingecko.ts: COINGECKO_API_KEY (pro header, or the demo
 * header with COINGECKO_USE_DEMO=true) and COINGECKO_API_BASE. With no key the keyless public
 * endpoint is used. The key never leaves the server and never appears in an error.
 */

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type TradePrices = {
  /** USD per whole token, by mint. USDC is 1. */
  usd: Record<string, number>;
  source: string;
  fetchedAt: string;
};

export class TradePriceError extends Error {}

const PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const PUBLIC_BASE = "https://api.coingecko.com/api/v3";
/** A price older than this is not a market price any more. */
export const MAX_PRICE_AGE_SECONDS = 600;

const COINGECKO_IDS: Record<string, string> = { solana: WSOL_MINT, "jito-staked-sol": JITOSOL_MINT };

export const PRICE_UNAVAILABLE = serverErrorEnglish("swapPriceUnavailable");

export async function fetchTradePrices(fetch: FetchLike, env: TradeEnv, nowMs: number = Date.now()): Promise<TradePrices> {
  const key = env.COINGECKO_API_KEY?.trim() || env.COINGECKO_PRO_API_KEY?.trim() || "";
  const demo = env.COINGECKO_USE_DEMO === "true";
  const base = (env.COINGECKO_API_BASE?.trim() || (key && !demo ? PRO_BASE : PUBLIC_BASE)).replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(`${base}/simple/price`);
  } catch {
    throw new TradePriceError("The price source is not configured correctly.");
  }
  if (url.protocol !== "https:") throw new TradePriceError("The price source is not configured correctly.");
  url.searchParams.set("ids", Object.keys(COINGECKO_IDS).join(","));
  url.searchParams.set("vs_currencies", "usd");
  url.searchParams.set("include_last_updated_at", "true");
  const headers: Record<string, string> = { accept: "application/json" };
  if (key) headers[demo ? "x-cg-demo-api-key" : "x-cg-pro-api-key"] = key;

  const response = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new TradePriceError(`The price source answered ${response.status}.`);
  const body = (await response.json()) as Record<string, { usd?: unknown; last_updated_at?: unknown } | undefined>;
  const usd: Record<string, number> = { [USDC_MINT]: 1 };
  for (const [id, mint] of Object.entries(COINGECKO_IDS)) {
    const entry = body?.[id];
    const price = Number(entry?.usd);
    const updated = Number(entry?.last_updated_at);
    if (!Number.isFinite(price) || price <= 0) throw new TradePriceError("The price source returned no usable price.");
    if (!Number.isFinite(updated) || nowMs / 1000 - updated > MAX_PRICE_AGE_SECONDS) {
      throw new TradePriceError("The price source returned a stale price.");
    }
    usd[mint] = price;
  }
  return { usd, source: "CoinGecko simple price (server-side)", fetchedAt: new Date(nowMs).toISOString() };
}
