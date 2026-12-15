import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { backtestInputSchema, runBacktest, type BacktestDeps } from "../server/services/backtest";
import { cdbIncomeTaxRate, cdbNetReturnPct, fxRange, reaisReturnPct, valueOnOrBefore } from "../server/services/backtest-math";
import { clearCache } from "../server/services/cache";
import type { FetchLike } from "../server/services/trade-price";
import type { BacktestReais } from "../shared/backtest";
import { backtestCredits, backtestRequest } from "../shared/plan";
import { BRAZIL_TIME_ZONES, REAIS_SOURCE_NOTE, deviceInBrazil, reaisLines, showReaisLines } from "../shared/reais";

/**
 * "In reais" on Backtest: a dollar result seen from Brazil. The plan at Banco Central's PTAX on
 * the same dates, a 100% CDI CDB after the regressive income tax, and the dollar's range. The
 * maths is checked against cases worked by hand.
 */

const NOW = new Date("2026-12-09T12:00:00Z");
const VAULT = "HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E";
const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

afterEach(() => {
  clearCache();
  vi.restoreAllMocks();
});

describe("CDB net of income tax (hand-computed)", () => {
  it("compounds the daily CDI and taxes only the gain: two days at 1% a day", () => {
    // 100 -> 101 -> 102.01. Held 2 days: 22.5% of the 2.01 gain = 0.45225. Net gain 1.55775.
    const days = ["2026-01-05", "2026-01-06", "2026-01-07"];
    const cdi = [
      { day: "2026-01-05", value: 1 },
      { day: "2026-01-06", value: 1 },
    ];
    expect(cdbNetReturnPct(days, cdi)).toBeCloseTo(1.55775, 10);
  });

  it("uses the regressive table: 22.5% to 180 days, 20% to 360, 17.5% to 720, 15% above", () => {
    expect(cdbIncomeTaxRate(1)).toBe(0.225);
    expect(cdbIncomeTaxRate(180)).toBe(0.225);
    expect(cdbIncomeTaxRate(181)).toBe(0.2);
    expect(cdbIncomeTaxRate(360)).toBe(0.2);
    expect(cdbIncomeTaxRate(361)).toBe(0.175);
    expect(cdbIncomeTaxRate(720)).toBe(0.175);
    expect(cdbIncomeTaxRate(721)).toBe(0.15);
    // One 10% step, held for each bracket: net = 10 * (1 - rate).
    const cdi = [{ day: "2026-01-01", value: 10 }];
    expect(cdbNetReturnPct(["2026-01-01", "2026-06-30"], cdi)).toBeCloseTo(7.75, 10); // 180 days
    expect(cdbNetReturnPct(["2026-01-01", "2026-07-01"], cdi)).toBeCloseTo(8, 10); // 181 days
    expect(cdbNetReturnPct(["2026-01-01", "2026-12-28"], cdi)).toBeCloseTo(8.25, 10); // 361 days
    expect(cdbNetReturnPct(["2026-01-01", "2027-12-23"], cdi)).toBeCloseTo(8.5, 10); // 721 days
  });

  it("a realistic year: 250 business days at 0.05% a day, held 365 days", () => {
    // 1.0005^250 = 1.133113... gross gain 13.3113%; 17.5% tax leaves 10.9818%.
    const cdi = Array.from({ length: 250 }, (_, k) => ({ day: new Date(Date.UTC(2026, 0, 1) + k * 86_400_000).toISOString().slice(0, 10), value: 0.05 }));
    const gross = (1.0005 ** 250 - 1) * 100;
    expect(gross).toBeCloseTo(13.3113, 3);
    expect(cdbNetReturnPct(["2026-01-01", "2027-01-01"], cdi)).toBeCloseTo(gross * 0.825, 8);
    expect(cdbNetReturnPct(["2026-01-01", "2027-01-01"], cdi)).toBeCloseTo(10.9818, 3);
  });

  it("counts no rate dated before the start or on the last day, and is 0 with no rates", () => {
    const cdi = [
      { day: "2025-12-31", value: 5 },
      { day: "2026-01-02", value: 1 },
      { day: "2026-01-05", value: 5 },
    ];
    expect(cdbNetReturnPct(["2026-01-01", "2026-01-05"], cdi)).toBeCloseTo(0.775, 10);
    expect(cdbNetReturnPct(["2026-01-01", "2026-01-05"], [])).toBe(0);
  });
});

