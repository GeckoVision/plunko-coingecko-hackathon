import { afterEach, describe, expect, it } from "vitest";

import { readFxHistory, resetFxCache, type FxDeps } from "../server/services/fx-history";
import { FX_COPY, dollarsVsLocal, dollarsVsLocalLines, weekly } from "../shared/fx";

const points = [
  { day: "2025-12-11", rate: 5.4 },
  { day: "2026-06-12", rate: 5.114 },
  { day: "2026-12-10", rate: 5.677 },
];

describe("your dollars vs your currency", () => {
  it("values the dollars bought a year ago at each week's price, against cash kept flat", () => {
    const r = dollarsVsLocal(points, 1000)!;
    expect(r.dollarsBought).toBe(185.19);
    expect(r.compare).toEqual([1000, 1000, 1000]);
    expect(r.dollars[0]).toBe(1000);
    expect(r.todayLocal).toBe(1051.3);
    expect(r.changePct).toBe(5.1);
    expect(dollarsVsLocalLines(r, "brl", "11 Dec 2025")[0]).toBe("R$1,000 turned into dollars on 11 Dec 2025 is worth R$1,051 today.");
  });

  it("says so when the local currency rose instead", () => {
    const r = dollarsVsLocal([{ day: "a", rate: 6 }, { day: "b", rate: 5 }], 1000)!;
    expect(r.changePct).toBeLessThan(0);
    expect(dollarsVsLocalLines(r, "brl", "1 Jan")[0]).toMatch(/real rose against the dollar/);
  });

  it("never claims dollars earn more than a savings account, and never promises", () => {
    for (const details of [FX_COPY.detailsBank, FX_COPY.detailsCash]) {
      expect(details).toMatch(/don't always earn more/);
      expect(details).toMatch(/not a promise/);
    }
    for (const word of ["safe", "guarantee", "instant", "layer"]) expect(Object.values(FX_COPY).join(" ").toLowerCase()).not.toContain(word);
  });

  it("keeps one point a week and always the last day", () => {
    const days = Array.from({ length: 20 }, (_, i) => ({ day: `d${i}`, rate: 5 + i / 100 }));
    const out = weekly(days);
    expect(out.map((p) => p.day)).toEqual(["d0", "d7", "d14", "d19"]);
  });
});

describe("the CoinGecko read", () => {
  afterEach(resetFxCache);
  const day = 86_400_000;
  const body = { prices: Array.from({ length: 60 }, (_, i) => [Date.UTC(2026, 9, 1) + i * day, 5 + i / 1000]) };
  const deps = (status = 200, now = Date.UTC(2026, 11, 10)): FxDeps & { urls: string[] } => {
    const urls: string[] = [];
    return {
      urls,
      env: {},
      now: () => now,
      fetch: (async (url: string) => {
        urls.push(url);
        return { ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body) };
      }) as unknown as FxDeps["fetch"],
    };
  };

  it("asks one fixed route for a year of daily USDC prices and keeps one a week", async () => {
    const d = deps();
    const result = await readFxHistory("brl", d);
    expect(result.ok).toBe(true);
    expect(d.urls[0]).toMatch(/\/coins\/usd-coin\/market_chart\?/);
    expect(d.urls[0]).toMatch(/vs_currency=brl/);
    if (result.ok) expect(result.points.length).toBe(10);
  });

  it("answers plainly when CoinGecko fails and nothing good was read before", async () => {
    expect(await readFxHistory("ars", deps(500))).toEqual({ ok: false, vs: "ars", reason: "CoinGecko's price history couldn't be read right now." });
  });
});
