// kobby.news: the News screen's server side, through light fakes (one fetch, no network).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WeekEvent } from "../server/services/elfa";
import {
  MAX_NEWS,
  buildSections,
  getNews,
  pickNewsPrices,
  resetNewsCache,
  thinSparkline,
  type MarketBriefSource,
} from "../server/services/news";
import type { FetchLike } from "../server/services/trade-price";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const hourly = (start: number) => Array.from({ length: 168 }, (_, i) => start + i);
const markets = [
  { id: "bitcoin", current_price: 101_000, price_change_percentage_7d_in_currency: 2.5, sparkline_in_7d: { price: hourly(100_000) } },
  { id: "solana", current_price: 140, price_change_percentage_7d_in_currency: -3.1, sparkline_in_7d: { price: hourly(130) } },
  { id: "usd-coin", current_price: 0.9999, price_change_percentage_7d_in_currency: null },
];
const ENTITY: Record<string, string> = { BTC: "btc-e", SOL: "sol-e", USDC: "usdc-e" };
const CG_ID: Record<string, string> = { BTC: "bitcoin", SOL: "solana", USDC: "usd-coin" };

function elfaEvent(id: string, title: string, daysAgo: number, eventClass = "market") {
  return { id, eventClass, alertTitle: title, firstSeenAt: (NOW - daysAgo * 86_400_000) / 1000, citedSources: [{ link: `https://x.com/s/${id}` }] };
}

const elfaByEntity: Record<string, unknown[]> = {
  "btc-e": [elfaEvent("b1", "Bitcoin ETF records largest weekly inflow", 1), elfaEvent("b2", "Traders should buy BTC now", 0.1), elfaEvent("b3", "Whale call on BTC", 0.2, "call")],
  "sol-e": [elfaEvent("s1", "Solana network upgrade goes live", 2)],
  "usdc-e": [],
};

const cgNewsByCoin: Record<string, unknown[]> = {
  bitcoin: [
    { title: "Bitcoin ETF records largest weekly inflow ever", url: "https://news.example/btc-etf", posted_at: iso(0.9), type: "news" },
    { title: "Bitcoin miners move coins to exchanges", url: "https://news.example/miners", posted_at: iso(3), type: "news" },
  ],
  solana: [{ title: "Solana DEX volume tops a record", url: "https://news.example/dex", posted_at: iso(0.5), type: "news" }],
  "usd-coin": [{ title: "Circle adds USDC on a new chain", url: "https://news.example/usdc", posted_at: iso(4), type: "news" }],
};

function fake(options: { cgStatus?: number; elfaStatus?: number } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const parsed = new URL(url);
    const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
    if (parsed.hostname.endsWith("coingecko.com")) {
      if (options.cgStatus && options.cgStatus !== 200) return reply(options.cgStatus, {});
      if (parsed.pathname.endsWith("/coins/markets")) return reply(200, markets);
      if (parsed.pathname.endsWith("/news")) return reply(200, cgNewsByCoin[parsed.searchParams.get("coin_id") ?? ""] ?? []);
    }
    if (options.elfaStatus && options.elfaStatus !== 200) return reply(options.elfaStatus, {});
    if (parsed.pathname === "/v3/entities") {
      const q = parsed.searchParams.get("q") ?? "";
      return reply(200, { entities: [{ id: "wrong", externalIds: { coingeckoId: "other" } }, { id: ENTITY[q], externalIds: { coingeckoId: CG_ID[q] } }] });
    }
    if (parsed.pathname === "/v3/events") return reply(200, { events: elfaByEntity[parsed.searchParams.get("entityIds") ?? ""] ?? [] });
    return reply(404, {});
  };
  return { fetch, calls };
}

const ALL_ON = { KOBBY_ELFA_ENABLED: "on", ELFA_API_KEY: "elfa-secret-1", COINGECKO_PRO_API_KEY: "cg-secret-1" };

