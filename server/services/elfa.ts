// kobby.weekNews: "This week" for USDC, credited "News by Gecko, from …":
// - CoinGecko (/coins/markets): each coin's price and its change over 7 days.
// - Events from two sources, merged by Gecko (founder, 11 Dec 2026): Elfa (/v3/entities,
//   /v3/events, eventClass "market" only) and CoinGecko's /news (coingecko-news.ts). The same story
//   from both shows once and names both. Up to 3, newest first, title as given (trimmed), its date
//   and its link. Trader calls, price targets and anything that tells someone to act are dropped.
//   No LLM rewrites a title.
// Elfa runs only when KOBBY_ELFA_ENABLED is exactly "on" and ELFA_API_KEY is set on the server.
// The key travels in a header, never in a URL, a log line or a result. Elfa is cached 1 hour,
// CoinGecko 10 minutes. On failure or when off, that part is left out (the app hides it); a
// figure is never made up.
import { redactForLog } from "../_core/errors";
import { coinGeckoGet, type CoinGeckoEnv } from "./coingecko-client";
import { coinGeckoNewsEnabled, readCoinGeckoNews, type RawNewsEvent } from "./coingecko-news";
import type { FetchLike } from "./trade-price";

export const ELFA_BASE = "https://api.elfa.ai";
export const ELFA_TTL_MS = 60 * 60_000;
export const WEEK_PRICES_TTL_MS = 10 * 60_000;
export const MAX_EVENTS = 3;
const WEEK_SECONDS = 7 * 86_400;
const TITLE_MAX = 160;

/**
 * The card's coin, joined to Elfa on CoinGecko's id (Elfa's entities carry it). USDC only: the
 * card sits on a saver's Home and Baskets, and a SOL price or SOL news is off-target there
 * (roast 1.0.7, founder 12 Dec 2026). The News screen keeps its own wider list (news.ts).
 */
export const WEEK_COINS = [{ id: "usd-coin", symbol: "USDC" }] as const;
/** Every coin a news read may name: the card's USDC, and SOL and Bitcoin for the News screen. */
export type CoinSymbol = "SOL" | "USDC" | "BTC";
export type NewsCoinRef = { readonly id: string; readonly symbol: CoinSymbol };

/** A title that tells someone what to do, or names a target, is advice by proxy and is dropped. */
export const ADVICE = /\b(buy|buying|sell|selling|long|short|shorts|longs|target|targets|recommend\w*|should|dca|accumulat\w*|entry|take profit|good time|wait)\b/i;

export type WeekCoin = { symbol: CoinSymbol; priceUsd: number; change7dPct: number | null };
export type EventSource = "Elfa" | "CoinGecko";
/** `sources`: every source that carried this story; two names mean two sources agree it happened. */
export type WeekEvent = { id: string; coin: CoinSymbol; title: string; at: string; link: string | null; sources: EventSource[] };

export type WeekNews = {
  /** False when neither source answered: the app hides the card. */
  ok: boolean;
  coins: WeekCoin[];
  pricesReadAt: string | null;
  priceSource: "CoinGecko";
  events: WeekEvent[];
  eventsReadAt: string | null;
  /** The sources behind the events shown, in a fixed order, for the credit line. */
  newsSources: EventSource[];
};

export type ElfaDeps = { fetch: FetchLike; env: CoinGeckoEnv & { ELFA_API_KEY?: string; KOBBY_ELFA_ENABLED?: string }; now: () => number };

export function elfaDeps(): ElfaDeps {
  return { fetch: globalThis.fetch as unknown as FetchLike, env: process.env, now: () => Date.now() };
}

/** Exactly "on" turns Elfa on; anything else, or no key, leaves it off. */
export function elfaEnabled(env: ElfaDeps["env"]): boolean {
  return env.KOBBY_ELFA_ENABLED === "on" && Boolean(env.ELFA_API_KEY?.trim());
}

class ElfaError extends Error {}

type Memo<T> = { value: T; at: number } | null;
let pricesMemo: Memo<{ coins: WeekCoin[]; readAt: string }> = null;
let eventsMemo: Memo<{ events: WeekEvent[]; readAt: string }> = null;
let cgNewsMemo: Memo<{ events: WeekEvent[]; readAt: string }> = null;

export function resetWeekNewsCache(): void {
  pricesMemo = eventsMemo = cgNewsMemo = null;
}

