import { describe, expect, it } from "vitest";

import { CDI_LAST_12M, PLAN_PARTS, bestFit, cdbNetPct, cdbTaxRate, comparisons, planPart } from "../shared/best-fit";
import { PROFILE_IDS, profileSplit } from "../shared/profiles";

describe("best fit", () => {
  it("gives a goal in reais within 3 years the CDB", () => {
    expect(bestFit({ currency: "BRL", months: 12, feeling: "calm" }).pick).toBe("cdb");
    expect(bestFit({ currency: "BRL", months: 36, feeling: "calm" }).pick).toBe("cdb");
    expect(bestFit({ currency: "BRL", months: null, feeling: null }).pick).toBe("cdb");
  });

  it("gives a long goal in reais dollars only when the user is calm about drops", () => {
    expect(bestFit({ currency: "BRL", months: 48, feeling: "calm" }).pick).toBe("lend");
    expect(bestFit({ currency: "BRL", months: 48, feeling: "nervous" }).pick).toBe("cdb");
    expect(bestFit({ currency: "BRL", months: 48, feeling: "curious" }).pick).toBe("cdb");
  });

  it("never offers CDB or FII outside a goal in reais", () => {
    for (const currency of ["USD", "EUR"] as const) {
      for (const months of [null, 0, 6, 30]) {
        for (const feeling of ["calm", "curious", "nervous", null] as const) {
          const fit = bestFit({ currency, months, feeling });
          expect(["cdb", "fii"]).not.toContain(fit.pick);
          expect(fit.alsoLook.some((id) => id === "cdb" || id === "fii")).toBe(false);
        }
      }
    }
  });

  it("picks for dollar goals by date and feeling", () => {
    expect(bestFit({ currency: "USD", months: 0, feeling: "calm" }).pick).toBe("keep");
    expect(bestFit({ currency: "USD", months: 6, feeling: "calm" }).pick).toBe("lend");
    expect(bestFit({ currency: "USD", months: 30, feeling: "calm" }).pick).toBe("sol");
    expect(bestFit({ currency: "USD", months: 30, feeling: "nervous" }).pick).toBe("lend");
    expect(bestFit({ currency: "EUR", months: 12, feeling: null }).why.join(" ")).toMatch(/euro-dollar/);
  });

  it("never picks pools and never repeats the pick in the other options", () => {
    for (const currency of ["BRL", "USD", "EUR"] as const) {
      for (const months of [null, 0, 6, 30, 60]) {
        for (const feeling of ["calm", "curious", "nervous", null] as const) {
          const fit = bestFit({ currency, months, feeling });
          expect(fit.pick).not.toBe("pools");
          expect(fit.alsoLook).not.toContain(fit.pick);
          expect(fit.why.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("uses the regressive CDB income-tax table", () => {
    expect(cdbTaxRate(3)).toBe(22.5);
    expect(cdbTaxRate(12)).toBe(20);
    expect(cdbTaxRate(24)).toBe(17.5);
    expect(cdbTaxRate(25)).toBe(15);
    expect(cdbNetPct(6, 14.14)).toBe(11);
    expect(cdbNetPct(25, 14.14)).toBe(12);
  });

  it("dates and sources the CDI figure", () => {
    expect(CDI_LAST_12M.source.url).toMatch(/^https:\/\/api\.bcb\.gov\.br\//);
    const cdb = comparisons().find((c) => c.id === "cdb");
    expect(cdb?.rate).toContain(CDI_LAST_12M.window);
    expect(cdb?.sources).toHaveLength(1);
  });
});


describe("the profiles' splits (founder rulings, 9 Dec 2026 evening)", () => {
  // The split table moved from bestSplit (goal length and feeling) to the three profiles. JitoSOL
  // left every profile; a goal's length now only picks which profile Plunko suggests.
  const cases = [
    { id: "conservative" as const, parts: [{ id: "steady", pct: 100 }] },
    { id: "balanced" as const, parts: [{ id: "steady", pct: 50 }, { id: "higher", pct: 50 }] },
    { id: "aggressive" as const, parts: [{ id: "higher", pct: 100 }] },
  ];
  for (const c of cases) {
    it(`${c.id}: ${c.parts.map((p) => `${p.id} ${p.pct}`).join(" / ")}`, () => {
      expect(profileSplit(c.id).parts).toEqual(c.parts);
    });
  }

  it("never holds JitoSOL or kept USDC in a profile", () => {
    for (const id of PROFILE_IDS) {
      expect(profileSplit(id).parts.map((p) => p.id)).not.toContain("jitosol");
      expect(profileSplit(id).parts.map((p) => p.id)).not.toContain("keep");
    }
  });

  it("always adds to 100 in whole percents, at most 2 parts, all known", () => {
    for (const id of PROFILE_IDS) {
      const split = profileSplit(id);
      expect(split.parts.reduce((s, p) => s + p.pct, 0)).toBe(100);
      expect(split.parts.every((p) => Number.isInteger(p.pct))).toBe(true);
      expect(split.parts.length).toBeLessThanOrEqual(2);
      for (const p of split.parts) expect(planPart(p.id).backtestId).toMatch(/^kvault:[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    }
  });

  it("names how each part can lose money and its source", () => {
    for (const part of PLAN_PARTS) {
      expect(part.howLose.length).toBeGreaterThan(20);
      expect(part.source.url).toMatch(/^https:\/\//);
    }
    expect(planPart("higher").howLose).toMatch(/queue/);
  });
});
