import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearCache } from "../server/services/cache";
import type { FetchLike } from "../server/services/trade-price";
import { getWeather, snapshotWeather } from "../server/services/weather";
import { WEATHER_THRESHOLDS, weatherFromSeries } from "../shared/weather";

/** 31 closes whose daily log returns alternate +r, -r: volatility = r * sqrt(365) (sample sd, n = 30 -> scaled). */
function zigzag(dailyLogReturn: number, start = 100): number[] {
  const closes = [start];
  for (let index = 0; index < 30; index++) closes.push(closes[closes.length - 1] * Math.exp(index % 2 === 0 ? dailyLogReturn : -dailyLogReturn));
  return closes;
}

/** Expected annualized vol (percent) of a zigzag: sample sd of 30 values of ±r with mean 0 is r * sqrt(30/29). */
const zigzagVol = (r: number) => r * Math.sqrt(30 / 29) * Math.sqrt(365) * 100;

/** Steady drift: every daily log return equal, so volatility is 0 and only the move counts. */
function drift(totalMovePct: number): number[] {
  const step = Math.log(1 + totalMovePct / 100) / 30;
  return Array.from({ length: 31 }, (_, index) => 100 * Math.exp(step * index));
}

describe("weatherFromSeries", () => {
  it("computes annualized realized volatility of daily log returns and the 30-day move", () => {
    const reading = weatherFromSeries(zigzag(0.02));
    expect(reading?.volatilityPct).toBeCloseTo(zigzagVol(0.02), 1);
    expect(reading?.movePct).toBe(0);
    expect(reading?.days).toBe(30);
  });

  it("maps volatility onto the stated thresholds (50% and 80% a year)", () => {
    // r such that vol sits just either side of each threshold.
    const rFor = (volPct: number) => volPct / (Math.sqrt(30 / 29) * Math.sqrt(365) * 100);
    expect(weatherFromSeries(zigzag(rFor(WEATHER_THRESHOLDS.breezyVolPct - 1)))?.state).toBe("sunny");
    expect(weatherFromSeries(zigzag(rFor(WEATHER_THRESHOLDS.breezyVolPct + 1)))?.state).toBe("breezy");
    expect(weatherFromSeries(zigzag(rFor(WEATHER_THRESHOLDS.stormyVolPct - 1)))?.state).toBe("breezy");
    expect(weatherFromSeries(zigzag(rFor(WEATHER_THRESHOLDS.stormyVolPct + 1)))?.state).toBe("stormy");
  });

  it("lets a big 30-day move make calm volatility rougher (15% and 30%)", () => {
    expect(weatherFromSeries(drift(10))?.state).toBe("sunny");
    expect(weatherFromSeries(drift(-16))?.state).toBe("breezy");
    expect(weatherFromSeries(drift(31))?.state).toBe("stormy");
    expect(weatherFromSeries(drift(-31))?.movePct).toBe(-31);
  });

  it("reads only the last 31 closes, and refuses short or broken series", () => {
    const long = [...Array.from({ length: 50 }, (_, index) => (index % 2 ? 50 : 150)), ...drift(5)];
    expect(weatherFromSeries(long)?.state).toBe("sunny");
    expect(weatherFromSeries([1, 2, 3])).toBeNull();
    expect(weatherFromSeries([...drift(5).slice(0, 30), 0])).toBeNull();
    expect(weatherFromSeries([...drift(5).slice(0, 30), Number.NaN])).toBeNull();
  });
});

describe("kobby.weather service", () => {
  const NOW = new Date("2026-12-09T12:00:00Z");
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    clearCache("weather:");
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  function fakeCoinGecko(prices: unknown, status = 200) {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetch: FetchLike = async (url, init) => {
      calls.push({ url, headers: init?.headers ?? {} });
      return { ok: status === 200, status, json: async () => ({ prices }) };
    };
    return { fetch, calls };
  }

  const dayMs = 86_400_000;
  const series = drift(40).map((value, index) => [NOW.getTime() - (30 - index) * dayMs, value]);

  it("reads SOL from market_chart/range with the key in a header, and reports live", async () => {
    const { fetch, calls } = fakeCoinGecko(series);
    const result = await getWeather({ fetch, env: { COINGECKO_API_KEY: "cg-secret" }, now: NOW });
    expect(result.mode).toBe("live");
    expect(result.state).toBe("stormy");
    expect(result.movePct).toBe(40);
    expect(result.to).toBe("2026-12-09");
    const url = new URL(calls[0].url);
    expect(url.hostname).toBe("pro-api.coingecko.com");
    expect(url.pathname).toBe("/api/v3/coins/solana/market_chart/range");
    expect(calls[0].url).not.toContain("cg-secret");
    expect(calls[0].headers["x-cg-pro-api-key"]).toBe("cg-secret");
    expect(JSON.stringify(result)).not.toContain("cg-secret");
  });

  it("falls back to the bundled snapshot, marked snapshot, when CoinGecko fails, without logging the key", async () => {
    const { fetch } = fakeCoinGecko(null, 500);
    const result = await getWeather({ fetch, env: { COINGECKO_API_KEY: "cg-secret" }, now: NOW });
    expect(result.mode).toBe("snapshot");
    expect(result).toEqual(snapshotWeather());
    expect(result.source.label).toContain("bundled snapshot");
    expect(warn.mock.calls.flat().join(" ")).not.toContain("cg-secret");
  });

  it("the snapshot itself yields a weather reading", () => {
    const snapshot = snapshotWeather();
    expect(["sunny", "breezy", "stormy"]).toContain(snapshot.state);
    expect(snapshot.days).toBe(30);
    expect(snapshot.volatilityPct).toBeGreaterThan(0);
  });
});
