import { describe, expect, it } from "vitest";

import {
  KAMINO_USDC_RESERVE,
  SAVING_RATES,
  parseJitoStats,
  parseJupiterLendUsdc,
  parseKaminoHistory,
  parseKaminoReserve,
  peakLentOut,
} from "../shared/saving-rates";

const AT = "2026-12-06T07:52:48Z";

describe("parseKaminoReserve", () => {
  const rows = [
    // A near-empty USDC reserve in the same market: must not be picked.
    { reserve: "5xXxt9uVHrcT5b1KveAT5ZWgk2f74aDjnLEDDEeAxgpN", liquidityToken: "USDC", supplyApy: "0", totalSupply: "0.1", totalBorrow: "0", totalSupplyUsd: "0.09", totalBorrowUsd: "0" },
    {
      reserve: KAMINO_USDC_RESERVE,
      liquidityToken: "USDC",
      supplyApy: "0.030007922490387973",
      totalSupply: "159027964.52251814439",
      totalBorrow: "119684581.7952071352962528878467575801925",
      totalSupplyUsd: "158988226.61474325756",
      totalBorrowUsd: "119654675.0119081489372850601751424324084",
    },
  ];

  it("reads the main-market USDC reserve by address, in percent", () => {
    const r = parseKaminoReserve(rows, KAMINO_USDC_RESERVE);
    expect(r.interestApyPct).toBeCloseTo(3.0008, 3);
    expect(r.lentOutPct).toBeCloseTo(75.26, 1);
    expect(r.suppliedUsd).toBeCloseTo(158_988_226.6, 0);
  });

  it("returns nulls, never zeros, when the reserve is missing or a field is junk", () => {
    const r = parseKaminoReserve([{ reserve: KAMINO_USDC_RESERVE, supplyApy: "abc" }], KAMINO_USDC_RESERVE);
    expect(r.interestApyPct).toBeNull();
    expect(r.lentOutPct).toBeNull();
    expect(parseKaminoReserve("nope", KAMINO_USDC_RESERVE).interestApyPct).toBeNull();
  });
});

describe("parseKaminoHistory", () => {
  const history = {
    reserve: KAMINO_USDC_RESERVE,
    history: [
      {
        timestamp: "2026-10-30T00:00:00.000Z",
        metrics: { supplyInterestAPY: 0.2301, totalSupply: "100", totalBorrows: "95.4", actualAvailableLiquidityUsd: "5600000", protocolTakeRate: 0.1, supplyRewardsApy: 0 },
      },
      {
        // Early rows have no rewards field at all: that is unknown, not 0.
        timestamp: "2026-09-07T00:00:00.000Z",
        metrics: { supplyInterestAPY: 0.036, totalSupply: "100", totalBorrows: "81.6", actualAvailableLiquidityUsd: "22619977.5", protocolTakeRate: 0.1 },
      },
    ],
  };

  it("keeps one row per day, oldest first, with rewards null where the field is absent", () => {
    const days = parseKaminoHistory(history);
    expect(days.map((d) => d.day)).toEqual(["2026-09-07", "2026-10-30"]);
    expect(days[0].rewardsApyPct).toBeNull();
    expect(days[1].rewardsApyPct).toBe(0);
    expect(days[1].supplyApyPct).toBeCloseTo(23.01, 2);
    expect(days[1].lentOutPct).toBeCloseTo(95.4, 1);
  });

  it("finds the day the most money was lent out", () => {
    const peak = peakLentOut(parseKaminoHistory(history));
    expect(peak?.day).toBe("2026-10-30");
  });
});

describe("parseJupiterLendUsdc", () => {
  const tokens = [
    {
      symbol: "jlUSDC",
      decimals: 6,
      asset: { symbol: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
      totalAssets: "433327732997163",
      supplyRate: "302",
      rewardsRate: "27",
      totalRate: "329",
      liquiditySupplyData: { withdrawable: "103428541398198" },
    },
  ];

  it("reads rates from basis points and splits interest from rewards", () => {
    const j = parseJupiterLendUsdc(tokens);
    expect(j.interestApyPct).toBeCloseTo(3.02, 5);
    expect(j.rewardsApyPct).toBeCloseTo(0.27, 5);
    expect(j.totalApyPct).toBeCloseTo(3.29, 5);
    expect(j.withdrawableUsdc).toBeCloseTo(103_428_541.4, 0);
    expect(j.totalAssetsUsdc).toBeCloseTo(433_327_733.0, 0);
  });

  it("is all null when jlUSDC is not in the list", () => {
    expect(parseJupiterLendUsdc([]).totalApyPct).toBeNull();
  });
});

describe("parseJitoStats", () => {
  it("reads the daily APY series in percent and TVL in SOL", () => {
    const j = parseJitoStats({
      apy: [
        { data: 0.0492, date: "2026-09-01T23:52:08Z" },
        { data: 0.04877, date: "2026-12-05T23:42:44Z" },
      ],
      tvl: [{ data: 10023339750497363, date: "2026-12-05T23:42:44Z" }],
    });
    expect(j.apyPct).toBeCloseTo(4.877, 3);
    expect(j.apyAsOf).toBe("2026-12-05");
    expect(j.tvlSol).toBeCloseTo(10_023_339.75, 0);
    expect(j.history).toHaveLength(2);
  });
});

describe("the bundled snapshot", () => {
  it("is dated, sourced and built from the 6 Dec 2026 fetch", () => {
    expect(SAVING_RATES.fetchedAt).toBe(AT);
    for (const venue of [SAVING_RATES.kamino, SAVING_RATES.jupiter, SAVING_RATES.jito]) {
      expect(venue.sourceUrl).toMatch(/^https:\/\//);
      expect(venue.fetchedAt).toBe(AT);
    }
  });

  it("carries the measured numbers from the evidence", () => {
    expect(SAVING_RATES.kamino.interestApyPct).toBeCloseTo(3.0, 1);
    expect(SAVING_RATES.jupiter.totalApyPct).toBeCloseTo(3.29, 2);
    expect(SAVING_RATES.jito.apyPct).toBeCloseTo(4.88, 1);
    expect(SAVING_RATES.kamino.history.days).toHaveLength(90);
    const peak = peakLentOut(SAVING_RATES.kamino.history.days);
    expect(peak?.day).toBe("2026-10-30");
    expect(Math.round(peak?.lentOutPct ?? 0)).toBe(95);
    expect(Math.round(peak?.supplyApyPct ?? 0)).toBe(23);
  });
});
