// kobby.news: the News screen the "This week" card opens. The card's sources and rules, widened
// (founder, 12 Dec 2026):
// - "Prices this week": BTC, SOL and USDC from CoinGecko's /coins/markets, price, 7-day change and
//   the 7-day sparkline that call already carries (no second request).
// - "Crypto news": Elfa market events and CoinGecko /news for the same three coins, through the
//   card's code (elfa.ts): the same advice filter, the same cross-source merge naming both, titles
//   as given (trimmed, never rewritten), source, date and link on every item. Up to 20, newest first.
// - "World economy": the weekly brief Plunko writes from a Gecko data run (market-brief.ts), shown
//   between the prices and the headlines: prices, then why, then the news. Its topics pass their own
//   rules (pickBriefTopics); the source hides a brief older than 10 days; with none, it is absent.
// Elfa runs only when KOBBY_ELFA_ENABLED is exactly "on" with a key; keys travel in headers and
// never reach a log line. Caches: Elfa 1 hour, CoinGecko 10 minutes. A section whose read fails
// or comes back empty is left out; nothing is made up to fill it.
import type { BriefTopic } from "../../shared/market-brief";
import { LOCALES } from "../../shared/i18n/locale";
import { redactForLog } from "../_core/errors";
import { coinGeckoGet } from "./coingecko-client";
import { coinGeckoNewsEnabled, readCoinGeckoNews } from "./coingecko-news";
import {
  ADVICE,
  ELFA_TTL_MS,
  SOURCE_ORDER,
  WEEK_PRICES_TTL_MS,
  elfaDeps,
  elfaEnabled,
  httpsLink,
  mergeEvents,
  pickNewsEvents,
  readWeekEvents,
  type CoinSymbol,
  type ElfaDeps,
  type EventSource,
  type NewsCoinRef,
  type WeekEvent,
} from "./elfa";

export const MAX_NEWS = 20;
export const CG_NEWS_TTL_MS = 10 * 60_000;
/** CoinGecko's 7-day sparkline is hourly (about 168 points); every 4th point is plenty for a thumbnail. */
const SPARK_STEP = 4;

/** The screen's coins, in the order the prices show. Elfa entities are matched on these CoinGecko ids. */
export const NEWS_COINS: readonly NewsCoinRef[] = [
  { id: "bitcoin", symbol: "BTC" },
  { id: "solana", symbol: "SOL" },
  { id: "usd-coin", symbol: "USDC" },
];

export type NewsPrice = { symbol: CoinSymbol; priceUsd: number; change7dPct: number | null; sparkline: number[] | null };

/** A world-economy brief: a few topics, each summarised by Plunko from the sources it lists. */
export type WorldBrief = { weekOf: string; readAt: string; topics: readonly BriefTopic[] };

/**
 * A world-economy feed. The first is the weekly Gecko brief (market-brief.ts). `read` returns null
 * when it has nothing current, and throws on failure; either way the section is left out.
 */
export interface MarketBriefSource {
  /** The name the credit line shows, e.g. "Gecko". */
  readonly name: string;
  read(deps: ElfaDeps, now: number): Promise<WorldBrief | null>;
}

export type NewsSection =
  | { kind: "prices"; coins: NewsPrice[]; readAt: string; source: "CoinGecko" }
  | { kind: "crypto"; items: WeekEvent[]; readAt: string; sources: EventSource[] }
  | { kind: "world"; topics: BriefTopic[]; weekOf: string; readAt: string; source: string };

export type News = {
  /** False when no section came back: the screen says so instead of showing an empty page. */
  ok: boolean;
  sections: NewsSection[];
};

type Memo<T> = { value: T; at: number } | null;
let pricesMemo: Memo<{ coins: NewsPrice[]; readAt: string }> = null;
let elfaMemo: Memo<{ events: WeekEvent[]; readAt: string }> = null;
let cgNewsMemo: Memo<{ events: WeekEvent[]; readAt: string }> = null;

