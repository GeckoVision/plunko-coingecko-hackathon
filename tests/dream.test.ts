import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DREAM_COPY, DREAM_PRESETS, dreamLine, dreamPreview, dreamSubLine, interestLine, projectedInterest, scaleBacktest, splitRate90dPct } from "../shared/dream";
import { GOAL_KINDS, GOAL_KIND_IDS, goalPhrase, goalPhraseCap, monthlyAmount } from "../shared/goals";
import { HOW_IT_WORKS, ONBOARDING_COPY, cleanGoalName, goalNamedLine, sanitizeDraft } from "../shared/onboarding";
import { goalProgress, nextStep } from "../shared/plan";
import type { VaultRates } from "../shared/vault";
import { WELCOME_EXAMPLE } from "../shared/welcome-example";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const DEC_2026 = new Date(2026, 11, 9);

describe("the dream presets", () => {
  it("offers the dated goals first, then a trip and my own; a phone stays valid off the chips", () => {
    expect(GOAL_KINDS.map((k) => k.label)).toEqual(["School costs", "Year-end costs", "Housing deposit", "A reserve", "A trip", "My own"]);
    expect(GOAL_KIND_IDS).toContain("phone");
    expect(Object.keys(DREAM_PRESETS).sort()).toEqual([...GOAL_KIND_IDS].sort());
    expect(DREAM_PRESETS.school).toMatchObject({ target: 600, months: 3 });
    expect(DREAM_PRESETS.trip).toMatchObject({ target: 1500, months: 18 });
    expect(DREAM_PRESETS.phone).toMatchObject({ target: 800, months: 12 });
    expect(DREAM_PRESETS.reserve).toMatchObject({ target: 500, months: 6 });
  });

  it("names the reserve mid-sentence and at the start of one", () => {
    expect(goalPhrase("reserve", null)).toBe("your reserve");
    expect(goalPhraseCap("reserve", null)).toBe("Your reserve");
    expect(goalPhraseCap("trip", " Lisbon ")).toBe("Lisbon");
  });
});

describe("the preview math", () => {
  it("works out the monthly step and the month from the preset: $1,500 over 18 months is $84 by June 2028", () => {
    // By hand: 1500 / 18 = 83.33, rounded up to a whole dollar = 84. December 2026 + 18 months = June 2028.
    const trip = dreamPreview("trip", DEC_2026, { startValue: 1000, endValue: 1040.83 });
    expect(trip.monthly).toBe(84);
    expect(trip.goalBy).toBe("2028-06");
    expect(trip.line).toBe("$84 a month gets you to your trip by June 2028.");
    expect(trip.sub).toBe("$1,500 in 18 months. This counts only what you put in.");
    // 800 / 12 = 66.67 -> 67; 500 / 6 = 83.33 -> 84.
    expect(dreamPreview("phone", DEC_2026, { startValue: 1000, endValue: 1040.83 }).line).toBe("$67 a month pays for your phone by December 2027.");
    expect(dreamPreview("reserve", DEC_2026, { startValue: 1000, endValue: 1040.83 }).line).toBe("$84 a month builds your reserve by June 2027.");
    expect(dreamPreview("own", DEC_2026, { startValue: 1000, endValue: 1040.83 }).line).toBe("$84 a month reaches your goal by June 2028.");
  });

  it("counts only contributions: the monthly step times the months covers the target and no more than one step over", () => {
    for (const kind of GOAL_KINDS.map((k) => k.id)) {
      const p = dreamPreview(kind, DEC_2026, WELCOME_EXAMPLE.result);
      expect(p.monthly).toBe(monthlyAmount(p.target, 0, p.months));
      expect(p.monthly * p.months).toBeGreaterThanOrEqual(p.target);
      expect(p.monthly * p.months - p.target).toBeLessThan(p.months);
    }
  });

  it("scales the bundled buy-once backtest in a straight line", () => {
    // By hand: 1500 * 1040.83 / 1000 = 1561.245 -> 1561.25 (or 1561.24 in floating point); 800 -> 832.66.
    expect(scaleBacktest({ startValue: 1000, endValue: 1040.83 }, 1500).startValue).toBe(1500);
    expect(scaleBacktest({ startValue: 1000, endValue: 1040.83 }, 1500).endValue).toBeCloseTo(1561.245, 1);
    expect(scaleBacktest({ startValue: 1000, endValue: 1040.83 }, 800).endValue).toBeCloseTo(832.66, 2);
    expect(scaleBacktest({ startValue: 1000, endValue: 1040.83 }, 1000)).toEqual({ startValue: 1000, endValue: 1040.83 });
    // The same return, whatever the amount.
    const real = WELCOME_EXAMPLE.result;
    const scaled = scaleBacktest(real, 1500);
    expect(scaled.endValue / scaled.startValue).toBeCloseTo(real.endValue / real.startValue, 4);
    // Nothing to scale from: the example is returned as it is.
    expect(scaleBacktest({ startValue: 0, endValue: 0 }, 1500)).toEqual({ startValue: 0, endValue: 0 });
  });

  it("uses the goal's own name when it has one", () => {
    const base = { monthly: 84, currency: "USD" as const, goalBy: "2027-06" };
    expect(dreamLine({ ...base, kind: "trip", name: "Lisbon" })).toBe("$84 a month gets you to Lisbon by June 2027.");
    expect(dreamLine({ ...base, kind: "phone", name: "a Seeker" })).toBe("$84 a month pays for a Seeker by June 2027.");
    expect(dreamLine({ ...base, kind: "reserve", name: "  " })).toBe("$84 a month builds your reserve by June 2027.");
    expect(dreamLine({ ...base, kind: null })).toBe("$84 a month reaches your goal by June 2027.");
    expect(dreamLine({ ...base, kind: "trip", currency: "BRL", monthly: 420 })).toBe("R$420 a month gets you to your trip by June 2027.");
    expect(dreamSubLine(500, "USD", 1)).toBe("$500 in 1 month. This counts only what you put in.");
  });
});

