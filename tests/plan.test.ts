import { describe, expect, it } from "vitest";

import { backtestInputSchema } from "../server/services/backtest";
import { cdbNetPct, planPart, type Split } from "../shared/best-fit";
import { PROFILE_IDS, profileSplit, suggestedProfile } from "../shared/profiles";
import {
  BACKTEST_INDEX_USD,
  BACKTEST_MAX_USD,
  BACKTEST_SOURCES_LINE,
  FIRST_DEPOSIT_USD,
  PART_HISTORY_START,
  backtestAmount,
  backtestCurrency,
  backtestRequest,
  instantNow,
  nextStep,
  partForBacktestId,
  partOutcomes,
  partVerdict,
  planLead,
  planStart,
  signKind,
  solNeeded,
  splitAmounts,
  startReason,
  utcDay,
} from "../shared/plan";

const TODAY = "2026-12-09";
const NOW = new Date(`${TODAY}T12:00:00Z`);

const steadyOnly: Split = { parts: [{ id: "steady", pct: 100 }], why: "" };
const steadyHigher: Split = {
  parts: [
    { id: "steady", pct: 70 },
    { id: "higher", pct: 30 },
  ],
  why: "",
};
const threeParts: Split = {
  parts: [
    { id: "steady", pct: 50 },
    { id: "higher", pct: 20 },
    { id: "jitosol", pct: 30 },
  ],
  why: "",
};

describe("which card leads the plan", () => {
  it("puts the CDB first for a short goal in reais, with its after-tax rate", () => {
    const lead = planLead({ currency: "BRL", months: 12, feeling: "curious" });
    expect(lead.lead).toBe("cdb");
    expect(lead.cdbNetPct).toBe(cdbNetPct(12));
    // The dollar plan is still there, behind "See the dollar plan anyway".
    expect(lead.split.parts.length).toBeGreaterThan(0);
  });

  it("uses a 6-month hold for the CDB rate when the goal has no date", () => {
    expect(planLead({ currency: "BRL", months: null, feeling: null }).cdbNetPct).toBe(cdbNetPct(6));
  });

  it("leads with the dollar split for dollar and euro goals, and for long calm goals in reais", () => {
    expect(planLead({ currency: "USD", months: 12, feeling: "calm" }).lead).toBe("split");
    expect(planLead({ currency: "EUR", months: 12, feeling: "calm" }).lead).toBe("split");
    const long = planLead({ currency: "BRL", months: 48, feeling: "calm" });
    expect(long.lead).toBe("split");
    expect(long.cdbNetPct).toBeNull();
  });

  it("uses the profile's split unchanged: the user's own, else Plunko's suggestion", () => {
    expect(planLead({ currency: "USD", months: 30 }).split).toEqual(profileSplit(suggestedProfile(30)));
    expect(planLead({ currency: "USD", months: 30 }, "aggressive").split).toEqual(profileSplit("aggressive"));
  });
});

describe("the backtest start date", () => {
  it("is a year back when every part is older than that", () => {
    expect(planStart([{ id: "keep" }, { id: "jitosol" }], TODAY)).toEqual({ start: "2025-12-09", limitedBy: null });
    expect(planStart(steadyOnly.parts, TODAY)).toEqual({ start: "2025-12-09", limitedBy: null });
  });

  it("is the youngest part's first day when that is later", () => {
    expect(planStart(steadyHigher.parts, TODAY)).toEqual({ start: PART_HISTORY_START.higher, limitedBy: "higher" });
    expect(planStart(threeParts.parts, TODAY).limitedBy).toBe("higher");
  });

  it("does not depend on the order of the parts", () => {
    expect(planStart([...threeParts.parts].reverse(), TODAY)).toEqual(planStart(threeParts.parts, TODAY));
  });

  it("starts at least a day before today, even for a part younger than that", () => {
    expect(planStart(steadyHigher.parts, "2026-01-14")).toEqual({ start: "2026-01-13", limitedBy: "higher" });
  });

  it("explains itself", () => {
    expect(startReason(null)).toMatch(/last 12 months/);
    expect(startReason("higher")).toContain("14 Jan 2026");
    expect(startReason("higher")).toContain("Real-world loans USDC vault");
  });

  it("reads today in UTC", () => {
    expect(utcDay(new Date("2026-12-09T23:30:00-03:00"))).toBe("2026-12-10");
  });
});

describe("the backtest request built from a split", () => {
  it("sends each part's backtest id and percent, in the split's order", () => {
    const input = backtestRequest(threeParts, { currency: "USD", target: 250 }, TODAY);
    expect(input.parts).toEqual([
      { id: planPart("steady").backtestId, pct: 50 },
      { id: planPart("higher").backtestId, pct: 20 },
      { id: "coingecko:jito-staked-sol", pct: 30 },
    ]);
    expect(input.amountUsd).toBe(250);
    expect(input.currency).toBe("USD");
    expect(input.start).toBe(PART_HISTORY_START.higher);
    expect(input.end).toBeUndefined();
  });

  it("passes the server's own input schema for every profile's split", () => {
    const schema = backtestInputSchema(() => NOW);
    for (const currency of ["USD", "EUR", "BRL"] as const) {
      for (const months of [null, 0, 3, 12, 30]) {
        for (const feeling of PROFILE_IDS) {
          const split = planLead({ currency, months }, feeling).split;
          const input = backtestRequest(split, { currency, target: 5000 }, TODAY);
          const parsed = schema.safeParse(input);
          expect(parsed.success, JSON.stringify({ currency, months, feeling, issues: parsed.error?.issues })).toBe(true);
        }
      }
    }
  });

  it("backtests a dollar target, capped, and indexes everything else to $100", () => {
    expect(backtestAmount("USD", 250)).toBe(250);
    expect(backtestAmount("USD", 50_000)).toBe(BACKTEST_MAX_USD);
    expect(backtestAmount("USD", null)).toBe(BACKTEST_INDEX_USD);
    expect(backtestAmount("USD", 0.2)).toBe(1);
    expect(backtestAmount("BRL", 5000)).toBe(BACKTEST_INDEX_USD);
    expect(backtestAmount("EUR", 5000)).toBe(BACKTEST_INDEX_USD);
  });

  it("asks for reais for a goal in reais and dollars otherwise", () => {
    expect(backtestCurrency("BRL")).toBe("BRL");
    expect(backtestCurrency("USD")).toBe("USD");
    expect(backtestCurrency("EUR")).toBe("USD");
  });

  it("maps result parts back to plan parts", () => {
    expect(partForBacktestId(planPart("higher").backtestId)).toBe("higher");
    expect(partForBacktestId("keep")).toBe("keep");
    expect(partForBacktestId("coingecko:solana")).toBeNull();
  });

  it("names its sources the same way every time", () => {
    expect(BACKTEST_SOURCES_LINE).toBe("Data provided by CoinGecko · Kamino · Banco Central do Brasil");
  });
});

