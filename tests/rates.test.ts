import { afterEach, describe, expect, it, vi } from "vitest";

import { clearCache } from "../server/services/cache";
import { getSavingRates, liveRatesEnabled, readLiveRates } from "../server/services/rates";
import { KAMINO_USDC_RESERVE, SAVING_RATES } from "../shared/saving-rates";

const NOW = new Date("2026-12-07T10:00:00Z");

const kaminoReserves = [
  {
    reserve: KAMINO_USDC_RESERVE,
    supplyApy: "0.031",
    totalSupply: "100",
    totalBorrow: "80",
    totalSupplyUsd: "100",
    totalBorrowUsd: "80",
  },
];
const kaminoHistory = {
  history: [
    {
      timestamp: "2026-12-06T00:00:00.000Z",
      metrics: { supplyInterestAPY: 0.031, totalSupply: "100", totalBorrows: "80", actualAvailableLiquidityUsd: "20", protocolTakeRate: 0.1, supplyRewardsApy: 0 },
    },
  ],
};
const jupiterTokens = [
  {
    symbol: "jlUSDC",
    decimals: 6,
    asset: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
    totalAssets: "1000000",
    supplyRate: "300",
    rewardsRate: "20",
    totalRate: "320",
    liquiditySupplyData: { withdrawable: "500000" },
  },
];
const jito = { apy: [{ data: 0.05, date: "2026-12-06T23:00:00Z" }], tvl: [{ data: 1e15, date: "2026-12-06T23:00:00Z" }] };

function fakeFetch(failing: string[] = []) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const body = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (failing.some((f) => url.includes(f))) return new Response("upstream says no at https://secret.example/?api_key=abc", { status: 503 });
    if (url.includes("/metrics/history")) return body(kaminoHistory);
    if (url.includes("api.kamino.finance")) return body(kaminoReserves);
    if (url.includes("lite-api.jup.ag")) return body(jupiterTokens);
    if (url.includes("jito")) return body(jito);
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
}

afterEach(() => {
  clearCache("rates:");
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("liveRatesEnabled", () => {
  it("is on unless switched off", () => {
    expect(liveRatesEnabled({})).toBe(true);
    expect(liveRatesEnabled({ KOBBY_LIVE_RATES: "true" })).toBe(true);
    for (const off of ["0", "false", "off", "no", " OFF "]) expect(liveRatesEnabled({ KOBBY_LIVE_RATES: off })).toBe(false);
  });
});

describe("readLiveRates", () => {
  it("reads all three venues and stamps them with the read time", async () => {
    const r = await readLiveRates(fakeFetch(), NOW);
    expect(r.mode).toBe("live");
    expect(r.fallback).toEqual([]);
    expect(r.rates.fetchedAt).toBe("2026-12-07T10:00:00Z");
    expect(r.rates.kamino.interestApyPct).toBeCloseTo(3.1, 5);
    expect(r.rates.kamino.history.days).toHaveLength(1);
    expect(r.rates.jupiter.totalApyPct).toBeCloseTo(3.2, 5);
    expect(r.rates.jito.apyPct).toBeCloseTo(5, 5);
  });

  it("falls back to the dated snapshot for a venue that fails, and says which", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await readLiveRates(fakeFetch(["lite-api.jup.ag"]), NOW);
    expect(r.mode).toBe("mixed");
    expect(r.fallback).toEqual(["jupiter"]);
    expect(r.rates.jupiter).toEqual(SAVING_RATES.jupiter);
    expect(r.rates.jupiter.fetchedAt).toBe("2026-12-06T07:52:48Z");
    expect(r.note).not.toMatch(/https?:|api_key|503/);
  });

  it("is the snapshot when every venue fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await readLiveRates(fakeFetch(["kamino", "jup.ag", "jito"]), NOW);
    expect(r.mode).toBe("snapshot");
    expect(r.rates.kamino).toEqual(SAVING_RATES.kamino);
  });

  it("keeps the snapshot's chart when only the history read fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await readLiveRates(fakeFetch(["/metrics/history"]), NOW);
    expect(r.rates.kamino.interestApyPct).toBeCloseTo(3.1, 5);
    expect(r.rates.kamino.history).toEqual(SAVING_RATES.kamino.history);
  });

  it("treats a 200 with no usable number as a failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const empty = vi.fn(async () => new Response("[]", { status: 200 })) as unknown as typeof fetch;
    const r = await readLiveRates(empty, NOW);
    expect(r.mode).toBe("snapshot");
  });
});

describe("getSavingRates", () => {
  it("serves the snapshot without any network when switched off", async () => {
    vi.stubEnv("KOBBY_LIVE_RATES", "false");
    const fetcher = fakeFetch();
    const r = await getSavingRates(fetcher);
    expect(r.mode).toBe("snapshot");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("caches a live read for at least ten minutes", async () => {
    vi.stubEnv("KOBBY_LIVE_RATES", "true");
    const fetcher = fakeFetch();
    await getSavingRates(fetcher);
    const calls = (fetcher as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    await getSavingRates(fetcher);
    expect((fetcher as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(calls);
  });
});
