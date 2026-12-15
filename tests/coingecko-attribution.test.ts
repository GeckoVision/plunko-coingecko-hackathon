import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COINGECKO_LOGO_CREDIT, DATA_SOURCES } from "../shared/attribution";
import { atUsdcPrice, ptaxLine, showUsdcInReais, usdcInReaisLine, usdcPegLine, usdcReadLine, usdcTodayLine } from "../shared/usdc-today";
import type { FetchLike } from "../server/services/trade-price";
import { getPtaxRate, getUsdcPrice, LAST_GOOD_MAX_MS, PTAX_LAST_GOOD_MAX_MS, PTAX_RETRY_AFTER_MS, resetPriceCache, USDC_PRICE_TTL_MS, type PriceDeps } from "../server/services/usdc-price";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const UTM = "utm_source=plunko&utm_medium=referral";

describe("CoinGeckoAttribution (the logo form of CoinGecko's guide)", () => {
  it("says 'Price data provided by' next to the logo, and links to coingecko.com with the UTM tag", () => {
    expect(COINGECKO_LOGO_CREDIT.lead).toBe("Price data provided by");
    expect(COINGECKO_LOGO_CREDIT.label).toBe("Price data provided by CoinGecko");
    expect(COINGECKO_LOGO_CREDIT.url).toBe(`https://www.coingecko.com?${UTM}`);
    expect(COINGECKO_LOGO_CREDIT.url).toBe(DATA_SOURCES.coingecko.url);
  });

  it("renders the official logo file as one 44 pt link with an accessible label", () => {
    const trust = read("components/kobby/trust.tsx");
    const start = trust.indexOf("export function CoinGeckoAttribution");
    const body = trust.slice(start, trust.indexOf("\n}\n", start));
    expect(body).toMatch(/accessibilityRole="link"/);
    // The words come from the catalog (en.home.credits, the same as COINGECKO_LOGO_CREDIT in English).
    expect(body).toMatch(/accessibilityLabel=\{`\$\{CREDITS\.priceBy\} CoinGecko`\}/);
    expect(body).toMatch(/Linking\.openURL\(COINGECKO_LOGO_CREDIT\.url\)/);
    expect(body).toMatch(/minHeight: 44/);
    expect(body).toMatch(/\{CREDITS\.priceBy\}/);
    expect(trust).toMatch(/require\("@\/assets\/images\/attribution\/coingecko-lockup-light-bg\.png"\)/);
    // The Brand Kit's minimum on screen is 120 px wide.
    expect(trust).toMatch(/const LOGO_WIDTH = 120;/);
  });

  it("ships the Brand Kit files with their source and date, and no sample image from the guide", () => {
    const dir = "assets/images/attribution";
    expect(existsSync(join(root, dir, "coingecko-lockup-light-bg.png"))).toBe(true);
    expect(existsSync(join(root, dir, "coingecko-lockup-light-bg.svg"))).toBe(true);
    const note = read(`${dir}/README.md`);
    expect(note).toMatch(/https:\/\/brand\.coingecko\.com\/resources\/brand-kit/);
    expect(note).toMatch(/9 Dec 2026/);
    expect(readdirSync(join(root, dir)).sort()).toEqual(["README.md", "coingecko-lockup-light-bg.png", "coingecko-lockup-light-bg.svg"]);
  });
});

