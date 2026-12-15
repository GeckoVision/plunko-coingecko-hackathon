import { describe, expect, it } from "vitest";

import type { FxPoint } from "../shared/fx";
import {
  DEFAULT_MONTHLY,
  POUPANCA_LAST_12M,
  SIM_COPY,
  defaultMonthly,
  monthlyRates,
  parseMonthly,
  savedAtRate,
  savedInCdb,
  savedInDollarsFromReais,
  simCurrency,
  simulate,
  type SimInput,
} from "../shared/simulate";

/** One price a week for `days` days ending 2026-12-10, from `from` to `to` in a straight line. */
function history(days: number, from: number, to: number = from): FxPoint[] {
  const end = Date.parse("2026-12-10T00:00:00Z");
  const points: FxPoint[] = [];
  for (let d = days; d >= 0; d -= 7) {
    const t = (days - d) / days;
    points.push({ day: new Date(end - d * 86_400_000).toISOString().slice(0, 10), rate: from + (to - from) * t });
  }
  if (points[points.length - 1].day !== "2026-12-10") points.push({ day: "2026-12-10", rate: to });
  return points;
}

const base: SimInput = { currency: "BRL", monthly: 300, years: 1, steadyPct: 4.5, higherPct: 7, fx: history(365, 5.5) };

/** The same sum as a closed form, so the loop is checked against independent arithmetic. */
function annuityDue(monthly: number, months: number, yearlyPct: number): number {
  const f = Math.pow(1 + yearlyPct / 100, 1 / 12);
  return f === 1 ? monthly * months : (monthly * f * (Math.pow(f, months) - 1)) / (f - 1);
}

describe("the arithmetic", () => {
  it("adds deposits at 0% and grows them at a rate, to the cent", () => {
    expect(savedAtRate(100, 12, 0)).toBe(1200);
    expect(savedAtRate(100, 1, 12)).toBe(100.95);
    expect(savedAtRate(100, 12, 8.2)).toBe(1252.66);
    for (const [m, n, r] of [[300, 36, 8.2], [50, 60, 4.5], [1000, 12, 14.14]] as const) {
      expect(savedAtRate(m, n, r)).toBeCloseTo(annuityDue(m, n, r), 2);
    }
  });

  it("taxes each CDB deposit by its own hold length", () => {
    // One month held: 1000 grows to 1011.08 before tax, and 22.5% of the gain goes.
    expect(savedInCdb(1000, 1, 14.14)).toBe(1008.59);
    expect(savedInCdb(100, 12, 14.14)).toBe(1271.45);
    // Always less than the same money untaxed, always more than the money put in.
    expect(savedInCdb(300, 60)).toBeLessThan(savedAtRate(300, 60, 14.14));
    expect(savedInCdb(300, 60)).toBeGreaterThan(300 * 60);
  });

  it("values dollars bought each month at that month's price, in reais at the last price", () => {
    expect(savedInDollarsFromReais(500, [5, 5], 5, 0)).toBe(1000);
    // Bought at 5, worth 6 at the end: 20% more in reais.
    expect(savedInDollarsFromReais(500, [5, 5], 6, 0)).toBe(1200);
    // Bought at 4 and 5: 125 + 100 dollars, at 5 = 1125.
    expect(savedInDollarsFromReais(500, [4, 5], 5, 0)).toBe(1125);
  });

  it("reads a monthly price from a history only when it covers the whole period", () => {
    const year = history(365, 5, 6);
    const read = monthlyRates(year, 12);
    expect(read?.rates).toHaveLength(12);
    expect(read?.rates[0]).toBeCloseTo(5, 1);
    expect(read?.endRate).toBe(6);
    expect(monthlyRates(year, 36)).toBeNull();
    expect(monthlyRates(history(200, 5), 12)).toBeNull();
    expect(monthlyRates([], 12)).toBeNull();
    expect(monthlyRates([{ day: "2026-12-10", rate: 5 }], 12)).toBeNull();
  });
});

