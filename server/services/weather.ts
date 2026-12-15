// kobby.weather: SOL's last 30 days as sunny / breezy / stormy, computed from real daily closes.
// One fixed CoinGecko route (market_chart/range for "solana"); nothing from the client reaches a
// URL. The key travels in a header, never in a URL, a log line or a result. When CoinGecko does
// not answer, the bundled snapshot series is used and the result says "snapshot".
import { DROP } from "../../shared/drop-replays";
import { WEATHER, WEATHER_NOTE, WEATHER_THRESHOLDS, weatherFromSeries, type WeatherReading } from "../../shared/weather";
import { redactForLog } from "../_core/errors";
import { toDaily } from "./backtest-math";
import { cached } from "./cache";
import type { FetchLike } from "./trade-price";

const COINGECKO_PRO = "https://pro-api.coingecko.com/api/v3";
const COINGECKO_PUBLIC = "https://api.coingecko.com/api/v3";
const ALLOWED_HOSTS = new Set(["pro-api.coingecko.com", "api.coingecko.com"]);
const TIMEOUT_MS = 10_000;
export const WEATHER_TTL_MS = 60 * 60_000;
/** A few extra days so a missing day still leaves 31 closes. */
const FETCH_DAYS = 35;

export interface WeatherDeps {
  fetch: FetchLike;
  env: Readonly<Record<string, string | undefined>>;
  now: Date;
}

export interface WeatherResult extends WeatherReading {
  label: string;
  headline: string;
  body: string;
  icon: (typeof WEATHER)[keyof typeof WEATHER]["icon"];
  /** First and last day of the closes used (UTC). */
  from: string;
  to: string;
  mode: "live" | "snapshot";
  source: { label: string; url: string; fetchedAt: string };
  thresholds: typeof WEATHER_THRESHOLDS;
  note: string;
}

class WeatherUpstreamError extends Error {}

interface Closes {
  days: string[];
  closes: number[];
}

async function liveCloses(deps: WeatherDeps): Promise<Closes> {
  const key = deps.env.COINGECKO_API_KEY?.trim() || deps.env.COINGECKO_PRO_API_KEY?.trim() || "";
  const demo = deps.env.COINGECKO_USE_DEMO === "true";
  const base = key && !demo ? COINGECKO_PRO : COINGECKO_PUBLIC;
  const to = Math.floor(deps.now.getTime() / 1000);
  const from = to - FETCH_DAYS * 86_400;
  const url = `${base}/coins/solana/market_chart/range?vs_currency=usd&from=${from}&to=${to}`;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) throw new WeatherUpstreamError("host not allowed");
  const headers: Record<string, string> = { accept: "application/json" };
  if (key) headers[demo ? "x-cg-demo-api-key" : "x-cg-pro-api-key"] = key;
  const response = await deps.fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new WeatherUpstreamError(`upstream status ${response.status}`);
  const body = (await response.json()) as { prices?: unknown };
  if (!Array.isArray(body?.prices)) throw new WeatherUpstreamError("no prices in the response");
  const points = toDaily(body.prices.map((row: unknown) => ({ t: Number((row as unknown[])?.[0]), value: Number((row as unknown[])?.[1]) })));
  return { days: points.map((p) => p.day), closes: points.map((p) => p.value) };
}

function shape(reading: WeatherReading, closes: Closes, mode: WeatherResult["mode"], source: WeatherResult["source"]): WeatherResult {
  const info = WEATHER[reading.state];
  const used = closes.days.slice(-(reading.days + 1));
  return {
    ...reading,
    label: info.label,
    headline: info.headline,
    body: info.body,
    icon: info.icon,
    from: used[0],
    to: used[used.length - 1],
    mode,
    source,
    thresholds: WEATHER_THRESHOLDS,
    note: WEATHER_NOTE,
  };
}

/** The bundled CoinGecko snapshot of SOL daily closes. */
export function snapshotWeather(): WeatherResult {
  const closes = { days: DROP.solDaily.t, closes: DROP.solDaily.usd };
  const reading = weatherFromSeries(closes.closes);
  if (!reading) throw new Error("The bundled SOL snapshot is too short for the weather.");
  return shape(reading, closes, "snapshot", {
    label: `CoinGecko solana daily price (USD), bundled snapshot of ${DROP.fetchedAt.slice(0, 10)}`,
    url: "https://www.coingecko.com/en/coins/solana",
    fetchedAt: DROP.fetchedAt,
  });
}

export async function getWeather(deps: WeatherDeps): Promise<WeatherResult> {
  try {
    return await cached("weather:solana", WEATHER_TTL_MS, async () => {
      const closes = await liveCloses(deps);
      const reading = weatherFromSeries(closes.closes);
      if (!reading) throw new WeatherUpstreamError("too few daily closes");
      return shape(reading, closes, "live", {
        label: "CoinGecko solana daily price (USD)",
        url: "https://www.coingecko.com/en/coins/solana",
        fetchedAt: deps.now.toISOString().replace(/\.\d{3}Z$/, "Z"),
      });
    });
  } catch (error) {
    console.warn(`[kobby] weather: ${redactForLog(error instanceof Error ? error.message : String(error))}`);
    return snapshotWeather();
  }
}

export function weatherDeps(): WeatherDeps {
  return { fetch: fetch as unknown as FetchLike, env: process.env, now: new Date() };
}