export function resetNewsCache(): void {
  pricesMemo = elfaMemo = cgNewsMemo = null;
}

function finite(value: unknown): number | null {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isFinite(n) ? n : null;
}

/** Thin the hourly series to a thumbnail; null when it is too short or carries a bad point. */
export function thinSparkline(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length < 8) return null;
  const points: number[] = [];
  for (let index = 0; index < raw.length; index += SPARK_STEP) {
    const value = finite(raw[index]);
    if (value === null || value <= 0) return null;
    points.push(value);
  }
  const last = finite(raw[raw.length - 1]);
  if ((raw.length - 1) % SPARK_STEP !== 0 && last !== null && last > 0) points.push(last);
  return points;
}

/** Each coin's row from /coins/markets, in NEWS_COINS order; a coin without a usable price is left out. Pure. */
export function pickNewsPrices(rows: unknown): NewsPrice[] {
  if (!Array.isArray(rows)) return [];
  const coins: NewsPrice[] = [];
  for (const coin of NEWS_COINS) {
    const row = rows.find((candidate: { id?: unknown }) => candidate?.id === coin.id) as
      | { current_price?: unknown; price_change_percentage_7d_in_currency?: unknown; sparkline_in_7d?: { price?: unknown } }
      | undefined;
    const price = finite(row?.current_price);
    if (price === null || price <= 0) continue;
    coins.push({
      symbol: coin.symbol,
      priceUsd: price,
      change7dPct: finite(row?.price_change_percentage_7d_in_currency),
      sparkline: thinSparkline(row?.sparkline_in_7d?.price),
    });
  }
  return coins;
}

export async function readNewsPrices(deps: ElfaDeps): Promise<NewsPrice[]> {
  const rows = await coinGeckoGet(deps, "/coins/markets", {
    vs_currency: "usd",
    ids: NEWS_COINS.map((coin) => coin.id).join(","),
    price_change_percentage: "7d",
    sparkline: "true",
  });
  return pickNewsPrices(rows);
}

/**
 * Our own words in a brief (titles, summaries) must not tell anyone to buy or sell. Narrower than
 * ADVICE, which is tuned for headlines: a summary saying a group has "2027 targets" is not advice,
 * and neither is reporting "a sharp sell-off".
 */
const BRIEF_ADVICE = /\b(buy|buying|sell(?!-off)|selling|recommend\w*|should|compr[ae]r?|compre|vend[ae]r?|venda|recomend\w*)\b/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A brief's topics through their own rules, not the 7-day item rule (a weekly brief cites
 * sources up to a week before it, and stays up 10 days): every language has a title and a
 * summary with no advice in it, and the topic has at least one source; every source is https,
 * titled, dated or null, and its title carries no advice word. A topic failing any of these is
 * dropped whole, so no summary shows without the sources it was written from. Pure.
 */
export function pickBriefTopics(raw: readonly BriefTopic[]): BriefTopic[] {
  const kept: BriefTopic[] = [];
  for (const topic of raw) {
    const words = LOCALES.flatMap((locale) => [topic?.title?.[locale], topic?.summary?.[locale]]);
    if (!topic?.id || words.some((text) => typeof text !== "string" || !text.trim() || BRIEF_ADVICE.test(text))) continue;
    const sources = Array.isArray(topic.sources) ? topic.sources : [];
    const sound = sources.every(
      (source) =>
        httpsLink(source?.url) !== null &&
        typeof source.title === "string" &&
        source.title.trim() !== "" &&
        !ADVICE.test(source.title) &&
        typeof source.publisher === "string" &&
        source.publisher.trim() !== "" &&
        (source.date === null || DAY.test(String(source.date))),
    );
    if (sources.length === 0 || !sound) continue;
    kept.push(topic);
  }
  return kept;
}

/**
 * The sections in screen order, each present only with something in it. Pure, so the hiding
 * rules are tested without a network.
 */
