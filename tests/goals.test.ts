import { describe, expect, it } from "vitest";

import {
  PRACTICE_DISCLAIMER,
  SAVING_OPTIONS,
  SOL_CLOSES,
  addMonths,
  formatMoney,
  lendingMonthGain,
  monthlyAmount,
  monthsLeft,
  monthsToGoal,
  optionToday,
  pauseFact,
  replayKeep,
  replayLending,
  replayStakedSol,
  windowLabel,
} from "../shared/goals";
import { SAVING_RATES, type JitoDay, type KaminoDay } from "../shared/saving-rates";

const day = (d: string, apy: number | null, lent: number | null = 80): KaminoDay => ({
  day: d,
  supplyApyPct: apy,
  rewardsApyPct: 0,
  lentOutPct: lent,
  withdrawableUsd: 1,
  protocolTakePct: 10,
});

describe("goal arithmetic (no return assumed)", () => {
  it("counts whole months from this month to the goal month", () => {
    expect(monthsLeft("2027-12", new Date("2026-12-06T12:00:00Z"))).toBe(12);
    expect(monthsLeft("2026-12", new Date("2026-12-06T12:00:00Z"))).toBe(0);
    expect(monthsLeft("2026-01", new Date("2026-12-06T12:00:00Z"))).toBe(0);
    expect(monthsLeft(null, new Date())).toBeNull();
    expect(monthsLeft("junk", new Date())).toBeNull();
  });

  it("adds months across a year end", () => {
    expect(addMonths(new Date("2026-12-06T12:00:00Z"), 12)).toBe("2027-12");
    expect(addMonths(new Date("2026-11-30T12:00:00Z"), 3)).toBe("2027-02");
  });

  it("splits what is left into equal monthly amounts, rounded up to a whole unit", () => {
    expect(monthlyAmount(1500, 0, 12)).toBe(125);
    expect(monthlyAmount(1000, 100, 7)).toBe(129);
    expect(monthlyAmount(1000, 1200, 6)).toBe(0);
    expect(monthlyAmount(1000, 0, 0)).toBeNull();
    expect(monthlyAmount(null, 0, 6)).toBeNull();
  });

  it("counts the months a monthly amount needs", () => {
    expect(monthsToGoal(1500, 0, 125)).toBe(12);
    expect(monthsToGoal(1500, 100, 125)).toBe(12);
    expect(monthsToGoal(1500, 0, 0)).toBeNull();
    expect(monthsToGoal(1500, 1500, 50)).toBe(0);
  });

  it("writes amounts in the goal's own currency, never converted", () => {
    expect(formatMoney(1500, "EUR")).toBe("€1,500");
    expect(formatMoney(1500, "BRL")).toBe("R$1,500");
    expect(formatMoney(12.5, "USD")).toBe("$12.50");
    expect(formatMoney(null, "USD")).toBe("Can't tell");
  });
});

describe("saving options", () => {
  it("are four, in a fixed order that nothing re-sorts", () => {
    expect(SAVING_OPTIONS.map((o) => o.id)).toEqual(["keep", "lend", "sol", "pools"]);
    expect(Object.isFrozen(SAVING_OPTIONS)).toBe(true);
  });

  it("each answer the same three questions", () => {
    for (const o of SAVING_OPTIONS) {
      expect(o.whoPays.length).toBeGreaterThan(0);
      expect(o.howLose.length).toBeGreaterThan(0);
      expect(o.takeOut.length).toBeGreaterThan(0);
    }
  });

  it("never advise, rank, call anything safe or show 14%", () => {
    const text = JSON.stringify(SAVING_OPTIONS) + PRACTICE_DISCLAIMER;
    expect(text).not.toMatch(/\bbest\b|for you|recommend|\bsafe\b|\bsafest\b|14%|guarantee/i);
  });

  it("states the practice disclaimer word for word", () => {
    expect(PRACTICE_DISCLAIMER).toBe("Pretend money. Real past rates and prices. Past numbers are not a promise.");
  });
});

describe("replayLending", () => {
  it("grows daily at each day's own rate and marks the day most was lent out", () => {
    const days = [day("2026-01-01", 3.65, 80), day("2026-01-02", 36.5, 95), day("2026-01-03", 3.65, 82)];
    const r = replayLending(100, days);
    expect(r.path).toHaveLength(3);
    expect(r.path[0].value).toBe(100);
    // Day 2's value carries day 1's growth; the last value carries days 1 and 2.
    const expected = 100 * (1 + 0.0365) ** (1 / 365) * (1 + 0.365) ** (1 / 365);
    expect(r.end).toBeCloseTo(expected, 8);
    expect(r.earned).toBeCloseTo(expected - 100, 8);
    expect(r.worst?.day).toBe("2026-01-02");
    expect(r.unknownDays).toBe(0);
  });

  it("does not invent growth for a day with no rate, and counts it", () => {
    const r = replayLending(100, [day("2026-01-01", null), day("2026-01-02", 3.65)]);
    expect(r.path[1].value).toBe(100);
    expect(r.unknownDays).toBe(1);
  });

  it("runs on the real 90 days of the snapshot, labelled by its own dates", () => {
    const r = replayLending(1000, SAVING_RATES.kamino.history.days);
    expect(r.window).toEqual({ start: "2026-09-07", end: "2026-12-05", days: 90 });
    expect(r.end).toBeGreaterThan(1000);
    expect(r.worst?.day).toBe("2026-10-30");
  });
});

