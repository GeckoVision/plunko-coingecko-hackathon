// The one CoinGecko client on the server. Every CoinGecko read (USDC today, This week, the
// backtest's daily prices) goes through coinGeckoGet: the pro host and header when
// COINGECKO_API_KEY is set (the demo header with COINGECKO_USE_DEMO=true), the keyless public
// host otherwise. The key travels in a header only: never in a URL, a log line, an error or a
// result. Paths are fixed by the callers; nothing a client sends becomes part of a URL.
import type { FetchLike } from "./trade-price";

export const COINGECKO_PRO = "https://pro-api.coingecko.com/api/v3";
export const COINGECKO_PUBLIC = "https://api.coingecko.com/api/v3";
export const COINGECKO_HOSTS: ReadonlySet<string> = new Set(["pro-api.coingecko.com", "api.coingecko.com"]);

export type CoinGeckoEnv = Record<string, string | undefined>;
export type CoinGeckoDeps = { fetch: FetchLike; env: CoinGeckoEnv };

export class CoinGeckoError extends Error {}

function key(env: CoinGeckoEnv): string {
  return env.COINGECKO_API_KEY?.trim() || env.COINGECKO_PRO_API_KEY?.trim() || "";
}

/** The base URL for this environment: pro with a non-demo key, else the public host. */
export function coinGeckoBase(env: CoinGeckoEnv): string {
  // COINGECKO_API_BASE (a proxy or compatible host) wins when it is an https URL.
  const override = env.COINGECKO_API_BASE?.trim().replace(/\/+$/, "");
  if (override && /^https:\/\//.test(override)) return override;
  return key(env) && env.COINGECKO_USE_DEMO !== "true" ? COINGECKO_PRO : COINGECKO_PUBLIC;
}

/** The auth header for this environment, or none. */
export function coinGeckoHeaders(env: CoinGeckoEnv): Record<string, string> {
  const value = key(env);
  if (!value) return {};
  return { [env.COINGECKO_USE_DEMO === "true" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: value };
}

/** GET a fixed CoinGecko path with query params. Throws CoinGeckoError, whose text never holds the key or the URL. */
export async function coinGeckoGet(deps: CoinGeckoDeps, path: string, params: Record<string, string> = {}, timeoutMs = 15_000): Promise<unknown> {
  if (!path.startsWith("/")) throw new CoinGeckoError("bad CoinGecko path");
  const url = new URL(`${coinGeckoBase(deps.env)}${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await deps.fetch(url.toString(), { headers: { accept: "application/json", ...coinGeckoHeaders(deps.env) }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new CoinGeckoError("CoinGecko could not be reached");
  }
  if (!response.ok) throw new CoinGeckoError(`CoinGecko answered ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new CoinGeckoError("CoinGecko answered with something that is not JSON");
  }
}
