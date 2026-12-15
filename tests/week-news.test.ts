import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dataCreditLine } from "../shared/attribution";
import { weekCoinLine, weekEventMeta } from "../shared/this-week";
import { ELFA_TTL_MS, MAX_EVENTS, getWeekNews, pickMarketEvents, resetWeekNewsCache, type ElfaDeps } from "../server/services/elfa";
import type { FetchLike } from "../server/services/trade-price";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const NOW = Date.parse("2026-12-09T15:00:00Z");
const SOL_ID = "sol-entity";
const USDC_ID = "usdc-entity";

const markets = [
  { id: "solana", current_price: 142.1, price_change_percentage_7d_in_currency: -4.21 },
  { id: "usd-coin", current_price: 0.9998, price_change_percentage_7d_in_currency: 0.01 },
];

function event(id: string, eventClass: string, title: string, dayOffset: number, link?: string) {
  return { id, eventClass, alertTitle: title, firstSeenAt: NOW / 1000 - dayOffset * 86_400, citedSources: link ? [{ link }] : [] };
}

const solEvents = [
  event("e1", "market", "  SOL falls to its lowest level since 2023  ", 1, "https://x.com/a/status/1"),
  event("e2", "call", "Traders recommend DCA into SOL", 0),
  event("e3", "market", "Analysts set a price target for SOL", 0),
  event("e4", "market", "Solana network upgrade goes live", 2, "javascript:alert(1)"),
  event("e5", "market", "SOL ETF sees first week of flows", 3),
];
const usdcEvents = [event("u1", "market", "Circle mints more USDC on Solana", 0.5)];

function fake(options: { elfaStatus?: number; cgStatus?: number } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const parsed = new URL(url);
    const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
    if (parsed.hostname.endsWith("coingecko.com")) return reply(options.cgStatus ?? 200, markets);
    if (options.elfaStatus && options.elfaStatus !== 200) return reply(options.elfaStatus, {});
    if (parsed.pathname === "/v3/entities") {
      const q = parsed.searchParams.get("q");
      return reply(200, {
        entities: [
          { id: "wrong", externalIds: { coingeckoId: "some-other-coin" } },
          { id: q === "SOL" ? SOL_ID : USDC_ID, externalIds: { coingeckoId: q === "SOL" ? "solana" : "usd-coin" } },
        ],
      });
    }
    if (parsed.pathname === "/v3/events") return reply(200, { events: parsed.searchParams.get("entityIds") === SOL_ID ? solEvents : usdcEvents });
    return reply(404, {});
  };
  return { fetch, calls };
}

const on = { KOBBY_ELFA_ENABLED: "on", ELFA_API_KEY: "elfa-secret-1" };