describe("the plan in reais (hand-computed)", () => {
  it("converts both ends at that day's rate", () => {
    // $1,000 at R$5.00 = R$5,000; $1,040 at R$5.50 = R$5,720: +14.4%.
    expect(reaisReturnPct(1_000, 1_040, 5, 5.5)).toBeCloseTo(14.4, 10);
    // The dollar fell to R$4.50: R$4,680, so -6.4% in reais on a plan that grew 4% in dollars.
    expect(reaisReturnPct(1_000, 1_040, 5, 4.5)).toBeCloseTo(-6.4, 10);
    // A flat dollar leaves the dollar return.
    expect(reaisReturnPct(1_000, 1_040, 5.2, 5.2)).toBeCloseTo(4, 10);
  });

  it("reads the rate in force on a day: that day's, or the last business day's within 4 days", () => {
    const ptax = [
      { day: "2026-12-04", value: 5.4 },
      { day: "2026-12-07", value: 5.5 },
    ];
    expect(valueOnOrBefore(ptax, "2026-12-07", 4)).toBe(5.5);
    expect(valueOnOrBefore(ptax, "2026-12-06", 4)).toBe(5.4); // Sunday carries Friday
    expect(valueOnOrBefore(ptax, "2026-12-03", 4)).toBeNull();
    expect(valueOnOrBefore(ptax, "2026-12-20", 4)).toBeNull();
  });

  it("finds the dollar's lowest and highest in the period, counting the first day's rate", () => {
    const ptax = [
      { day: "2026-01-02", value: 6.1 },
      { day: "2026-03-10", value: 5.2 },
      { day: "2026-06-01", value: 5.9 },
      { day: "2026-12-20", value: 9 },
    ];
    expect(fxRange(ptax, "2026-02-01", "2026-12-09", 5.6)).toEqual({ low: 5.2, high: 5.9 });
    expect(fxRange(ptax, "2026-07-01", "2026-12-09", 5.6)).toEqual({ low: 5.6, high: 5.6 });
  });
});

// ---------- kobby.backtest with `reais` ----------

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

