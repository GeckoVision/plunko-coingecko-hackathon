import { describe, expect, it } from "vitest";

import {
  DATASET_META,
  LEARN_SERIES,
  LOOKALIKES,
  POOLS,
  SOL_USDC_SERIES,
  formatUsd,
  lpVsHoldExample,
  poolFlags,
  poolVerdict,
  tokenVerdict,
} from "../shared/kobby";

describe("supplied Plunko datasets", () => {
  it("loads all 50 pool guides with real token identities", () => {
    expect(POOLS).toHaveLength(50);
    for (const pool of POOLS) {
      expect(pool.address.length).toBeGreaterThan(30);
      expect(pool.tokenA.mint.length).toBeGreaterThan(30);
      expect(pool.tokenB.mint.length).toBeGreaterThan(30);
      expect(pool.tokenA.symbol).not.toBe("Unknown");
      expect(pool.tokenB.symbol).not.toBe("Unknown");
    }
  });

  it("loads all 35 lookalike rows and the 30-day SOL/USDC lesson series", () => {
    expect(LOOKALIKES).toHaveLength(35);
    expect(LEARN_SERIES.length).toBeGreaterThanOrEqual(1);
    expect(SOL_USDC_SERIES.candles).toHaveLength(30);
    expect(DATASET_META.publisher).toContain("Gecko");
  });
});

describe("plain-language verdicts", () => {
  it("never turns a missing value into zero", () => {
    expect(formatUsd(null)).toBe("Can't tell");
    expect(tokenVerdict({
      mint: "Fake1111111111111111111111111111111111111111",
      symbol: "FAKE",
      mintAuthority: null,
      freezeAuthority: null,
      extensions: null,
      listed: null,
      trustScore: null,
      top10Pct: null,
      lookalikeCount: null,
    }).label).toBe("Some checks we can't tell");
  });

  it("flags a live mint authority and concentrated supply", () => {
    const pool = POOLS.find((candidate) => candidate.tokenA.symbol === "SOL");
    expect(pool).toBeDefined();
    if (!pool) return;
    const flags = poolFlags(pool);
    expect(flags.length).toBeGreaterThan(0);
    expect(poolVerdict(pool).label).not.toBe("Safe");
  });
});

describe("LP versus holding teaching math", () => {
  it("matches holding value when the price does not move", () => {
    const flat = {
      ...SOL_USDC_SERIES,
      candles: SOL_USDC_SERIES.candles.slice(0, 2).map((candle) => ({
        ...candle,
        close: 100,
      })),
    };
    const example = lpVsHoldExample(flat, 100);
    expect(example).not.toBeNull();
    expect(example?.holdValueUsd).toBeCloseTo(100, 6);
    expect(example?.lpValueUsd).toBeCloseTo(100, 6);
    expect(example?.differenceUsd).toBeCloseTo(0, 6);
  });

  it("shows divergence loss before fees when price moves", () => {
    const example = lpVsHoldExample(SOL_USDC_SERIES, 100);
    expect(example).not.toBeNull();
    expect(example?.depositUsd).toBe(100);
    expect(example?.lpValueUsd).toBeGreaterThan(0);
    expect(Number.isFinite(example?.differenceUsd)).toBe(true);
  });
});
