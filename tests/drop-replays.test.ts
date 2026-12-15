import { describe, expect, it } from "vitest";

import {
  DROP,
  bidAskReplay,
  bidAskStarts,
  fallToLiquidation,
  leverageReplay,
  leverageTable,
  loopPct,
  poolHoldValue,
  poolReplay,
  shortDay,
  weeklyTable,
  weeklyVsLump,
} from "../shared/drop-replays";
import { LESSONS } from "../shared/lessons";

describe("weekly vs all at once", () => {
  it("matches a hand-worked case", () => {
    // 100 at 10 buys 10 coins; 50 at 10 + 50 at 5 buys 15 coins; last price 8.
    const prices = [10, 0, 0, 0, 0, 0, 0, 5, 8];
    const days = prices.map((_, i) => `2026-01-0${i + 1}`);
    const r = weeklyVsLump(prices, days, 0, 100, 2);
    expect(r.allAtOnce).toBeCloseTo(80);
    expect(r.weekly).toBeCloseTo(120);
  });

  it("refuses a start without enough days after it", () => {
    expect(() => weeklyVsLump([1, 2, 3], ["a", "b", "c"], 0, 100, 2)).toThrow(
      RangeError,
    );
  });

  it("builds rows from the bundled snapshot, every start before the last 8 weeks", () => {
    const rows = weeklyTable(1000, 8);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const r of rows) {
      expect(r.allAtOnce).toBeGreaterThan(0);
      expect(r.weekly).toBeGreaterThan(0);
    }
  });
});

describe("borrowing to buy more", () => {
  it("liquidates at the line the maths says", () => {
    expect(fallToLiquidation(1.5, 0.75)).toBeCloseTo(5 / 9);
    expect(fallToLiquidation(2, 0.75)).toBeCloseTo(1 / 3);
  });

  it("at 1x it equals holding SOL (no loan)", () => {
    const r = leverageReplay(0, 1);
    expect(r.liquidatedOn).toBeNull();
    expect(r.endBrl).toBeCloseTo(r.solOnlyBrl, 6);
  });

  it("the December 2025 start at 1.5x hits the liquidation line in this snapshot", () => {
    const first = leverageTable(1.5)[0];
    expect(first.start).toBe(DROP.solDaily.t[0]);
    expect(first.liquidatedOn).not.toBeNull();
    expect(first.endBrl).toBe(0);
  });
});

describe("pool replay", () => {
  it("left alone, it ends no better than holding plus tips can explain", () => {
    const stay = poolReplay(100, null);
    expect(stay.moves).toBe(0);
    expect(stay.tips).toBeGreaterThan(0);
    expect(stay.hoursInRange).toBeLessThanOrEqual(DROP.pool.hours.length);
    // SOL fell all month: the position ends as SOL bought inside the opening range.
    expect(stay.value).toBeLessThan(poolHoldValue(100));
  });

  it("moving more often earns more tips but, in this falling month, ends lower", () => {
    const stay = poolReplay(100, null);
    const often = poolReplay(100, 6);
    expect(often.moves).toBeGreaterThan(0);
    expect(often.tips).toBeGreaterThan(stay.tips);
    expect(often.value + often.tips).toBeLessThan(stay.value + stay.tips);
  });
});

describe("bid-ask steps", () => {
  it("in a fall it pays less per SOL than buying at the start, and keeps the tips", () => {
    const r = bidAskReplay(0, 20);
    expect(r.avgBuy).not.toBeNull();
    expect(r.avgBuy!).toBeLessThan(r.startPrice);
    expect(r.end).toBeGreaterThan(r.solAtStart);
  });

  it("started at the month's lowest close it buys nothing and misses the rise", () => {
    const starts = bidAskStarts();
    const low = starts.reduce((a, b) =>
      DROP.pool.hours[b][3] < DROP.pool.hours[a][3] ? b : a,
    );
    const r = bidAskReplay(low, 20);
    const last = DROP.pool.hours[DROP.pool.hours.length - 1][3];
    expect(last).toBeGreaterThan(r.startPrice);
    expect(r.end).toBeLessThan(r.solAtStart);
  });

  it("refuses a start outside the data", () => {
    expect(() => bidAskReplay(-1)).toThrow(RangeError);
  });
});

describe("rates", () => {
  it("looping adds the stake-minus-borrow spread once per extra turn", () => {
    expect(loopPct(1, 5, 4)).toBe(5);
    expect(loopPct(5, 5, 4)).toBe(9);
    expect(loopPct(5, 4, 5)).toBe(0);
  });
});

describe("drop lessons", () => {
  const drop = LESSONS.filter((l) => l.track === "drop");

  it("has five lessons, each a replay with one correct answer and a dated source", () => {
    expect(drop).toHaveLength(5);
    for (const l of drop) {
      expect(l.interaction.type).toBe("replay");
      if (l.interaction.type !== "replay") continue;
      expect(l.interaction.choices.filter((c) => c.correct)).toHaveLength(1);
      for (const r of l.interaction.rows)
        expect(r.cells).toHaveLength(l.interaction.header.length - 1);
      expect(l.source).toContain(shortDay(DROP.fetchedAt.slice(0, 10)));
    }
  });

  it("never prints a number that is not a number", () => {
    for (const l of drop)
      expect(JSON.stringify(l)).not.toMatch(/NaN|Infinity|undefined/);
  });
});
