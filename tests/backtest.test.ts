import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  alignDaily,
  buyAndHold,
  cdbIncomeTaxRate,
  cdbPath,
  downsample,
  maxDrawdown,
  toDaily,
} from "../server/services/backtest-math";
import { backtestInputSchema, runBacktest, type BacktestDeps } from "../server/services/backtest";
import { clearCache } from "../server/services/cache";
import type { FetchLike } from "../server/services/trade-price";

const NOW = new Date("2026-12-09T12:00:00Z");
const VAULT = "HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E";
const KEY = "cg-secret-key-123";

afterEach(() => {
  clearCache();
  vi.restoreAllMocks();
});

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, k) => new Date(Date.parse(`${from}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10));

describe("backtest maths", () => {
  it("keeps the first point of each UTC day", () => {
    const t = Date.parse("2026-12-01T00:00:00Z");
    expect(
      toDaily([
        { t: t + 3_600_000, value: 2 },
        { t, value: 1 },
        { t: t + 86_400_000, value: 3 },
        { t: t + 90_000_000, value: Number.NaN },
      ]),
    ).toEqual([
      { day: "2026-12-01", value: 1 },
      { day: "2026-12-02", value: 3 },
    ]);
  });

  it("buys once and holds", () => {
    expect(buyAndHold([2, 4, 1], 100)).toEqual([100, 200, 50]);
  });

  it("finds the trough of the largest fall, not the lowest value", () => {
    // Start 100, dips to 95 (-5%), climbs to 200, falls to 150 (-25%).
    const result = maxDrawdown([100, 95, 200, 150, 180]);
    expect(result.index).toBe(3);
    expect(result.drawdownPct).toBeCloseTo(-25, 10);
    expect(maxDrawdown([1, 2, 3])).toEqual({ index: 0, drawdownPct: 0 });
  });

  it("downsamples to at most 120 points and keeps first, last and the worst day", () => {
    const path = days("2025-01-01", 500).map((day, k) => ({ day, value: k }));
    const out = downsample(path, 120, [333]);
    expect(out.length).toBeLessThanOrEqual(120);
    expect(out[0]).toBe(path[0]);
    expect(out[out.length - 1]).toBe(path[499]);
    expect(out).toContain(path[333]);
    expect(downsample(path.slice(0, 50))).toHaveLength(50);
  });

  it("carries a gap of up to 3 days forward and drops longer ones, reporting both", () => {
    const all = days("2026-01-01", 12);
    const a = all.filter((d) => !["2026-01-03", "2026-01-04", "2026-01-05"].includes(d)).map((day) => ({ day, value: 1 }));
    const b = all.filter((d) => !["2026-01-07", "2026-01-08", "2026-01-09", "2026-01-10"].includes(d)).map((day) => ({ day, value: 2 }));
    const out = alignDaily(
      [
        { label: "a", points: a, maxGap: 3 },
        { label: "b", points: b, maxGap: 3 },
      ],
      "2026-01-01",
      "2026-01-12",
    );
    expect(out.days).not.toContain("2026-01-10");
    expect(out.days).toContain("2026-01-09");
    expect(out.days).toContain("2026-01-04");
    expect(out.days).toHaveLength(11);
    expect(out.gaps).toEqual([
      { source: "a", from: "2026-01-03", to: "2026-01-05", days: 3, filled: true },
      { source: "b", from: "2026-01-07", to: "2026-01-09", days: 3, filled: true },
      { source: "b", from: "2026-01-10", to: "2026-01-10", days: 1, filled: false },
    ]);
  });

  it("uses a value from before the window for its first days", () => {
    const out = alignDaily([{ label: "x", points: [{ day: "2025-12-31", value: 5 }, { day: "2026-01-03", value: 6 }], maxGap: 3 }], "2026-01-01", "2026-01-03");
    expect(out.values.x).toEqual([5, 5, 6]);
  });

  it("applies the regressive income tax brackets", () => {
    expect(cdbIncomeTaxRate(180)).toBe(0.225);
    expect(cdbIncomeTaxRate(181)).toBe(0.2);
    expect(cdbIncomeTaxRate(360)).toBe(0.2);
    expect(cdbIncomeTaxRate(361)).toBe(0.175);
    expect(cdbIncomeTaxRate(720)).toBe(0.175);
    expect(cdbIncomeTaxRate(721)).toBe(0.15);
  });

  it("compounds CDI by business day and taxes only the gain", () => {
    const path = cdbPath(
      ["2026-01-01", "2026-01-02", "2026-01-05"],
      [
        { day: "2026-01-01", value: 1 },
        { day: "2026-01-02", value: 1 },
      ],
      1000,
    );
    expect(path[0].value).toBe(1000);
    expect(path[1].value).toBeCloseTo(1000 + 10 * (1 - 0.225), 10);
    expect(path[2].value).toBeCloseTo(1000 + 20.1 * (1 - 0.225), 10);
    // After 400 days the 17.5% bracket applies.
    const long = cdbPath(["2026-01-01", "2027-02-05"], [{ day: "2026-01-01", value: 10 }], 100);
    expect(long[1].value).toBeCloseTo(100 + 10 * 0.825, 10);
  });
});

// ---------- the service, with fixture series ----------

type Fixture = Record<string, unknown>;

/** CoinGecko's daily USDC series for any range the backtest asks, priced by `on` (default $1 / R$5). */
function usdcAnswer(url: string, on: { usd?: (day: string) => number; brl?: (day: string) => number } = {}) {
  const query = new URL(url).searchParams;
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  const price = query.get("vs_currency") === "brl" ? (on.brl ?? (() => 5)) : (on.usd ?? (() => 1));
  const prices: [number, number][] = [];
  for (let t = from; t <= to; t += 86_400) prices.push([t * 1000, price(new Date(t * 1000).toISOString().slice(0, 10))]);
  return { prices };
}

function fakeFetch(routes: { match: string; body?: unknown; fail?: boolean }[], usdc: Parameters<typeof usdcAnswer>[1] | "fail" = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    if (url.includes("/coins/usd-coin/")) {
      if (usdc === "fail") return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => usdcAnswer(url, usdc) };
    }
    const route = routes.find((r) => url.includes(r.match));
    if (!route || route.fail) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => route.body };
  };
  return { fetch, calls };
}

const window = days("2026-11-25", 15); // 25 Nov .. 9 Dec
const vaultRows: Fixture[] = window.map((day, k) => ({ timestamp: `${day}T00:00:00.000Z`, tokensPerShare: String(1 + k * 0.001), sharePrice: "9" }));
// SOL: 100 -> 80 on 30 Nov -> 110 on 9 Dec.
const solPrice = (k: number) => (k <= 5 ? 100 - 4 * k : 80 + (30 * (k - 5)) / 9);
const solRows = { prices: window.map((day, k) => [Date.parse(`${day}T00:00:00Z`), solPrice(k)]) };
const brDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const weekday = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const ptax = window.filter(weekday).map((day) => ({ data: brDay(day), valor: "5.00" }));
const cdi = window.filter(weekday).map((day) => ({ data: brDay(day), valor: "0.05" }));

const deps = (fetch: FetchLike, env: Record<string, string> = {}): BacktestDeps => ({ fetch, env, now: NOW });
const input = {
  parts: [
    { id: `kvault:${VAULT}`, pct: 70 },
    { id: "coingecko:solana", pct: 30 },
  ],
  amountUsd: 1000,
  start: "2026-11-25",
  end: "2026-12-09",
  currency: "USD" as const,
};

describe("runBacktest", () => {
  it("values a 70/30 split on live fixture series", async () => {
    const { fetch, calls } = fakeFetch([
      { match: "api.kamino.finance", body: vaultRows },
      { match: "market_chart/range", body: solRows },
    ]);
    const result = await runBacktest(input, deps(fetch, { COINGECKO_API_KEY: KEY }));
    expect(result.mode).toBe("live");
    expect(result.startValue).toBe(1000);
    // Vault: 700 * 1.014 = 709.80. SOL: 300 * 110/100 = 330.
    expect(result.parts[0].endValue).toBe(709.8);
    expect(result.parts[1].endValue).toBe(330);
    expect(result.endValue).toBe(1039.8);
    expect(result.returnPct).toBe(3.98);
    expect(result.worst.day).toBe("2026-11-30");
    expect(result.days).toBe(14);
    expect(result.path).toHaveLength(15);
    // The key goes in the pro header only, never in a URL or the result.
    const cg = calls.find((c) => c.url.includes("coingecko"))!;
    expect(cg.url.startsWith("https://pro-api.coingecko.com/")).toBe(true);
    expect(cg.headers["x-cg-pro-api-key"]).toBe(KEY);
    expect(calls.every((c) => !c.url.includes(KEY))).toBe(true);
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(result.sources.map((s) => s.label).join(" ")).toMatch(/Kamino.*CoinGecko/);
  });

  it("uses the keyless public endpoint without a key", async () => {
    const { fetch, calls } = fakeFetch([{ match: "market_chart/range", body: solRows }]);
    await runBacktest({ ...input, parts: [{ id: "coingecko:solana", pct: 100 }] }, deps(fetch));
    expect(calls[0].url.startsWith("https://api.coingecko.com/")).toBe(true);
    expect(calls[0].headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("converts to reais with PTAX and adds a CDB line", async () => {
    const { fetch } = fakeFetch([
      { match: "api.kamino.finance", body: vaultRows },
      { match: "market_chart/range", body: solRows },
      { match: "bcdata.sgs.1/", body: ptax },
      { match: "bcdata.sgs.12/", body: cdi },
    ]);
    const result = await runBacktest({ ...input, currency: "BRL" }, deps(fetch));
    expect(result.currency).toBe("BRL");
    expect(result.startValue).toBe(5000);
    expect(result.endValue).toBe(5199);
    expect(result.cdb).toBeDefined();
    // 10 business days before 9 Dec in the window at 0.05%/day, gain taxed at 22.5%.
    const gross = 5000 * 1.0005 ** 10;
    expect(result.cdb!.endValue).toBeCloseTo(5000 + (gross - 5000) * 0.775, 1);
    // Weekend fills on the BCB series are expected and not reported.
    expect(result.gaps).toEqual([]);
  });

  it("falls back to the bundled SOL snapshot when CoinGecko fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch([{ match: "market_chart/range", fail: true }]);
    const result = await runBacktest(
      { ...input, parts: [{ id: "coingecko:solana", pct: 50 }, { id: "keep", pct: 50 }], start: "2026-06-01", end: "2026-12-01" },
      deps(fetch),
    );
    expect(result.mode).toBe("snapshot");
    expect(result.sources[0].label).toMatch(/snapshot/);
    expect(result.notes.join(" ")).toMatch(/snapshot/);
  });

  it("refuses with a clear error when a source with no snapshot fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch([{ match: "api.kamino.finance", fail: true }, { match: "market_chart/range", body: solRows }]);
    await expect(runBacktest(input, deps(fetch))).rejects.toThrow(/couldn't read the history/);
  });

  it("says when a vault has no history", async () => {
    const { fetch } = fakeFetch([{ match: "api.kamino.finance", body: [] }, { match: "market_chart/range", body: solRows }]);
    await expect(runBacktest(input, deps(fetch))).rejects.toThrow(/no history for that vault/);
  });
});

describe("runBacktest prices every dollar with CoinGecko's USDC", () => {
  const vaultOnly = { ...input, parts: [{ id: `kvault:${VAULT}`, pct: 100 }] };
  const depegLastDay = { usd: (day: string) => (day === "2026-12-09" ? 0.99 : 1) };

  it("values the vault at Kamino's USDC per share x USDC's CoinGecko price (a 0.99 day, by hand)", async () => {
    const { fetch, calls } = fakeFetch([{ match: "api.kamino.finance", body: vaultRows }], depegLastDay);
    const result = await runBacktest(vaultOnly, deps(fetch));
    // 1000 USDC buys shares at 1.000 x $1; on 9 Dec each share holds 1.014 USDC worth $0.99: 1000 x 1.014 x 0.99 = 1003.86.
    expect(result.endValue).toBe(1003.86);
    // "Kept as dollars" is the same money held as USDC at CoinGecko's price: 1000 x 0.99.
    expect(result.kept?.[result.kept.length - 1]).toEqual({ day: "2026-12-09", value: 990 });
    expect(result.kept).toHaveLength(result.path.length);
    expect(result.mode).toBe("live");
    expect(calls.some((c) => c.url.includes("/coins/usd-coin/market_chart/range?vs_currency=usd"))).toBe(true);
    expect(result.sources.map((src) => src.label)).toEqual(expect.arrayContaining(["CoinGecko usd-coin daily price (USD)"]));
  });

  it("USDC held follows USDC's own CoinGecko price, so a depeg shows", async () => {
    const { fetch } = fakeFetch([], depegLastDay);
    const result = await runBacktest({ ...input, parts: [{ id: "keep", pct: 100 }] }, deps(fetch));
    expect(result.endValue).toBe(990);
    expect(result.returnPct).toBe(-1);
  });

  it("a run in reais uses CoinGecko's USDC price in reais", async () => {
    const { fetch } = fakeFetch([{ match: "api.kamino.finance", body: vaultRows }, { match: "bcdata.sgs.12/", body: cdi }], { brl: () => 5.5 });
    const result = await runBacktest({ ...vaultOnly, currency: "BRL" }, deps(fetch));
    expect(result.startValue).toBe(5500);
    expect(result.endValue).toBe(5577);
    expect(result.sources.map((src) => src.label)).toEqual(expect.arrayContaining(["CoinGecko usd-coin daily price (BRL)"]));
    expect(result.sources.map((src) => src.label).join(" ")).not.toMatch(/PTAX/);
  });

  it("when CoinGecko's USDC does not answer: USDC at $1, said in the notes, never credited to CoinGecko", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch([{ match: "api.kamino.finance", body: vaultRows }], "fail");
    const result = await runBacktest(vaultOnly, deps(fetch));
    expect(result.endValue).toBe(1014);
    expect(result.notes.join(" ")).toMatch(/CoinGecko's USDC price didn't answer, so USDC is valued at \$1/);
    expect(result.sources.map((src) => src.url).join(" ")).not.toMatch(/coingecko/);
    expect(result.mode).toBe("snapshot");
  });

  it("every chart that shows a backtest credits CoinGecko with its logo next to it", () => {
    const card = readFileSync(join(__dirname, "..", "components/kobby/backtest-card.tsx"), "utf8");
    const preview = readFileSync(join(__dirname, "..", "components/kobby/welcome-preview.tsx"), "utf8");
    for (const source of [card, preview]) expect(source).toMatch(/<BacktestCredits /);
    const trust = readFileSync(join(__dirname, "..", "components/kobby/trust.tsx"), "utf8");
    expect(trust).toMatch(/export function BacktestCredits[\s\S]*?<CoinGeckoAttribution/);
  });
});

describe("kobby.backtest input", () => {
  const schema = backtestInputSchema(() => NOW);
  const ok = (overrides: Record<string, unknown>) => schema.safeParse({ ...input, ...overrides }).success;

  it("accepts a valid split", () => {
    expect(ok({})).toBe(true);
    expect(ok({ parts: [{ id: "keep", pct: 100 }], end: undefined })).toBe(true);
  });

  it("refuses bad splits, amounts and dates", () => {
    expect(ok({ parts: [{ id: "keep", pct: 60 }, { id: "coingecko:solana", pct: 30 }] })).toBe(false); // 90%
    expect(ok({ parts: [{ id: "keep", pct: 50.5 }, { id: "coingecko:solana", pct: 49.5 }] })).toBe(false);
    expect(ok({ parts: [{ id: "keep", pct: 50 }, { id: "keep", pct: 50 }] })).toBe(false);
    expect(
      ok({ parts: ["keep", "coingecko:a", "coingecko:b", "coingecko:c"].map((id) => ({ id, pct: 25 })) }),
    ).toBe(false);
    expect(ok({ amountUsd: 0.5 })).toBe(false);
    expect(ok({ amountUsd: 100_001 })).toBe(false);
    expect(ok({ start: "2024-12-01" })).toBe(false); // more than 2 years ago
    expect(ok({ end: "2026-12-10" })).toBe(false); // future
    expect(ok({ start: "2026-12-09" })).toBe(false); // start == end
    expect(ok({ start: "2026-02-30" })).toBe(false);
    expect(ok({ currency: "EUR" })).toBe(false);
  });

  it("refuses ids outside the allowlist", () => {
    for (const id of [
      "kvault:not-base58!",
      "kvault:11111111111111111111111111111111111111111111111",
      "coingecko:../../admin",
      "coingecko:SOL",
      "https://evil.example/x",
      "meteora:abc",
    ]) {
      expect(ok({ parts: [{ id, pct: 100 }] }), id).toBe(false);
    }
  });
});