describe("Welcome and the empty Goal tab open on the preview", () => {
  it("shows the dream chips, the monthly line and the past-days figure before any wallet, with one primary button", () => {
    const card = read("components/kobby/welcome-preview.tsx");
    expect(card).toMatch(/GOAL_KINDS\.map\(/);
    expect(card).toMatch(/\{preview\.line\}/);
    expect(card).toMatch(/Past days, not a promise\./);
    expect(card).toMatch(/DREAM_COPY\.example/);
    expect(DREAM_COPY.example).toMatch(/^Example/);
    expect(card).not.toMatch(/useWallet|\.connect\(/);

    // The quickstart opens on "How it works" (three visual cards) instead; the preview stays on the empty Goal tab.
    const welcome = read("app/onboarding.tsx");
    expect(welcome).toMatch(/const card = HOW_IT_WORKS\[index\];/);
    expect(HOW_IT_WORKS.map((card) => card.line)).toEqual(["Save for your date.", "No bank, cooperative or app holds your money.", "What can go wrong, said plainly."]);
    expect(welcome).toMatch(/<Button label=\{last \? COPY\.start : COPY\.next\} onPress=\{last \? onStart : \(\) => setIndex\(index \+ 1\)\} \/>/);
    expect(welcome).toMatch(/<Button label=\{COPY\.skip\} variant="ghost" onPress=\{onStart\} \/>/);
    expect(welcome).not.toMatch(/\.connect\(/);
  });

  it("never shows a goal card of zeros when there is no goal", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/\{!state\.goal \? \(/);
    expect(home).toMatch(/<DreamPreviewCard kind=\{dream\} onKind=\{setDream\} \/>/);
    expect(home).not.toMatch(/No target yet|No date yet/);
    // One primary button; Figma 6a (R1-b, 11 Dec 2026) adds a secondary "Take it out" beside it.
    expect(home.match(/<Button (?![^>]*variant=)[^>]*>/g)?.length).toBe(1);
    expect(nextStep({ goal: null, target: null }).label).toBe("Start with my goal");
    // The ring and its lines never leave a zero or a blank alone.
    const base = { currency: "USD" as const, target: 1000, owner: null, reading: "ok" as const, saved: 0 };
    expect(goalProgress(base).detail).toBe("Your plan is ready. Your first deposit starts the count.");
    expect(goalProgress({ ...base, target: null }).detail).toBe("Add an amount and Plunko shows your monthly step.");
    expect(goalProgress({ ...base, currency: "BRL" }).detail).toBe("Your goal is in reais. Plunko shows your dollars next to it and never converts them for you.");
  });

  it("carries the goal's name through the questions", () => {
    expect(cleanGoalName("  Lisbon  ")).toBe("Lisbon");
    expect(cleanGoalName("   ")).toBeNull();
    expect(goalNamedLine("Lisbon", false)).toBe("Lisbon. Now it has a name.");
    expect(goalNamedLine("Lisbon", true)).toBe("Lisbon. Now it has a name and a date.");
    expect(goalNamedLine("", true)).toBeNull();
    // The last button names the next step: "Choose a plan" (Figma wireframes, 11 Dec 2026).
    expect(ONBOARDING_COPY.finish).toBe("Choose a plan");
    expect(sanitizeDraft({ goal: "reserve", name: "x".repeat(60) })?.name).toHaveLength(40);
    expect(sanitizeDraft({ goal: "trip" })?.name).toBe("");
    expect(read("app/onboarding.tsx")).toMatch(/goalName: cleanGoalName\(draft\.name\)/);
  });
});

const RATES: VaultRates = {
  ok: true,
  parts: { steady: { todayPct: 2.8, last90dPct: 4.4 }, higher: { todayPct: 6.8, last90dPct: 6.2 } },
  readAt: "2026-12-09T17:00:00Z",
  stale: false,
  source: "Kamino API",
};

describe("what a past rate would have added", () => {
  it("matches a hand-computed case: $84 a month for 18 months at 4.4% a year adds $47.12", () => {
    // Each deposit is made at its month's end and earns 4.4% / 12 for every whole month left.
    // The first earns for 17 months, the last for 0: 17 + 16 + ... + 0 = 153 deposit-months.
    // 84 * (0.044 / 12) * 153 = 84 * 0.0036667 * 153 = 47.124.
    expect(projectedInterest(84, 18, 4.4)).toBeCloseTo(47.124, 3);
    // Two months: one deposit earns for one month. 100 * 0.06 / 12 = 0.50.
    expect(projectedInterest(100, 2, 6)).toBeCloseTo(0.5, 6);
    // Twelve months at 12%: 100 * 0.01 * 66 = 66.
    expect(projectedInterest(100, 12, 12)).toBeCloseTo(66, 6);
  });

  it("is null when there is nothing to work out", () => {
    expect(projectedInterest(null, 18, 4.4)).toBeNull();
    expect(projectedInterest(84, null, 4.4)).toBeNull();
    expect(projectedInterest(84, 18, null)).toBeNull();
    expect(projectedInterest(84, 1, 4.4)).toBeNull();
    expect(projectedInterest(0, 18, 4.4)).toBeNull();
    expect(projectedInterest(84, 18, 0)).toBeNull();
    expect(projectedInterest(84, 18, -1)).toBeNull();
    expect(projectedInterest(84, 18, Number.NaN)).toBeNull();
  });

  it("weights the 90-day rates by the user's own mix, from the rates it is given", () => {
    expect(splitRate90dPct({ parts: [{ id: "steady", pct: 100 }] }, RATES)).toBeCloseTo(4.4, 6);
    // 50 / 50: (4.4 + 6.2) / 2 = 5.3. 70 / 30: 0.7 * 4.4 + 0.3 * 6.2 = 4.94.
    expect(splitRate90dPct({ parts: [{ id: "steady", pct: 50 }, { id: "higher", pct: 50 }] }, RATES)).toBeCloseTo(5.3, 6);
    expect(splitRate90dPct({ parts: [{ id: "steady", pct: 70 }, { id: "higher", pct: 30 }] }, RATES)).toBeCloseTo(4.94, 6);
    // Different rates give a different number: nothing is hardcoded.
    const other: VaultRates = { ...RATES, parts: { steady: { todayPct: 1, last90dPct: 3 }, higher: { todayPct: 1, last90dPct: 5 } } };
    expect(splitRate90dPct({ parts: [{ id: "steady", pct: 50 }, { id: "higher", pct: 50 }] }, other)).toBeCloseTo(4, 6);
  });

  it("gives no rate when it cannot be read, or when the plan holds more than the two dollar vaults", () => {
    const half = { parts: [{ id: "steady" as const, pct: 50 }, { id: "higher" as const, pct: 50 }] };
    expect(splitRate90dPct(half, null)).toBeNull();
    expect(splitRate90dPct(half, undefined)).toBeNull();
    expect(splitRate90dPct(half, { ok: false, reason: "Kamino did not answer." })).toBeNull();
    expect(splitRate90dPct({ parts: [{ id: "steady", pct: 70 }, { id: "jitosol", pct: 30 }] }, RATES)).toBeNull();
    expect(splitRate90dPct({ parts: [{ id: "keep", pct: 100 }] }, RATES)).toBeNull();
    expect(splitRate90dPct({ parts: [] }, RATES)).toBeNull();
  });

  it("says the rate, its date and that it is the past", () => {
    const line = interestLine({ currency: "USD", monthly: 84, months: 18, ratePct: 4.4, readAt: "2026-12-09T17:00:00Z" });
    expect(line).toBe("At the last 90 days' rate (about 4.4% a year, read 9 Dec 2026), interest would add about $47. That is the past, not a promise.");
    expect(interestLine({ currency: "USD", monthly: 100, months: 2, ratePct: 6, readAt: "2026-12-09T17:00:00Z" })).toMatch(/about \$0\.50\./);
  });

  it("falls back to the contributions line alone when a piece is missing", () => {
    const ok = { currency: "USD" as const, monthly: 84, months: 18, ratePct: 4.4, readAt: "2026-12-09T17:00:00Z" };
    expect(interestLine({ ...ok, ratePct: null })).toBeNull();
    expect(interestLine({ ...ok, readAt: null })).toBeNull();
    expect(interestLine({ ...ok, readAt: "not a date" })).toBeNull();
    expect(interestLine({ ...ok, monthly: null })).toBeNull();
    expect(interestLine({ ...ok, months: null })).toBeNull();
    expect(interestLine({ ...ok, months: 1 })).toBeNull();
    // The rate is a rate on dollars: a goal in reais or euros gets no such line.
    expect(interestLine({ ...ok, currency: "BRL" })).toBeNull();
    expect(interestLine({ ...ok, currency: "EUR" })).toBeNull();
    // The first line is always there, and is true on its own.
    expect(DREAM_COPY.contributionsOnlyWhy).toBe("This counts only what you put in. Interest is not counted, because rates change every day.");
  });

  it("is wired to live rates on the goal screens, never to a number in the source", () => {
    for (const file of ["app/goal/edit.tsx", "app/onboarding.tsx"]) {
      const code = read(file);
      expect(code, file).toMatch(/trpc\.kobby\.vaultRates\.useQuery/);
      expect(code, file).toMatch(/splitRate90dPct\((plan|draftPlan)\.split, rates\.isError \? null : rates\.data\)/);
      expect(code, file).toMatch(/(DREAM_COPY|COPY\.dream)\.contributionsOnlyWhy/);
      expect(code, file).not.toMatch(/Counted at 0%/);
      expect(code, file).not.toMatch(/\d(\.\d)?% a year/);
    }
  });
});

describe("who runs each vault", () => {
  it("names the firm and what it chooses, on every basket's details", async () => {
    const { planPart } = await import("../shared/best-fit");
    const { mixRunBy } = await import("../shared/mix");
    const { KAMINO_VAULTS } = await import("../shared/vault");
    expect(planPart("steady").runBy).toBe("Run by Steakhouse Financial, a firm that chooses which Kamino lending pools the vault uses.");
    expect(planPart("higher").runBy).toBe("Run by RockawayX, a firm that chooses which real-world-loan pools the vault uses.");
    expect(planPart("keep").runBy).toBeNull();
    expect(planPart("jitosol").runBy).toBeNull();
    // The steady vault's name on Kamino carries the firm's name.
    expect(KAMINO_VAULTS.steady.name).toMatch(/^Steakhouse/);
    expect(mixRunBy().map((r) => r.label)).toEqual(["Steady", "Higher yield"]);
    // PartDetails and PartCheck (once on Plan and Check) both print it.
    expect(read("components/kobby/basket-detail.tsx").match(/\{part\.runBy \?/g)).toHaveLength(2);
  });
});