describe("kobby.news", () => {
  let clock = NOW;
  const deps = (fetch: FetchLike, env: Record<string, string> = ALL_ON) => ({ fetch, env, now: () => clock });

  beforeEach(() => {
    resetNewsCache();
    clock = NOW;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows prices for BTC, SOL and USDC, then crypto news merged across sources, no world section without a source", async () => {
    const { fetch, calls } = fake();
    const news = await getNews(deps(fetch));
    expect(news.ok).toBe(true);
    expect(news.sections.map((s) => s.kind)).toEqual(["prices", "crypto"]);
    const prices = news.sections[0];
    if (prices.kind !== "prices") throw new Error("prices first");
    expect(prices.coins.map((c) => c.symbol)).toEqual(["BTC", "SOL", "USDC"]);
    expect(prices.coins[2]).toMatchObject({ change7dPct: null, sparkline: null });
    expect(prices.coins[0].sparkline?.length).toBeGreaterThan(30);
    const markets = calls.find((c) => c.url.includes("/coins/markets"));
    expect(new URL(markets!.url).searchParams.get("ids")).toBe("bitcoin,solana,usd-coin");
    expect(new URL(markets!.url).searchParams.get("sparkline")).toBe("true");

    const crypto = news.sections[1];
    if (crypto.kind !== "crypto") throw new Error("crypto second");
    // Advice ("should buy") and non-market calls are dropped; the ETF story from both sources shows once, naming both.
    expect(crypto.items.map((i) => i.title)).not.toContain("Traders should buy BTC now");
    expect(crypto.items.some((i) => i.id === "b3")).toBe(false);
    const etf = crypto.items.filter((i) => /ETF/.test(i.title));
    expect(etf).toHaveLength(1);
    expect(etf[0]).toMatchObject({ title: "Bitcoin ETF records largest weekly inflow", sources: ["Elfa", "CoinGecko"] });
    // Every item carries its source, date and link; newest first; titles as given.
    for (const item of crypto.items) {
      expect(item.sources.length).toBeGreaterThan(0);
      expect(item.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(item.link).toMatch(/^https:\/\//);
    }
    expect([...crypto.items].sort((a, b) => b.at.localeCompare(a.at))).toEqual(crypto.items);
    expect(crypto.items.map((i) => i.coin)).toEqual(expect.arrayContaining(["BTC", "SOL", "USDC"]));
    expect(crypto.sources).toEqual(["Elfa", "CoinGecko"]);
  });

  it("finds Bitcoin in Elfa by CoinGecko's id and keeps every key in a header", async () => {
    const { fetch, calls } = fake();
    await getNews(deps(fetch));
    const eventCalls = calls.filter((c) => new URL(c.url).pathname === "/v3/events");
    expect(eventCalls.map((c) => new URL(c.url).searchParams.get("entityIds"))).toEqual(["btc-e", "sol-e", "usdc-e"]);
    for (const call of calls) {
      expect(call.url).not.toContain("elfa-secret-1");
      expect(call.url).not.toContain("cg-secret-1");
    }
    expect(eventCalls[0].headers["x-elfa-api-key"]).toBe("elfa-secret-1");
  });

  it("Elfa off calls Elfa never; the news then comes from CoinGecko alone", async () => {
    const { fetch, calls } = fake();
    const news = await getNews(deps(fetch, { COINGECKO_PRO_API_KEY: "cg" }));
    expect(calls.some((c) => c.url.includes("elfa.ai"))).toBe(false);
    const crypto = news.sections.find((s) => s.kind === "crypto");
    expect(crypto && crypto.kind === "crypto" ? crypto.sources : []).toEqual(["CoinGecko"]);
  });

  it("a failed source hides its section, never fills it; all failed means ok false", async () => {
    const cgDown = await getNews(deps(fake({ cgStatus: 500 }).fetch));
    expect(cgDown.sections.map((s) => s.kind)).toEqual(["crypto"]);
    resetNewsCache();
    const allDown = await getNews(deps(fake({ cgStatus: 500, elfaStatus: 500 }).fetch));
    expect(allDown).toEqual({ ok: false, sections: [] });
  });

  it("caches CoinGecko 10 minutes and Elfa an hour", async () => {
    const { fetch, calls } = fake();
    await getNews(deps(fetch));
    const count = (host: string) => calls.filter((c) => c.url.includes(host)).length;
    const cg = count("coingecko");
    const elfa = count("elfa.ai");
    clock = NOW + 9 * 60_000;
    await getNews(deps(fetch));
    expect([count("coingecko"), count("elfa.ai")]).toEqual([cg, elfa]);
    clock = NOW + 11 * 60_000;
    await getNews(deps(fetch));
    expect(count("coingecko")).toBe(cg * 2);
    expect(count("elfa.ai")).toBe(elfa);
    clock = NOW + 61 * 60_000;
    await getNews(deps(fetch));
    expect(count("elfa.ai")).toBe(elfa * 2);
  });

  it("a world-economy source plugs in through MarketBriefSource, between prices and crypto; a broken one hides the section", async () => {
    const topic = {
      id: "t1",
      title: { en: "Rates hold", "pt-BR": "Juros parados", es: "Tasas quietas" },
      summary: { en: "The Fed held rates.", "pt-BR": "O Fed manteve os juros.", es: "La Fed mantuvo las tasas." },
      sources: [{ title: "Fed holds rates steady", publisher: "Reuters", date: "2026-12-10", url: "https://brief.example/fed" }],
    };
    const source: MarketBriefSource = { name: "Gecko", read: async () => ({ weekOf: "2026-12-12", readAt: iso(0), topics: [topic] }) };
    const news = await getNews(deps(fake().fetch), [source]);
    expect(news.sections.map((s) => s.kind)).toEqual(["prices", "world", "crypto"]);
    expect(news.sections[1]).toMatchObject({ kind: "world", source: "Gecko", weekOf: "2026-12-12", topics: [{ id: "t1" }] });
    resetNewsCache();
    const broken: MarketBriefSource = { name: "Gecko", read: async () => Promise.reject(new Error("down")) };
    const without = await getNews(deps(fake().fetch), [broken]);
    expect(without.sections.some((s) => s.kind === "world")).toBe(false);
  });
});

describe("kobby.news pure pieces", () => {
  const ev = (id: string, source: "Elfa" | "CoinGecko", daysAgo: number): WeekEvent => ({
    id,
    coin: "SOL",
    // Unique words per title, so no two read as the same story.
    title: `${id} ${id}x ${id}y ${id}z`,
    at: iso(daysAgo),
    link: `https://n.example/${id}`,
    sources: [source],
  });

  it("caps the crypto section at 20 and keeps both sources in it", () => {
    const elfa = Array.from({ length: 15 }, (_, i) => ev(`elfa${i}`, "Elfa", i * 0.1));
    const cg = Array.from({ length: 15 }, (_, i) => ev(`cg${i}`, "CoinGecko", i * 0.1 + 0.05));
    const sections = buildSections({ prices: null, elfa: { events: elfa, readAt: iso(0) }, cgNews: { events: cg, readAt: iso(0.01) }, world: null });
    expect(sections).toHaveLength(1);
    const crypto = sections[0];
    if (crypto.kind !== "crypto") throw new Error("crypto");
    expect(crypto.items).toHaveLength(MAX_NEWS);
    expect(crypto.items.filter((i) => i.sources[0] === "Elfa")).toHaveLength(10);
    // The older of the two reads stamps the section.
    expect(crypto.readAt).toBe(iso(0.01));
  });

  it("empty parts leave their sections out", () => {
    expect(buildSections({ prices: { coins: [], readAt: iso(0) }, elfa: { events: [], readAt: iso(0) }, cgNews: null, world: { topics: [], weekOf: "2026-12-12", readAt: iso(0), source: "Gecko" } })).toEqual([]);
  });

  it("prices: a coin without a usable price is left out; the sparkline is thinned", () => {
    expect(pickNewsPrices([{ id: "bitcoin", current_price: 0 }, { id: "solana", current_price: 140 }]).map((c) => c.symbol)).toEqual(["SOL"]);
    expect(pickNewsPrices("nope")).toEqual([]);
    const thin = thinSparkline(hourly(1));
    expect(thin?.[0]).toBe(1);
    expect(thin?.at(-1)).toBe(168);
    expect(thinSparkline([1, 2, 3])).toBeNull();
    expect(thinSparkline([...hourly(1).slice(0, 20), Number.NaN, ...hourly(1)])).toBeNull();
  });
});
