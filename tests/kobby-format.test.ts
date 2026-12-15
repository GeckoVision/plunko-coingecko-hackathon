import { describe, expect, it } from "vitest";

import {
  POOLS,
  SOL_USDC_SERIES,
  busiestPool,
  formatPrice,
  formatSignedUsd,
  formatUsd,
  lpVsHoldExample,
  type LearnSeries,
} from "../shared/kobby";

describe("money sign", () => {
  it("puts a real minus sign before the dollar sign", () => {
    expect(formatUsd(-1.93)).toBe("−$1.93");
    expect(formatUsd(-1_250_000, true)).toBe("−$1.3M");
    expect(formatPrice(-0.5)).toBe("−$0.5");
    expect(formatSignedUsd(1.5)).toBe("+$1.50");
    expect(formatSignedUsd(-1.5)).toBe("−$1.50");
    expect(formatSignedUsd(0)).toBe("$0.00");
    expect(formatSignedUsd(null)).toBe("Can't tell");
  });

  it("adds billions and trillions to the compact form", () => {
    expect(formatUsd(480_334_630_569.57, true)).toBe("$480.3B");
    expect(formatUsd(2.5e12, true)).toBe("$2.5T");
  });
});

describe("learn series", () => {
  it("keeps every close it was given and spans 29 days across 30 closes", () => {
    expect(SOL_USDC_SERIES.candles).toHaveLength(30);
    const example = lpVsHoldExample(SOL_USDC_SERIES, 100);
    expect(example?.daySpan).toBe(29);
  });

  it("guards a missing last close instead of valuing it at zero", () => {
    const series: LearnSeries = {
      ...SOL_USDC_SERIES,
      candles: [
        { ...SOL_USDC_SERIES.candles[0], day: "2026-11-01", close: 100 },
        { ...SOL_USDC_SERIES.candles[1], day: "2026-11-02", close: null },
      ],
    };
    expect(lpVsHoldExample(series, 100)).toBeNull();
  });

  it("returns null for a missing first close", () => {
    const series: LearnSeries = {
      ...SOL_USDC_SERIES,
      candles: [
        { ...SOL_USDC_SERIES.candles[0], day: "2026-11-01", close: null },
        { ...SOL_USDC_SERIES.candles[1], day: "2026-11-02", close: 120 },
      ],
    };
    expect(lpVsHoldExample(series, 100)).toBeNull();
  });

  it("picks the busiest SOL / USDC pool for the fees lesson", () => {
    const busiest = busiestPool("SOL / USDC");
    const volumes = POOLS.filter((pool) => pool.pair === "SOL / USDC").map(
      (pool) => pool.volume24hUsd ?? 0,
    );
    expect(busiest?.volume24hUsd).toBe(Math.max(...volumes));
  });
});
