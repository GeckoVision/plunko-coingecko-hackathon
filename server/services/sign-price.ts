// GET /api/sign-price: the market price the phone checks before it asks a wallet to sign.
//
// Until Dec 2026 the phone read CoinGecko's keyless public endpoint itself. That endpoint is
// rate-limited per IP, and a hackathon judge's phone on shared Wi-Fi hit the limit and the check
// failed closed. Now the phone asks this route first. It reads CoinGecko once per cache window
// with Plunko's key and hands back CoinGecko's own answer for three fixed ids, unchanged (price
// and CoinGecko's last_updated_at), so the phone still judges freshness and the USDC peg itself.
// The phone falls back to CoinGecko directly only when this route cannot be reached.
//
// Nothing a client sends becomes part of the upstream URL. The key travels in a header only.
import { coinGeckoGet, type CoinGeckoDeps } from "./coingecko-client";

export const SIGN_PRICE_PATH = "/api/sign-price";
/** The ids the phone's pre-sign check reads: SOL, JitoSOL and USDC. Fixed. */
export const SIGN_PRICE_IDS = ["solana", "jito-staked-sol", "usd-coin"] as const;
/** One CoinGecko read serves every phone for this long. */
export const SIGN_PRICE_TTL_MS = 45_000;

export type SignPriceEntry = { usd: number; last_updated_at: number };
export type SignPriceBody = { source: "CoinGecko"; prices: Record<(typeof SIGN_PRICE_IDS)[number], SignPriceEntry> };
export type SignPriceAnswer = { status: 200; body: SignPriceBody } | { status: 503; body: { ok: false; error: string } };
export type SignPriceDeps = CoinGeckoDeps & { now: () => number };

let memo: { body: SignPriceBody; at: number } | null = null;

export function resetSignPriceCache(): void {
  memo = null;
}

function entryOf(raw: unknown): SignPriceEntry | null {
  const value = raw as { usd?: unknown; last_updated_at?: unknown } | undefined;
  const usd = Number(value?.usd);
  const updated = Number(value?.last_updated_at);
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isFinite(updated) || updated <= 0) return null;
  return { usd, last_updated_at: updated };
}

export async function readSignPrices(deps: SignPriceDeps): Promise<SignPriceAnswer> {
  const now = deps.now();
  if (memo && now - memo.at < SIGN_PRICE_TTL_MS) return { status: 200, body: memo.body };
  try {
    const raw = (await coinGeckoGet(deps, "/simple/price", { ids: SIGN_PRICE_IDS.join(","), vs_currencies: "usd", include_last_updated_at: "true" }, 8_000)) as Record<
      string,
      unknown
    > | null;
    const prices = {} as SignPriceBody["prices"];
    for (const id of SIGN_PRICE_IDS) {
      const entry = entryOf(raw?.[id]);
      if (!entry) throw new Error("incomplete");
      prices[id] = entry;
    }
    const body: SignPriceBody = { source: "CoinGecko", prices };
    memo = { body, at: now };
    return { status: 200, body };
  } catch {
    // No stale fallback here: an old price is exactly what the phone must not sign against.
    memo = null;
    return { status: 503, body: { ok: false, error: "price_unavailable" } };
  }
}

export function signPriceDeps(): SignPriceDeps {
  return { fetch: globalThis.fetch as unknown as CoinGeckoDeps["fetch"], env: process.env, now: () => Date.now() };
}