describe("every block that shows CoinGecko data credits it in the same block", () => {
  const COINGECKO_CREDIT = /<CoinGeckoAttribution\b|<CoinGeckoLine\b|<DataCredits sources=\{\["coingecko"\]\}|<HistoryAttribution\b/;

  it("each screen that reads a CoinGecko price renders a CoinGecko credit", () => {
    // useDevicePrices is CoinGecko's simple price read on the phone; kobby.usdcPrice on the server.
    const files = [
      ...readdirRecursive("app"),
      ...readdirRecursive("components/kobby"),
    ].filter((file) => /useDevicePrices\(\)|kobby\.usdcPrice|HISTORY_WINDOWS|review\.prices/.test(read(file)) && !file.endsWith("buy-ui.tsx") && !file.endsWith("trust.tsx"));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) expect(read(file), file).toMatch(COINGECKO_CREDIT);
  });

  it("USDC today: the price, its line and CoinGecko's logo credit sit together; PTAX is credited to Banco Central", () => {
    const card = read("components/kobby/usdc-today.tsx");
    const price = card.indexOf("usdcTodayLine(usdc.usd, t)");
    const reais = card.indexOf("usdcInReaisLine(usdc.brl, t)");
    const credit = card.indexOf("<CoinGeckoAttribution");
    const ptax = card.indexOf("ptaxLine(official.brl");
    const bcb = card.indexOf('<DataCredits sources={["bcb"]} />');
    expect(price).toBeGreaterThan(0);
    expect(price < reais && reais < credit && credit < ptax && ptax < bcb).toBe(true);
    // One CoinGecko credit per data block, and PTAX is never credited to CoinGecko.
    expect(card.match(/<CoinGeckoAttribution/g)?.length).toBe(1);
    expect(card.slice(ptax)).not.toMatch(/coingecko/i);
    // A failed read hides the whole card: no made-up number.
    expect(card).toMatch(/if \(!usdc\) return null;/);
  });

  it("the Baskets tab and each basket page show USDC today", () => {
    expect(read("app/baskets.tsx")).toMatch(/<UsdcToday \/>/);
    expect(read("app/basket/[id].tsx")).toMatch(/<UsdcToday \/>/);
  });

  it("data from CoinGecko's on-chain endpoints is credited to GeckoTerminal", () => {
    for (const file of ["app/token/[mint].tsx", "app/pool/[address].tsx", "app/advanced/check.tsx"]) {
      expect(read(file), file).toMatch(/<DataCredits sources=\{\["geckoterminal"\]\}/);
    }
    expect(read("app/token/[mint].tsx")).not.toMatch(/CoinGecko trust|dated CoinGecko snapshot/);
  });

  it("does not credit GeckoTerminal for prices Meteora's own API answers", () => {
    expect(read("app/pools.tsx")).not.toMatch(/GeckoTerminal/);
    expect(read("server/services/dlmm.ts")).not.toMatch(/geckoterminal/i);
  });
});