describe("check: verdicts, plain checks and instant now", () => {
  it("never calls a part safe, and marks the higher-yield and SOL parts with a catch", () => {
    for (const id of ["keep", "steady", "higher", "jitosol"] as const) {
      const verdict = partVerdict(id);
      expect(`${verdict.title} ${verdict.body}`).not.toMatch(/\bsafe|guarantee|risk-free/i);
    }
    expect(partVerdict("steady").title).toBe("Fits your goal");
    expect(partVerdict("higher").title).toBe("Fits, with a catch");
    expect(partVerdict("jitosol").title).toBe("Fits, with a catch");
  });

  it("answers the same three questions from PLAN_PARTS", () => {
    for (const id of ["keep", "steady", "higher", "jitosol"] as const) {
      const rows = partOutcomes(id);
      expect(rows.map((r) => r.key)).toEqual(["pays", "lose", "out"]);
      expect(rows[1].answer).toBe("Yes");
      expect(rows[1].detail).toBe(planPart(id).howLose);
    }
    expect(partOutcomes("higher")[2]).toMatchObject({ answer: "Not always", tone: "watch" });
    expect(partOutcomes("steady")[2]).toMatchObject({ answer: "Yes", tone: "good" });
  });

  it("dates the Steakhouse figure, and the RWA vault's dated line says almost nothing can come out instantly", () => {
    const steady = instantNow("steady", 14);
    expect(steady.line).toMatch(/9 Dec 2026/);
    expect(steady.line).toMatch(/\$9\.2M/);
    expect(steady.yours).toBe("Your $14.00: all of it could come out then.");
    expect(steady.source?.at).toBe("2026-12-09T04:31:00Z");
    expect(instantNow("steady", 60).yours).toBeNull();
    const higher = instantNow("higher", 6);
    expect(higher.line).toMatch(/9 Dec 2026/);
    expect(higher.line).toMatch(/\$942 of this vault's \$22\.6M/);
    expect(higher.line).toMatch(/Almost nothing can come out instantly/);
    expect(higher.line).toMatch(/borrowers repay or new deposits arrive/);
    expect(higher.yours).toBeNull();
  });
});

describe("sign: the first deposit across the parts", () => {
  it("splits to the cent and adds up exactly", () => {
    const parts = splitAmounts(threeParts, 20);
    expect(parts).toEqual([
      { id: "steady", usd: 10 },
      { id: "higher", usd: 4 },
      { id: "jitosol", usd: 6 },
    ]);
    const odd = splitAmounts(steadyHigher, 33.33);
    expect(odd.reduce((sum, p) => sum + Math.round(p.usd * 100), 0)).toBe(3333);
    expect(splitAmounts(steadyOnly, FIRST_DEPOSIT_USD)).toEqual([{ id: "steady", usd: FIRST_DEPOSIT_USD }]);
  });

  it("signs JitoSOL as a swap and both vaults as real, guarded vault deposits", () => {
    expect(signKind("jitosol")).toBe("swap-jitosol");
    expect(signKind("steady")).toBe("vault-deposit");
    expect(signKind("higher")).toBe("vault-deposit");
    expect(signKind("keep")).toBe("keep");
  });

  it("counts rent for each account the plan opens, the share account included, plus fees", () => {
    const one = 0.00203928 + 0.000105;
    // USDC account + one share account per vault.
    expect(solNeeded(steadyHigher)).toBeCloseTo(3 * one, 6);
    // USDC + JitoSOL + two share accounts.
    expect(solNeeded(threeParts)).toBeCloseTo(4 * one, 6);
    expect(solNeeded({ parts: [{ id: "keep", pct: 100 }], why: "" })).toBeCloseTo(one, 6);
    expect(solNeeded({ parts: [{ id: "steady", pct: 100 }], why: "" })).toBeCloseTo(2 * one, 6);
  });
});

describe("the Goal tab's one button", () => {
  it("sets a goal first, then opens the plan", () => {
    expect(nextStep({ goal: null, target: null })).toEqual({ label: "Start with my goal", href: "/goal/edit" });
    // Device walk, 9 Dec 2026: "See my plan for your trip" became "See my plan"; the goal is the header above it.
    expect(nextStep({ goal: "trip", target: 1000, goalName: "Lisbon" }).label).toBe("See my plan");
    expect(nextStep({ goal: "trip", target: 1000 }).label).toBe("See my plan");
    expect(nextStep({ goal: "trip", target: 1000 }).href).toBe("/plan");
  });
});