async function elfaGet(deps: ElfaDeps, path: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(`${ELFA_BASE}${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await deps.fetch(url.toString(), {
      headers: { accept: "application/json", "x-elfa-api-key": deps.env.ELFA_API_KEY?.trim() ?? "" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ElfaError("Elfa could not be reached");
  }
  if (!response.ok) throw new ElfaError(`Elfa answered ${response.status}`);
  return response.json();
}

/** The card's coins' price and 7-day change from CoinGecko's /coins/markets. */
export async function readWeekPrices(deps: ElfaDeps): Promise<WeekCoin[]> {
  const rows = await coinGeckoGet(deps, "/coins/markets", {
    vs_currency: "usd",
    ids: WEEK_COINS.map((coin) => coin.id).join(","),
    price_change_percentage: "7d",
  });
  if (!Array.isArray(rows)) throw new ElfaError("CoinGecko markets answer is not a list");
  const coins: WeekCoin[] = [];
  for (const coin of WEEK_COINS) {
    const row = rows.find((candidate: { id?: unknown }) => candidate?.id === coin.id) as { current_price?: unknown; price_change_percentage_7d_in_currency?: unknown } | undefined;
    const price = Number(row?.current_price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const change = Number(row?.price_change_percentage_7d_in_currency);
    coins.push({ symbol: coin.symbol, priceUsd: price, change7dPct: row?.price_change_percentage_7d_in_currency === null || !Number.isFinite(change) ? null : change });
  }
  if (coins.length === 0) throw new ElfaError("CoinGecko returned no usable price");
  return coins;
}

export function trimTitle(raw: string): string {
  const title = raw.replace(/\s+/g, " ").trim();
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title;
}

export function httpsLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

/** Keep market events only, drop advice, newest first, at most `limit` (3 on the card). Pure, so it is tested alone. */
export function pickMarketEvents(raw: { coin: CoinSymbol; event: unknown }[], limit: number = MAX_EVENTS): WeekEvent[] {
  const seen = new Set<string>();
  const kept: WeekEvent[] = [];
  for (const { coin, event } of raw) {
    const item = event as { id?: unknown; eventClass?: unknown; alertTitle?: unknown; firstSeenAt?: unknown; citedSources?: { link?: unknown }[] } | null;
    if (!item || item.eventClass !== "market") continue;
    const id = String(item.id ?? "");
    const title = typeof item.alertTitle === "string" ? trimTitle(item.alertTitle) : "";
    const seconds = Number(item.firstSeenAt);
    if (!id || seen.has(id) || !title || ADVICE.test(title) || !Number.isFinite(seconds)) continue;
    seen.add(id);
    kept.push({ id, coin, title, at: new Date(seconds * 1000).toISOString(), link: httpsLink(item.citedSources?.[0]?.link), sources: ["Elfa"] });
  }
  return kept.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Elfa's market events for the coins (USDC on the card) over the last 7 days. */
export async function readWeekEvents(deps: ElfaDeps, coins: readonly NewsCoinRef[] = WEEK_COINS, limit: number = MAX_EVENTS): Promise<WeekEvent[]> {
  const from = String(Math.floor(deps.now() / 1000) - WEEK_SECONDS);
  const raw: { coin: CoinSymbol; event: unknown }[] = [];
  for (const coin of coins) {
    const found = (await elfaGet(deps, "/v3/entities", { q: coin.symbol, limit: "5" })) as { entities?: { id?: unknown; externalIds?: { coingeckoId?: unknown } }[] };
    // Matched on CoinGecko's id, never on the symbol alone (a symbol can belong to several entities).
    const entity = found?.entities?.find((candidate) => candidate?.externalIds?.coingeckoId === coin.id);
    if (!entity || typeof entity.id !== "string") continue;
    const answer = (await elfaGet(deps, "/v3/events", { entityIds: entity.id, from, limit: "10" })) as { events?: unknown[] };
    for (const event of answer?.events ?? []) raw.push({ coin: coin.symbol, event });
  }
  return pickMarketEvents(raw, limit);
}

/** CoinGecko news through the same filters as Elfa's events: trimmed, no advice, one per link. */
export function pickNewsEvents(raw: RawNewsEvent[], coins: readonly NewsCoinRef[] = WEEK_COINS): WeekEvent[] {
  const seen = new Set<string>();
  const kept: WeekEvent[] = [];
  for (const item of raw) {
    const coin = coins.find((candidate) => candidate.symbol === item.coin)?.symbol;
    const title = trimTitle(item.title);
    if (!coin || seen.has(item.id) || !title || ADVICE.test(title)) continue;
    seen.add(item.id);
    kept.push({ id: item.id, coin, title, at: item.at, link: item.link, sources: ["CoinGecko"] });
  }
  return kept;
}

function words(title: string): Set<string> {
  return new Set(title.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 2));
}

/** Two titles tell the same story when most of their words match (Jaccard 0.6 or more). */
export function sameStory(a: string, b: string): boolean {
  const left = words(a);
  const right = words(b);
  if (left.size === 0 || right.size === 0) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared) >= 0.6;
}

export const SOURCE_ORDER: readonly EventSource[] = ["Elfa", "CoinGecko"];

/**
 * Gecko's merge: one entry per story (the first source's wording and link), naming every source.
 * Which 3 show: stories two sources agree on first, then one source at a time in turn, each its
 * newest, so a busy source never crowds the other out (live, 11 Dec 2026: three general CoinGecko
 * articles from the morning pushed every Elfa event off the card). Shown newest first. `limit` is
 * 3 on the card and larger on the News screen.
 */
export function mergeEvents(lists: WeekEvent[][], limit: number = MAX_EVENTS): WeekEvent[] {
  const merged: WeekEvent[] = [];
  for (const event of lists.flat()) {
    const twin = merged.find((kept) => kept.coin === event.coin && sameStory(kept.title, event.title));
    if (!twin) {
      merged.push({ ...event, sources: [...event.sources] });
      continue;
    }
    for (const source of event.sources) if (!twin.sources.includes(source)) twin.sources.push(source);
    twin.sources.sort((a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b));
    if (!twin.link) twin.link = event.link;
  }
  const newest = (a: WeekEvent, b: WeekEvent) => b.at.localeCompare(a.at);
  const chosen = merged.filter((event) => event.sources.length > 1).sort(newest).slice(0, limit);
  const queues = SOURCE_ORDER.map((source) => merged.filter((event) => event.sources.length === 1 && event.sources[0] === source).sort(newest));
  while (chosen.length < limit && queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next && chosen.length < limit) chosen.push(next);
    }
  }
  return chosen.sort(newest);
}

function warn(what: string, error: unknown): void {
  console.warn(`[kobby] weekNews: ${what} left out: ${redactForLog(error instanceof Error ? error.message : String(error))}`);
}

export async function getWeekNews(deps: ElfaDeps = elfaDeps()): Promise<WeekNews> {
  const now = deps.now();
  let prices = pricesMemo && now - pricesMemo.at < WEEK_PRICES_TTL_MS ? pricesMemo.value : null;
  if (!prices) {
    try {
      prices = { coins: await readWeekPrices(deps), readAt: new Date(now).toISOString() };
      pricesMemo = { value: prices, at: now };
    } catch (error) {
      warn("CoinGecko prices", error);
    }
  }
  let events: { events: WeekEvent[]; readAt: string } | null = null;
  if (elfaEnabled(deps.env)) {
    events = eventsMemo && now - eventsMemo.at < ELFA_TTL_MS ? eventsMemo.value : null;
    if (!events) {
      try {
        events = { events: await readWeekEvents(deps), readAt: new Date(now).toISOString() };
        eventsMemo = { value: events, at: now };
      } catch (error) {
        warn("Elfa events", error);
      }
    }
  }
  let cgNews: { events: WeekEvent[]; readAt: string } | null = null;
  if (coinGeckoNewsEnabled(deps.env)) {
    cgNews = cgNewsMemo && now - cgNewsMemo.at < ELFA_TTL_MS ? cgNewsMemo.value : null;
    if (!cgNews) {
      try {
        cgNews = { events: pickNewsEvents(await readCoinGeckoNews(deps, WEEK_COINS, now)), readAt: new Date(now).toISOString() };
        cgNewsMemo = { value: cgNews, at: now };
      } catch (error) {
        warn("CoinGecko news", error);
      }
    }
  }
  const eventList = mergeEvents([events?.events ?? [], cgNews?.events ?? []]);
  const readTimes = [events, cgNews].filter((part) => part && part.events.length > 0).map((part) => part!.readAt);
  return {
    ok: Boolean(prices) || eventList.length > 0,
    coins: prices?.coins ?? [],
    pricesReadAt: prices?.readAt ?? null,
    priceSource: "CoinGecko",
    events: eventList,
    // The older of the two reads, so the stamp never claims fresher news than it is.
    eventsReadAt: eventList.length > 0 ? (readTimes.sort()[0] ?? null) : null,
    newsSources: SOURCE_ORDER.filter((source) => eventList.some((event) => event.sources.includes(source))),
  };
}