export function buildSections(parts: {
  prices: { coins: NewsPrice[]; readAt: string } | null;
  elfa: { events: WeekEvent[]; readAt: string } | null;
  cgNews: { events: WeekEvent[]; readAt: string } | null;
  world: { topics: BriefTopic[]; weekOf: string; readAt: string; source: string } | null;
}): NewsSection[] {
  const sections: NewsSection[] = [];
  if (parts.prices && parts.prices.coins.length > 0) sections.push({ kind: "prices", coins: parts.prices.coins, readAt: parts.prices.readAt, source: "CoinGecko" });
  // Prices, then why they moved, then the headlines.
  if (parts.world && parts.world.topics.length > 0) sections.push({ kind: "world", ...parts.world });
  const items = mergeEvents([parts.elfa?.events ?? [], parts.cgNews?.events ?? []], MAX_NEWS);
  if (items.length > 0) {
    // The older of the two reads, so the stamp never claims fresher news than it is.
    const readAt = [parts.elfa, parts.cgNews].filter((part) => part && part.events.length > 0).map((part) => part!.readAt).sort()[0]!;
    const sources = SOURCE_ORDER.filter((source) => items.some((item) => item.sources.includes(source)));
    sections.push({ kind: "crypto", items, readAt, sources });
  }
  return sections;
}

function warn(what: string, error: unknown): void {
  console.warn(`[kobby] news: ${what} left out: ${redactForLog(error instanceof Error ? error.message : String(error))}`);
}

async function cached<T>(memo: Memo<T>, ttl: number, now: number, read: () => Promise<T>, save: (memo: Memo<T>) => void, what: string): Promise<T | null> {
  if (memo && now - memo.at < ttl) return memo.value;
  try {
    const value = await read();
    save({ value, at: now });
    return value;
  } catch (error) {
    warn(what, error);
    return null;
  }
}

export async function getNews(deps: ElfaDeps = elfaDeps(), worldSources: readonly MarketBriefSource[] = []): Promise<News> {
  const now = deps.now();
  const readAt = new Date(now).toISOString();
  const [prices, elfa, cgNews, world] = await Promise.all([
    cached(pricesMemo, WEEK_PRICES_TTL_MS, now, async () => ({ coins: await readNewsPrices(deps), readAt }), (m) => (pricesMemo = m), "CoinGecko prices"),
    elfaEnabled(deps.env)
      ? cached(elfaMemo, ELFA_TTL_MS, now, async () => ({ events: await readWeekEvents(deps, NEWS_COINS, MAX_NEWS), readAt }), (m) => (elfaMemo = m), "Elfa events")
      : Promise.resolve(null),
    coinGeckoNewsEnabled(deps.env)
      ? cached(
          cgNewsMemo,
          CG_NEWS_TTL_MS,
          now,
          async () => ({ events: pickNewsEvents(await readCoinGeckoNews(deps, NEWS_COINS, now), NEWS_COINS), readAt }),
          (m) => (cgNewsMemo = m),
          "CoinGecko news",
        )
      : Promise.resolve(null),
    readWorld(deps, worldSources, now),
  ]);
  const sections = buildSections({ prices, elfa, cgNews, world });
  return { ok: sections.length > 0, sections };
}

/** The first source with a current brief that keeps at least one topic; null when none does. */
async function readWorld(
  deps: ElfaDeps,
  sources: readonly MarketBriefSource[],
  now: number,
): Promise<{ topics: BriefTopic[]; weekOf: string; readAt: string; source: string } | null> {
  for (const source of sources) {
    try {
      const brief = await source.read(deps, now);
      const topics = brief ? pickBriefTopics(brief.topics) : [];
      if (brief && topics.length > 0) return { topics, weekOf: brief.weekOf, readAt: brief.readAt, source: source.name };
    } catch (error) {
      warn(`world source ${source.name}`, error);
    }
  }
  return null;
}