describe("the profile chart starts from today's CoinGecko USDC price", () => {
  it("values the USDC path in dollars at that price, and stays in USDC when it is unread", () => {
    expect(atUsdcPrice([0, 100, 200.5], 0.99)).toEqual([0, 99, 198.5]);
    expect(atUsdcPrice([0, 100], null)).toEqual([0, 100]);
  });

  it("shows USDC today and CoinGecko's logo credit under the chart; the rates stay Kamino's", () => {
    const ui = read("components/kobby/profile-ui.tsx");
    const start = ui.indexOf("export function ProfileChart");
    const body = ui.slice(start, ui.indexOf("\n}\n", start));
    expect(body).toMatch(/profileChartSeries\(example, rates, selected, usdcUsd, t\)/);
    expect(body.indexOf("<PriceChart")).toBeLessThan(body.indexOf("usdcTodayLine(usdc.data.usd, t)"));
    expect(body.indexOf("usdcTodayLine(usdc.data.usd, t)")).toBeLessThan(body.indexOf("<CoinGeckoAttribution"));
    expect(body).toMatch(/<DataCredits sources=\{\["kamino"\]\} detail=\{readAt \? CHART\.ratesRead\(readAt\)/);
  });
});

describe("the replays (Jar, strategy sims) run on CoinGecko's SOL closes and carry its logo credit", () => {
  it("HistoryAttribution renders the logo credit, and every replay screen uses it", () => {
    const trust = read("components/kobby/trust.tsx");
    const start = trust.indexOf("export function HistoryAttribution");
    expect(trust.slice(start, trust.indexOf("\n}\n", start))).toMatch(/<CoinGeckoAttribution \/>/);
    for (const file of ["app/jar.tsx", "app/sim/[id].tsx", "app/sim/compare.tsx"]) expect(read(file), file).toMatch(/<HistoryAttribution /);
    expect(read("shared/sol-history.ts")).toMatch(/CoinGecko daily\s+\/\/ closes|CoinGecko daily/);
  });
});

describe("copy around USDC today", () => {
  it("leads with the number, then one plain line", () => {
    expect(usdcTodayLine(0.99984)).toBe("USDC today: $0.9998");
    expect(usdcPegLine(0.9998)).toBe("Still about one dollar.");
    expect(usdcPegLine(0.97)).toBe("3.0% below one dollar.");
    expect(usdcReadLine("2026-12-09T14:05:00.000Z", false)).toBe("price read 9 Dec 2026, 14:05 UTC");
    expect(usdcReadLine("2026-12-09T14:05:00.000Z", true)).toBe("last good reading, 9 Dec 2026, 14:05 UTC");
    expect(usdcInReaisLine(5.4321)).toBe("A dollar in USDC costs R$5.43 today");
    expect(ptaxLine(5.41, "2026-12-08")).toBe("Official rate (PTAX): R$5.41 on 8 Dec 2026");
  });

  it("shows reais to a goal in reais or a device in Brazil", () => {
    expect(showUsdcInReais("BRL", null)).toBe(true);
    expect(showUsdcInReais("USD", { locales: ["pt-BR"], timeZone: null })).toBe(true);
    expect(showUsdcInReais("USD", { locales: ["en-US"], timeZone: "America/New_York" })).toBe(false);
  });
});

function fakeFetch(answers: Array<{ status: number; body: unknown } | Error>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  let index = 0;
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const answer = answers[Math.min(index++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return { ok: answer.status === 200, status: answer.status, json: async () => answer.body };
  };
  return { fetch, calls };
}

describe("kobby.usdcPrice", () => {
  const NOW = Date.parse("2026-12-09T14:06:00Z");
  let clock = NOW;
  const deps = (fetch: FetchLike, env: Record<string, string | undefined> = {}): PriceDeps => ({ fetch, env, now: () => clock });
  const good = { "usd-coin": { usd: 0.9998, brl: 5.43, last_updated_at: NOW / 1000 - 60 } };

  beforeEach(() => {
    resetPriceCache();
    clock = NOW;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("returns { ok, usd, brl, readAt, stale, source } from CoinGecko's simple price for usd-coin", async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: good }]);
    const result = await getUsdcPrice(deps(fetch));
    expect(result).toEqual({ ok: true, usd: 0.9998, brl: 5.43, readAt: "2026-12-09T14:05:00.000Z", stale: false, source: "CoinGecko" });
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe("https://api.coingecko.com/api/v3/simple/price");
    expect(url.searchParams.get("ids")).toBe("usd-coin");
    expect(url.searchParams.get("vs_currencies")).toBe("usd,brl");
  });

  it("sends the key only in a header on the server, never in the URL", async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: good }]);
    await getUsdcPrice(deps(fetch, { COINGECKO_API_KEY: "secret-key-123" }));
    expect(calls[0].url).not.toContain("secret-key-123");
    expect(new URL(calls[0].url).hostname).toBe("pro-api.coingecko.com");
    expect(calls[0].headers["x-cg-pro-api-key"]).toBe("secret-key-123");
  });

  it("caches a fresh read for a short while", async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: good }]);
    await getUsdcPrice(deps(fetch));
    clock += USDC_PRICE_TTL_MS - 1;
    await getUsdcPrice(deps(fetch));
    expect(calls).toHaveLength(1);
    clock += 2;
    await getUsdcPrice(deps(fetch));
    expect(calls).toHaveLength(2);
  });

  it("answers ok: false with no number when CoinGecko fails and there is no reading", async () => {
    for (const answer of [{ status: 500, body: {} }, { status: 200, body: { "usd-coin": { usd: "n/a" } } }, new Error("network down")]) {
      resetPriceCache();
      const { fetch } = fakeFetch([answer]);
      expect(await getUsdcPrice(deps(fetch))).toEqual({ ok: false, usd: null, brl: null, readAt: null, stale: false, source: "CoinGecko" });
    }
  });

  it("serves the last good reading marked stale for 30 minutes after a failure, then hides it", async () => {
    const { fetch } = fakeFetch([{ status: 200, body: good }, { status: 503, body: {} }]);
    await getUsdcPrice(deps(fetch));
    clock += USDC_PRICE_TTL_MS + 1;
    expect(await getUsdcPrice(deps(fetch))).toMatchObject({ ok: true, usd: 0.9998, stale: true });
    clock = NOW + LAST_GOOD_MAX_MS + 1;
    expect(await getUsdcPrice(deps(fetch))).toMatchObject({ ok: false, usd: null });
  });

  it("keeps a real depeg visible and leaves BRL out when CoinGecko does not give it", async () => {
    const { fetch } = fakeFetch([{ status: 200, body: { "usd-coin": { usd: 0.95, last_updated_at: NOW / 1000 } } }]);
    expect(await getUsdcPrice(deps(fetch))).toMatchObject({ ok: true, usd: 0.95, brl: null });
  });

  it("is a query on the kobby router", () => {
    const router = read("server/routers/kobby.ts");
    expect(router).toMatch(/usdcPrice: publicProcedure\.query\(\(\) => getUsdcPrice\(\)\)/);
    expect(router).toMatch(/ptaxRate: publicProcedure\.query\(\(\) => getPtaxRate\(\)\)/);
  });
});