function fakeFetch(routes: { match: string; body?: unknown; fail?: boolean }[], usdc: Parameters<typeof usdcAnswer>[1] | "fail" = { brl: (day) => 5 + window.indexOf(day) * 0.01 }) {
  const calls: string[] = [];
  const fetch: FetchLike = async (url) => {
    calls.push(url);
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

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, k) => new Date(Date.parse(`${from}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10));
const window = days("2026-11-25", 15); // 25 Nov .. 9 Dec
const vaultRows = window.map((day, k) => ({ timestamp: `${day}T00:00:00.000Z`, tokensPerShare: String(1 + k * 0.001) }));
const brDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const weekday = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
// The dollar climbs a centavo a calendar day: R$5.00 on 25 Nov, R$5.14 on 9 Dec.
const ptax = window.map((day, k) => ({ day, k })).filter(({ day }) => weekday(day)).map(({ day, k }) => ({ data: brDay(day), valor: (5 + k * 0.01).toFixed(2) }));
const cdi = window.filter(weekday).map((day) => ({ data: brDay(day), valor: "0.05" }));
const deps = (fetch: FetchLike): BacktestDeps => ({ fetch, env: {}, now: NOW });
const input = { parts: [{ id: `kvault:${VAULT}`, pct: 100 }], amountUsd: 1000, start: "2026-11-25", end: "2026-12-09", currency: "USD" as const };
const allRoutes = [
  { match: "api.kamino.finance", body: vaultRows },
  { match: "bcdata.sgs.1/", body: ptax },
  { match: "bcdata.sgs.12/", body: cdi },
];

describe("runBacktest with reais: true", () => {
  it("adds the three numbers from Banco Central's series on the run's own dates", async () => {
    const { fetch, calls } = fakeFetch(allRoutes);
    const result = await runBacktest({ ...input, reais: true }, deps(fetch));
    expect(result.currency).toBe("USD");
    expect(result.endValue).toBe(1014);
    // In reais: 1014 * 5.14 / (1000 * 5.00) = 5211.96 / 5000 = +4.2392%.
    expect(result.reais?.planReturnPct).toBe(4.24);
    // CDB: 10 business days before 9 Dec at 0.05% = +0.50113% gross; 22.5% tax leaves +0.38837%.
    expect(result.reais?.cdbNetReturnPct).toBe(0.39);
    expect(result.reais?.cdbTaxRatePct).toBe(22.5);
    expect(result.reais).toMatchObject({ usdBrlStart: 5, usdBrlEnd: 5.14, usdBrlLow: 5, usdBrlHigh: 5.14 });
    expect(calls.some((url) => url.startsWith("https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/"))).toBe(true);
    expect(calls.some((url) => url.startsWith("https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/"))).toBe(true);
    // CoinGecko for USDC's price (dollars and reais), Kamino for the vault, Banco Central for PTAX and CDI.
    expect(backtestCredits(result)).toEqual(["coingecko", "kamino", "bcb"]);
    expect(result.reais).toMatchObject({ fxSource: "CoinGecko", usdcBrlStart: 5, usdcBrlEnd: 5.14 });
    expect(result.notes.join(" ")).toMatch(/USDC's CoinGecko price in reais.*PTAX is the official rate/);
    expect(result.mode).toBe("live");
  });

  it("leaves the dollar result exactly as it is without the flag, and reads nothing from Banco Central", async () => {
    const plain = fakeFetch(allRoutes);
    const without = await runBacktest(input, deps(plain.fetch));
    expect(without.reais).toBeUndefined();
    expect(plain.calls.every((url) => !url.includes("bcb.gov.br"))).toBe(true);
    expect(backtestCredits(without)).toEqual(["coingecko", "kamino"]);
    clearCache();
    const flagged = await runBacktest({ ...input, reais: true }, deps(fakeFetch(allRoutes).fetch));
    for (const key of ["start", "end", "days", "startValue", "endValue", "returnPct", "worst", "path", "parts", "gaps"] as const) {
      expect(flagged[key], key).toEqual(without[key]);
    }
  });

  it("drops the lines, and nothing else, when the dollar rate does not answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch([allRoutes[0], { match: "bcdata.sgs.1/", fail: true }, allRoutes[2]]);
    const result = await runBacktest({ ...input, reais: true }, deps(fetch));
    expect(result.reais).toBeUndefined();
    expect(result.endValue).toBe(1014);
    expect(result.mode).toBe("live");
    expect(result.notes.join(" ")).toMatch(/no lines in reais this time/);
    expect(backtestCredits(result)).toEqual(["coingecko", "kamino"]);
  });

  it("keeps the plan and dollar lines when only the CDI series fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch([allRoutes[0], allRoutes[1], { match: "bcdata.sgs.12/", fail: true }]);
    const result = await runBacktest({ ...input, reais: true }, deps(fetch));
    expect(result.reais?.planReturnPct).toBe(4.24);
    expect(result.reais?.cdbNetReturnPct).toBeNull();
  });

  it("falls back to PTAX for the reais lines when CoinGecko's USDC in reais does not answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch } = fakeFetch(allRoutes, { brl: () => Number.NaN });
    const result = await runBacktest({ ...input, reais: true }, deps(fetch));
    expect(result.reais).toMatchObject({ planReturnPct: 4.24, fxSource: "Banco Central do Brasil" });
    expect(result.reais?.usdcBrlStart).toBeUndefined();
  });

  it("a run already in reais ignores the flag: it has its own CDB line", async () => {
    const { fetch } = fakeFetch(allRoutes);
    const result = await runBacktest({ ...input, currency: "BRL", reais: true }, deps(fetch));
    expect(result.currency).toBe("BRL");
    expect(result.cdb).toBeDefined();
    expect(result.reais).toBeUndefined();
  });

  it("the input schema takes the flag and nothing else new", () => {
    const schema = backtestInputSchema(() => NOW);
    expect(schema.safeParse({ ...input, reais: true }).success).toBe(true);
    expect(schema.safeParse(input).success).toBe(true);
    expect(schema.safeParse({ ...input, reais: "yes" }).success).toBe(false);
    expect(schema.safeParse({ ...input, brazil: true }).success).toBe(false);
  });
});

describe("who sees the lines", () => {
  it("a device whose first locale is Brazil's, or whose time zone is in Brazil", () => {
    expect(deviceInBrazil({ locales: ["pt-BR", "en-US"], timeZone: "Europe/Lisbon" })).toBe(true);
    expect(deviceInBrazil({ locales: ["en-BR"], timeZone: null })).toBe(true);
    expect(deviceInBrazil({ locales: ["pt_BR"], timeZone: null })).toBe(true);
    expect(deviceInBrazil({ locales: ["en-US"], timeZone: "America/Sao_Paulo" })).toBe(true);
    expect(deviceInBrazil({ locales: ["en-US"], timeZone: "America/Manaus" })).toBe(true);
    for (const zone of BRAZIL_TIME_ZONES) expect(deviceInBrazil({ locales: [], timeZone: zone }), zone).toBe(true);
  });

  it("not Portugal, not a second-choice locale, not an unknown device", () => {
    expect(deviceInBrazil({ locales: ["pt-PT"], timeZone: "Europe/Lisbon" })).toBe(false);
    expect(deviceInBrazil({ locales: ["pt"], timeZone: null })).toBe(false);
    expect(deviceInBrazil({ locales: ["en-US", "pt-BR"], timeZone: "America/New_York" })).toBe(false);
    expect(deviceInBrazil({ locales: ["es-AR"], timeZone: "America/Argentina/Buenos_Aires" })).toBe(false);
    expect(deviceInBrazil({ locales: [], timeZone: null })).toBe(false);
    expect(deviceInBrazil(null)).toBe(false);
  });

  it("only for a goal that is not in reais: a goal in reais already runs in reais with the CDB first", () => {
    const brazil = { locales: ["pt-BR"], timeZone: "America/Sao_Paulo" };
    expect(showReaisLines("USD", brazil)).toBe(true);
    expect(showReaisLines("EUR", brazil)).toBe(true);
    expect(showReaisLines("BRL", brazil)).toBe(false);
    expect(showReaisLines("USD", { locales: ["en-US"], timeZone: "America/New_York" })).toBe(false);
  });

  it("the request asks for the lines only on a dollar run", () => {
    const split = { parts: [{ id: "steady" as const, pct: 100 }], why: "" };
    expect(backtestRequest(split, { currency: "USD", target: 1000 }, "2026-12-09", { reais: true }).reais).toBe(true);
    expect(backtestRequest(split, { currency: "EUR", target: 1000 }, "2026-12-09", { reais: true }).reais).toBe(true);
    expect("reais" in backtestRequest(split, { currency: "BRL", target: 1000 }, "2026-12-09", { reais: true })).toBe(false);
    expect("reais" in backtestRequest(split, { currency: "USD", target: 1000 }, "2026-12-09", { reais: false })).toBe(false);
    expect("reais" in backtestRequest(split, { currency: "USD", target: 1000 }, "2026-12-09")).toBe(false);
  });
});

describe("the three lines", () => {
  const reais: BacktestReais = { planReturnPct: 14.4, cdbNetReturnPct: 10.98, cdbTaxRatePct: 17.5, usdBrlStart: 5, usdBrlEnd: 5.5, usdBrlLow: 4.87, usdBrlHigh: 6.21 };

  it("says the plan in reais, the CDB after tax, and the dollar's range", () => {
    expect(reaisLines(reais)).toEqual([
      "In reais, this plan did +14.4%.",
      "A 100% CDI CDB did about +11.0% after income tax (17.5% for this length of time).",
      "The dollar moved between R$4.87 and R$6.21 in this period.",
    ]);
  });

  it("uses CoinGecko's USDC in reais for the plan line when it answered, PTAX named as the official rate", () => {
    expect(reaisLines({ ...reais, fxSource: "CoinGecko", usdcBrlStart: 5.01, usdcBrlEnd: 5.52 })).toEqual([
      "In reais (USDC at CoinGecko's price in reais), this plan did +14.4%.",
      "A 100% CDI CDB did about +11.0% after income tax (17.5% for this length of time).",
      "Official rate (PTAX): the dollar moved between R$4.87 and R$6.21 in this period.",
    ]);
    expect(read("components/kobby/backtest-card.tsx")).toMatch(/<DataCredits sources=\{\["coingecko", "bcb"\]\} \/>/);
  });

    it("shows a loss in reais as a loss, and leaves the CDB line out when CDI did not answer", () => {
    expect(reaisLines({ ...reais, planReturnPct: -6.4, cdbNetReturnPct: null })).toEqual([
      "In reais, this plan did −6.4%.",
      "The dollar moved between R$4.87 and R$6.21 in this period.",
    ]);
  });

  it("credits Banco Central next to the lines and calls both numbers past results", () => {
    expect(REAIS_SOURCE_NOTE).toBe("Dollar rate (PTAX) and CDI: Banco Central do Brasil. Both numbers are past results, not a promise.");
    const screen = read("components/kobby/backtest-card.tsx");
    expect(screen).toMatch(/reaisLines\(result\.reais\)/);
    expect(screen).toMatch(/\{REAIS_SOURCE_NOTE\}/);
    expect(screen).toMatch(/<DataCredits sources=\{\["bcb"\]\} \/>/);
    expect(screen).toMatch(/showReaisLines\(goal\.currency, readRegionHints\(\)\)/);
  });
});

describe("copy rules on the new screens and rules", () => {
  it("never says safe, guaranteed, risk-free or layer, and never 'information, not advice'", () => {
    for (const file of ["shared/mix.ts", "shared/reais.ts", "shared/profiles.ts", "shared/baskets.ts", "lib/device-region.ts", "app/plan/sign.tsx", "app/plan/track.tsx", "app/plan/index.tsx", "app/profile/[id].tsx", "app/baskets.tsx", "app/basket/[id].tsx", "components/kobby/backtest-card.tsx", "components/kobby/profile-ui.tsx"]) {
      const text = read(file);
      expect(text, file).not.toMatch(/\bsafe\b|\bsafest\b|guarantee|risk-free|\blayer\b/i);
      expect(text, file).not.toMatch(/information, not (financial )?advice/i);
    }
  });
});
