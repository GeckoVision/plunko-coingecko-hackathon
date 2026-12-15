import { describe, expect, it } from "vitest";

import { SCENARIOS, STRATEGIES, WHAT_HAPPENED, binWeights, compareAll, decisionsFor, rangeFact, simulate } from "../shared/strategies";

describe("strategies", () => {
  it("bin weights sum to 1", () => {
    for (const s of STRATEGIES) expect(binWeights(s.id).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
  it("full range stays in range every day", () => {
    for (const sc of SCENARIOS) expect(simulate("damm-full", sc.id, 100).inRangeDays).toBe(30);
  });
  it("curve beats full range when calm, loses range in a slide", () => {
    expect(simulate("curve", "calm", 100).finalValue).toBeGreaterThan(simulate("damm-full", "calm", 100).finalValue);
    expect(simulate("curve", "slide", 100).inRangeDays).toBeLessThan(30);
  });
  it("withdraw freezes tips and recenter is unavailable for full range", () => {
    const w = simulate("spot", "calm", 100, "withdraw");
    expect(w.days[29].fees).toBe(w.days[14].fees);
    expect(decisionsFor("damm-full")).not.toContain("recenter");
  });
  it("compare keeps menu order and never ranks by result", () => {
    const rows = compareAll("whipsaw", 100);
    expect(rows.map((r) => r.strategy.id)).toEqual(STRATEGIES.map((s) => s.id));
  });
  it("states a range fact instead of a grade", () => {
    const r = simulate("curve", "slide", 100, "stay");
    expect(rangeFact(r)).toMatch(/^In range \d+ of 30 days/);
    expect(rangeFact(r, 1)).toBe("In range 1 of 1 days");
  });
  it("writes no instructions or grades in the outcome table", () => {
    const text = Object.values(WHAT_HAPPENED).flatMap((row) => Object.values(row)).join(" ");
    expect(text).not.toMatch(/\b(should|best|great|safe|stay put|recommend|suggest|moment|fit)\b/i);
  });
});