describe("kobby.weekNews", () => {
  let clock = NOW;
  const deps = (fetch: FetchLike, env: ElfaDeps["env"] = on): ElfaDeps => ({ fetch, env, now: () => clock });

  beforeEach(() => {
    resetWeekNewsCache();
    clock = NOW;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("is about USDC only: no SOL price line and no SOL news on a saver's card (roast 1.0.7)", async () => {
    const { fetch, calls } = fake();
    const news = await getWeekNews(deps(fetch));
    expect(news.ok).toBe(true);
    expect(news.coins).toEqual([{ symbol: "USDC", priceUsd: 0.9998, change7dPct: 0.01 }]);
    expect(news.events.map((e) => e.coin)).toEqual(["USDC"]);
    const markets = calls.find((call) => call.url.includes("/coins/markets"));
    expect(new URL(markets!.url).searchParams.get("ids")).toBe("usd-coin");
  });

  it("keeps only market events, drops calls and advice, newest first, at most 3, titles trimmed as given", () => {
    const raw = [...solEvents, ...usdcEvents].map((event) => ({ coin: "USDC" as const, event }));
    const picked = pickMarketEvents(raw);
    expect(picked.map((e) => e.id)).toEqual(["u1", "e1", "e4"]);
    expect(picked).toHaveLength(MAX_EVENTS);
    expect(picked[1]).toMatchObject({ title: "SOL falls to its lowest level since 2023", link: "https://x.com/a/status/1" });
    // A link that is not https is dropped, never shown.
    expect(picked[2].link).toBeNull();
  });

  it("matches Elfa entities on CoinGecko's id and asks for the last 7 days, key in a header only", async () => {
    const { fetch, calls } = fake();
    await getWeekNews(deps(fetch));
    const eventCalls = calls.filter((call) => new URL(call.url).pathname === "/v3/events");
    expect(eventCalls.map((call) => new URL(call.url).searchParams.get("entityIds"))).toEqual([USDC_ID]);
    expect(new URL(eventCalls[0].url).searchParams.get("from")).toBe(String(NOW / 1000 - 7 * 86_400));
    for (const call of calls) expect(call.url).not.toContain("elfa-secret-1");
    expect(eventCalls[0].headers["x-elfa-api-key"]).toBe("elfa-secret-1");
    expect(calls.find((call) => call.url.includes("coingecko"))?.headers).not.toHaveProperty("x-elfa-api-key");
  });

  it("the switch off (or no key) calls Elfa never and shows no events", async () => {
    for (const env of [{}, { KOBBY_ELFA_ENABLED: "true", ELFA_API_KEY: "k" }, { KOBBY_ELFA_ENABLED: "on" }]) {
      resetWeekNewsCache();
      const { fetch, calls } = fake();
      const news = await getWeekNews(deps(fetch, env));
      expect(news.events).toEqual([]);
      expect(calls.some((call) => call.url.includes("elfa.ai"))).toBe(false);
    }
  });

  it("an Elfa failure hides the events; a CoinGecko failure hides the prices; both hide the card", async () => {
    const elfaDown = await getWeekNews(deps(fake({ elfaStatus: 500 }).fetch));
    expect(elfaDown).toMatchObject({ ok: true, events: [], eventsReadAt: null });
    resetWeekNewsCache();
    const cgDown = await getWeekNews(deps(fake({ cgStatus: 500 }).fetch));
    expect(cgDown).toMatchObject({ ok: true, coins: [], pricesReadAt: null });
    resetWeekNewsCache();
    const both = await getWeekNews(deps(fake({ cgStatus: 500, elfaStatus: 500 }).fetch));
    expect(both.ok).toBe(false);
  });

  it("caches Elfa for an hour", async () => {
    const { fetch, calls } = fake();
    await getWeekNews(deps(fetch));
    const first = calls.filter((call) => call.url.includes("elfa.ai")).length;
    clock += ELFA_TTL_MS - 1;
    await getWeekNews(deps(fetch));
    expect(calls.filter((call) => call.url.includes("elfa.ai")).length).toBe(first);
  });

  it("pickMarketEvents refuses calls, price targets and anything that says buy, sell or wait", () => {
    const at = NOW / 1000;
    const picked = pickMarketEvents(
      ["Buy SOL now", "Time to sell USDC", "Wait for a better entry", "A good time to accumulate", "SOL shorts pile up"].map((title, index) => ({
        coin: "SOL" as const,
        event: { id: `x${index}`, eventClass: "market", alertTitle: title, firstSeenAt: at },
      })),
    );
    expect(picked).toEqual([]);
  });
});

describe("This week card", () => {
  it("reads in plain words, with the date and the coin", () => {
    expect(weekCoinLine({ symbol: "SOL", priceUsd: 142.1, change7dPct: -4.21 })).toBe("SOL $142.10, down 4.2% in 7 days");
    expect(weekCoinLine({ symbol: "USDC", priceUsd: 0.9998, change7dPct: 0.01 })).toBe("USDC $0.9998, about the same as 7 days ago");
    expect(weekCoinLine({ symbol: "SOL", priceUsd: 150, change7dPct: null })).toBe("SOL $150.00, 7-day change can't tell");
    expect(weekEventMeta({ coin: "SOL", at: "2026-12-08T10:00:00.000Z" })).toBe("8 Dec · SOL");
    expect(dataCreditLine(["elfa"])).toBe("News: Elfa");
    // Gecko gathers the feed and is credited first; Elfa stays named and linked (founder, 11 Dec).
    expect(dataCreditLine(["gecko", "elfa"])).toBe("News by Gecko, from Elfa");
    expect(dataCreditLine(["coingecko", "gecko", "elfa"])).toBe("Data provided by CoinGecko. News by Gecko, from Elfa");
    expect(dataCreditLine(["gecko", "elfa", "coingeckonews"])).toBe("News by Gecko, from Elfa · CoinGecko");
  });

  it("credits CoinGecko next to the prices and Gecko, from Elfa, next to the events, on the Goal and Baskets tabs", () => {
    const card = read("components/kobby/this-week.tsx");
    expect(card.indexOf("weekCoinLine(coin)")).toBeLessThan(card.indexOf("<CoinGeckoAttribution"));
    expect(card.indexOf("<EventRow event={first} />")).toBeLessThan(card.indexOf('<DataCredits sources={["gecko", ...data.newsSources'));
    expect(card).toMatch(/if \(!data\?\.ok\) return null;/);
    expect(read("app/(tabs)/index.tsx")).toMatch(/<ThisWeek \/>/);
    expect(read("app/baskets.tsx")).toMatch(/<ThisWeek \/>/);
    expect(read("server/routers/kobby.ts")).toMatch(/weekNews: publicProcedure\.query\(\(\) => getWeekNews\(\)\)/);
  });

  it("no client file names the Elfa key or switch, and both are documented", () => {
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]));
    for (const file of [...walk("app"), ...walk("components"), ...walk("lib"), ...walk("shared")]) {
      expect(read(file), file).not.toMatch(/ELFA_API_KEY|KOBBY_ELFA_ENABLED|x-elfa-api-key/);
    }
    expect(read(".env.example")).toMatch(/^ELFA_API_KEY=$/m);
    expect(read(".env.example")).toMatch(/^KOBBY_ELFA_ENABLED=$/m);
  });
});
