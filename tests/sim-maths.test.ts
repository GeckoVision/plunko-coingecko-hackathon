// Maths checks for the teaching sims (review of PR #4, 6 Dec 2026). Each test names the
// error it guards against.
import { describe, expect, it } from "vitest";

import { JAR_AMOUNTS, JAR_DAYS, jarVerdict, simulateJar, type Weather } from "../shared/jar";
import {
  BIN_COUNT,
  SCENARIOS,
  STRATEGIES,
  decisionsFor,
  feeBoost,
  simulate,
  startBaseShare,
} from "../shared/strategies";

const weathers: Weather[] = ["sunny", "breezy", "stormy"];

describe("simulate maths", () => {
  it("E1: every shape starts 50/50, so a 50/50 hold is the right comparison", () => {
    for (const s of STRATEGIES) expect(startBaseShare(s.id)).toBeCloseTo(0.5, 6);
  });

  it("E1: before tips, a pool never beats holding the coins it started with", () => {
    for (const s of STRATEGIES)
      for (const sc of SCENARIOS) {
        const r = simulate(s.id, sc.id, 100, "stay");
        for (const d of r.days) expect(d.value - d.fees).toBeLessThanOrEqual(d.hold + 0.011);
      }
  });

  it("E1: Slide + Min/Max range ends behind holding (the old maths flipped this sign)", () => {
    expect(simulate("damm-range", "slide", 100, "stay").vsHold).toBeLessThan(0);
  });

  it("E3: the fee boost follows the bin shape and averages 1 across the bins", () => {
    for (const s of STRATEGIES) {
      if (s.halfWidth === null) continue;
      const boosts = Array.from({ length: BIN_COUNT }, (_, i) => feeBoost(s.id, i));
      const mean = boosts.reduce((a, b) => a + b, 0) / BIN_COUNT;
      expect(mean).toBeCloseTo(1, 6);
    }
  });

  it("E4: no shape earns more than 40% a year in simple tips", () => {
    for (const s of STRATEGIES)
      for (const sc of SCENARIOS) {
        const r = simulate(s.id, sc.id, 100, "stay");
        expect((r.fees / 100) * (365 / 30)).toBeLessThanOrEqual(0.4);
      }
  });

  it("E5: withdrawing costs a swap, so the frozen value is below the day-15 value", () => {
    for (const s of STRATEGIES) {
      const stay = simulate(s.id, "slide", 100, "stay");
      const out = simulate(s.id, "slide", 100, "withdraw");
      const before = stay.days[14].value - stay.days[14].fees;
      const after = out.days[29].value - out.days[29].fees;
      expect(after).toBeLessThan(before);
    }
  });
});

describe("jar maths", () => {
  it("E6: no tips on day 1, because no time has passed", () => {
    for (const w of weathers) for (const a of JAR_AMOUNTS) expect(simulateJar(w, a, 1).fees).toBe(0);
  });

  it("E7: stormy weather brings more trading, so at least as many tips as sunny", () => {
    expect(simulateJar("stormy", 100, JAR_DAYS).fees).toBeGreaterThanOrEqual(simulateJar("sunny", 100, JAR_DAYS).fees);
  });

  it("E7: jar tips stay under 40% a year", () => {
    for (const w of weathers) {
      const d = simulateJar(w, 100, JAR_DAYS);
      expect((d.fees / 100) * (365 / (JAR_DAYS - 1))).toBeLessThanOrEqual(0.4);
    }
  });

  it("E8: the verdict leads with the money result, then compares with holding", () => {
    const d = simulateJar("stormy", 100, JAR_DAYS);
    const text = jarVerdict(d);
    const down = (100 - d.jarValue).toFixed(2);
    expect(text.startsWith(`You'd have $${d.jarValue.toFixed(2)} from $100, down $${down}.`)).toBe(true);
    expect(text).toMatch(/holding/i);
  });
});