describe("kobby.ptaxRate", () => {
  beforeEach(() => {
    resetPriceCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("reads Banco Central's latest PTAX and its day", async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: [{ data: "08/12/2026", valor: "5.4123" }] }]);
    const result = await getPtaxRate({ fetch, env: {}, now: () => 0 });
    expect(result).toEqual({ ok: true, brl: 5.4123, day: "2026-12-08", stale: false, source: "Banco Central do Brasil" });
    expect(new URL(calls[0].url).hostname).toBe("api.bcb.gov.br");
  });

  it("answers ok: false when Banco Central fails", async () => {
    const { fetch } = fakeFetch([{ status: 500, body: null }]);
    expect(await getPtaxRate({ fetch, env: {}, now: () => 0 })).toMatchObject({ ok: false, brl: null });
  });

  // Banco Central's API went unreachable on 13 Dec 2026: every Home open waited 10 s for nothing.
  it("after a failure, does not ask Banco Central again until the retry window passes", async () => {
    const { fetch, calls } = fakeFetch([{ status: 500, body: null }, { status: 200, body: [{ data: "08/12/2026", valor: "5.4123" }] }]);
    let now = 0;
    const deps = { fetch, env: {}, now: () => now };
    await getPtaxRate(deps);
    now = PTAX_RETRY_AFTER_MS - 1;
    expect(await getPtaxRate(deps)).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
    now = PTAX_RETRY_AFTER_MS;
    expect(await getPtaxRate(deps)).toMatchObject({ ok: true, brl: 5.4123 });
    expect(calls).toHaveLength(2);
  });

  it("keeps the last good PTAX, dated and marked stale, for most of a day", async () => {
    const { fetch } = fakeFetch([{ status: 200, body: [{ data: "08/12/2026", valor: "5.4123" }] }, { status: 500, body: null }, { status: 500, body: null }]);
    let now = 0;
    const deps = { fetch, env: {}, now: () => now };
    await getPtaxRate(deps);
    now = PTAX_LAST_GOOD_MAX_MS - 1;
    expect(await getPtaxRate(deps)).toEqual({ ok: true, brl: 5.4123, day: "2026-12-08", stale: true, source: "Banco Central do Brasil" });
    now = PTAX_LAST_GOOD_MAX_MS + PTAX_RETRY_AFTER_MS;
    expect(await getPtaxRate(deps)).toMatchObject({ ok: false });
  });
});

describe("the CoinGecko key stays on the server", () => {
  it("no client file names a CoinGecko key variable", () => {
    const client = [...readdirRecursive("app"), ...readdirRecursive("components"), ...readdirRecursive("lib"), ...readdirRecursive("shared"), ...readdirRecursive("hooks")];
    for (const file of client) expect(read(file), file).not.toMatch(/COINGECKO_(PRO_)?API_KEY|x-cg-(pro|demo)-api-key/);
  });

  it("the exported web bundle, when built, names no CoinGecko key variable", () => {
    const dist = join(root, "web-dist");
    if (!existsSync(dist)) return;
    for (const file of readdirRecursive("web-dist").filter((name) => name.endsWith(".js"))) {
      expect(read(file), file).not.toMatch(/COINGECKO_(PRO_)?API_KEY|COINGECKO_USE_DEMO|x-cg-pro-api-key/);
    }
  });
});

function readdirRecursive(dir: string): string[] {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? readdirRecursive(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
  );
}