describe("replayStakedSol", () => {
  const closes = [
    { day: "2026-01-01", closeUsd: 100 },
    { day: "2026-01-02", closeUsd: 70 },
    { day: "2026-01-03", closeUsd: 80 },
  ];
  const apy: JitoDay[] = [
    { day: "2026-01-01", apyPct: 5 },
    { day: "2026-01-02", apyPct: 5 },
    { day: "2026-01-03", apyPct: 5 },
  ];

  it("buys SOL on the first close, adds staking SOL daily and values it at each close", () => {
    const r = replayStakedSol(100, closes, apy);
    expect(r.path[0].value).toBe(100);
    expect(r.path[0].sol).toBe(1);
    const growth = (1 + 0.05) ** (1 / 365);
    expect(r.path[2].sol).toBeCloseTo(growth ** 2, 10);
    expect(r.end).toBeCloseTo(80 * growth ** 2, 8);
  });

  it("finds the lowest point and how far it was below the start", () => {
    const r = replayStakedSol(100, closes, apy);
    expect(r.worst?.day).toBe("2026-01-02");
    expect(r.worst?.fallPct).toBeCloseTo(29.98, 1);
  });

  it("uses the real SOL closes (30 days) and says which window", () => {
    expect(SOL_CLOSES.length).toBe(30);
    const r = replayStakedSol(1000, SOL_CLOSES, SAVING_RATES.jito.history);
    expect(r.window).toEqual({ start: "2026-11-05", end: "2026-12-04", days: 30 });
    expect(r.end).toBeLessThan(1000);
    expect(r.unknownDays).toBe(0);
  });
});

describe("replayKeep and labels", () => {
  it("keeps the amount flat", () => {
    const r = replayKeep(100, ["2026-01-01", "2026-01-02"]);
    expect(r.end).toBe(100);
    expect(r.earned).toBe(0);
  });

  it("labels a window by its real length and dates, never a year it does not cover", () => {
    expect(windowLabel({ start: "2026-09-07", end: "2026-12-05", days: 90 })).toBe("last 90 days (7 Sep to 5 Dec 2026)");
    expect(windowLabel({ start: "2026-11-05", end: "2026-12-04", days: 30 })).toBe("last 30 days (5 Nov to 4 Dec 2026)");
  });
});

describe("lendingMonthGain", () => {
  it("compounds the last 30 days of real rates into one share of the savings", () => {
    const days = Array.from({ length: 40 }, (_, i) => day(`2026-01-${String(i + 1).padStart(2, "0")}`, 3.65));
    const g = lendingMonthGain(1000, days);
    expect(g?.days).toBe(30);
    expect(g?.pct).toBeCloseTo(((1 + 0.0365) ** (30 / 365) - 1) * 100, 8);
    expect(g?.amount).toBeCloseTo(1000 * ((1 + 0.0365) ** (30 / 365) - 1), 8);
  });

  it("is null with nothing saved or no series", () => {
    expect(lendingMonthGain(0, [day("2026-01-01", 3)])?.amount).toBe(0);
    expect(lendingMonthGain(100, [])).toBeNull();
  });
});

describe("optionToday", () => {
  it("gives each option a dated, sourced line, in the fixed order", () => {
    const lines = SAVING_OPTIONS.map((o) => optionToday(o.id, SAVING_RATES));
    expect(lines[0].rate).toBe("0%");
    expect(lines[1].rate).toBe("3.0% to 3.3% a year");
    expect(lines[1].split).toContain("Jupiter Lend 3.0% interest + 0.3% rewards");
    expect(lines[1].split).toContain("Kamino 3.0% interest + 0.0% rewards");
    expect(lines[2].rate).toBe("about 4.9% a year, paid in SOL");
    expect(lines[3].rate).toBe("Changes with every trade");
    for (const line of lines.slice(1, 3)) {
      expect(line.sources.length).toBeGreaterThan(0);
      for (const s of line.sources) {
        expect(s.url).toMatch(/^https:\/\//);
        expect(s.at).toMatch(/^2026-12-0\dT/);
      }
    }
  });

  it("says Can't tell, never 0, when a rate is missing", () => {
    const broken = {
      ...SAVING_RATES,
      kamino: { ...SAVING_RATES.kamino, interestApyPct: null, rewardsApyPct: null },
      jupiter: { ...SAVING_RATES.jupiter, totalApyPct: null, interestApyPct: null, rewardsApyPct: null },
      jito: { ...SAVING_RATES.jito, apyPct: null },
    };
    expect(optionToday("lend", broken).rate).toBe("Can't tell");
    expect(optionToday("lend", broken).split).toContain("Can't tell");
    expect(optionToday("sol", broken).rate).toBe("Can't tell");
  });

  it("never prints 14% or an advice word anywhere it builds text", () => {
    const all = JSON.stringify([
      SAVING_OPTIONS.map((o) => optionToday(o.id, SAVING_RATES)),
      pauseFact(SAVING_RATES.kamino.history.days),
    ]);
    expect(all).not.toMatch(/14(\.\d)?%|\bbest\b|for you|recommend|\bsafe\b/i);
  });

  it("states the 30 Oct 2026 pause fact from the series", () => {
    expect(pauseFact(SAVING_RATES.kamino.history.days)).toBe(
      "On 30 Oct 2026, 95% of Kamino's USDC was lent out and the rate jumped to 23%. That is when taking money out is hardest.",
    );
  });
});