describe("the rows", () => {
  it("shows the five rows in reais, in a fixed order, each past and labelled", () => {
    const result = simulate(base);
    expect(result.rows.map((r) => r.id)).toEqual(["poupanca", "cdb", "usdc", "steady", "higher"]);
    expect(result.putIn).toBe(3600);
    expect(result.rows.find((r) => r.id === "poupanca")?.endValue).toBe(savedAtRate(300, 12, POUPANCA_LAST_12M.pct));
    expect(result.rows.find((r) => r.id === "cdb")?.endValue).toBe(savedInCdb(300, 12));
    // A flat dollar: digital dollars at 0% hold exactly what went in.
    expect(result.rows.find((r) => r.id === "usdc")?.endValue).toBe(3600);
    for (const row of result.rows) {
      expect(row.line.length).toBeGreaterThan(10);
      expect(row.basis.length).toBeGreaterThan(5);
    }
    expect(result.rows.find((r) => r.id === "cdb")?.basis).toMatch(/last 12 months' rate/);
    expect(result.rows.find((r) => r.id === "steady")?.basis).toMatch(/last 90 days' rate/);
  });

  it("says not enough history for dollars in reais past one year, and never invents a number", () => {
    for (const years of [3, 5] as const) {
      const result = simulate({ ...base, years });
      for (const id of ["usdc", "steady", "higher"]) {
        const row = result.rows.find((r) => r.id === id);
        expect(row?.endValue, id).toBeNull();
        expect(row?.gain, id).toBeNull();
        expect(row?.basis, id).toBe(SIM_COPY.notEnoughHistory);
      }
      // Poupança and the CDB still run, at the last 12 months' rate.
      expect(result.rows.find((r) => r.id === "cdb")?.endValue).toBe(savedInCdb(300, years * 12));
      expect(result.fxMove).toBeNull();
      expect(result.takeaway).toMatch(/doesn't have the dollar's price/);
    }
  });

  it("leaves a row out when its data was not read", () => {
    expect(simulate({ ...base, steadyPct: null, higherPct: null }).rows.map((r) => r.id)).toEqual(["poupanca", "cdb", "usdc"]);
    expect(simulate({ ...base, fx: null }).rows.map((r) => r.id)).toEqual(["poupanca", "cdb"]);
    expect(simulate({ ...base, higherPct: Number.NaN }).rows.map((r) => r.id)).not.toContain("higher");
  });

  it("in dollars: no poupança or CDB, digital dollars hold what went in, the vaults run at their rate for any period", () => {
    const result = simulate({ ...base, currency: "USD", monthly: 50, years: 5, fx: null });
    expect(result.rows.map((r) => r.id)).toEqual(["usdc", "steady", "higher"]);
    expect(result.rows[0].endValue).toBe(3000);
    expect(result.rows[1].endValue).toBe(savedAtRate(50, 60, 4.5));
    expect(result.rows[2].endValue).toBe(savedAtRate(50, 60, 7));
    expect(result.takeaway).toMatch(/don't grow/);
  });
});

describe("the takeaway", () => {
  it("says the CDB earned more when the real held, and that dollars protected you when it fell", () => {
    expect(simulate(base).takeaway).toBe(
      "Over the last year, the CDB earned more in reais. The real barely moved against the dollar, so dollars only earned their interest.",
    );
    const smallFall = simulate({ ...base, fx: history(365, 5.5, 5.7) });
    expect(smallFall.takeaway).toBe("Over the last year, the CDB earned more in reais. Dollars protected you when the real fell.");
    const rose = simulate({ ...base, fx: history(365, 5.5, 5.0) });
    expect(rose.takeaway).toMatch(/real rose against the dollar/);
  });

  it("when dollars came out ahead, says why and that it does not happen every year", () => {
    const bigFall = simulate({ ...base, fx: history(365, 5, 6.5) });
    expect(bigFall.takeaway).toMatch(/^Over the last year, Higher return ended ahead in reais, mostly because the real fell/);
    expect(bigFall.takeaway).toMatch(/does not happen every year/);
    expect(bigFall.fxMove?.changePct).toBeGreaterThan(20);
  });

  it("never claims dollars always win", () => {
    for (const fx of [history(365, 5), history(365, 5, 7), history(365, 6, 5)]) {
      for (const years of [1, 3, 5] as const) {
        expect(simulate({ ...base, fx, years }).takeaway).not.toMatch(/always|every time|beat/i);
      }
    }
  });
});

describe("inputs and defaults", () => {
  it("simulates in reais for a goal in reais, or with no goal on a phone in Brazil", () => {
    expect(simCurrency("BRL", true, false)).toBe("BRL");
    expect(simCurrency("USD", false, true)).toBe("BRL");
    expect(simCurrency("USD", true, true)).toBe("USD");
    expect(simCurrency("EUR", true, false)).toBe("USD");
  });

  it("takes the goal's monthly amount in the same currency, else R$300 or $50", () => {
    expect(DEFAULT_MONTHLY).toEqual({ BRL: 300, USD: 50 });
    expect(defaultMonthly("BRL", "BRL", 450)).toBe(450);
    expect(defaultMonthly("BRL", "USD", 450)).toBe(300);
    expect(defaultMonthly("USD", "USD", null)).toBe(50);
    expect(defaultMonthly("USD", "USD", 0)).toBe(50);
  });

  it("reads typed amounts as whole numbers and refuses empty or zero", () => {
    expect(parseMonthly("300")).toBe(300);
    expect(parseMonthly("1.500")).toBe(1500);
    expect(parseMonthly("")).toBeNull();
    expect(parseMonthly("0")).toBeNull();
    expect(parseMonthly("abc")).toBeNull();
    expect(parseMonthly("99999999")).toBeNull();
  });
});
