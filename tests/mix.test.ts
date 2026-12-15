import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { INITIAL_STATE, STATE_VERSION, STORAGE_KEY, parseStoredState } from "../lib/state/kobby-state";
import { backtestInputSchema } from "../server/services/backtest";
import { MAX_HIGHER_PCT, higherPctOf, planPart, vaultSharePct } from "../shared/best-fit";
import { COMMITMENT_STORAGE_KEY } from "../shared/commitment";
import { MIX_RATES_NOTE, blendedRatePct, mixInstantUsd, mixLoseLine, mixWaitLine, monthlyEarningsUsd } from "../shared/mix";
import { backtestRequest, explainRequest, planLead, signSteps, splitAmounts } from "../shared/plan";
import { PROFILE_IDS, PROFILES, chosenProfile, holdsHigher, profileFromHigherPct, profileRatePct, profileSplit, suggestedProfile } from "../shared/profiles";
import type { VaultRates } from "../shared/vault";

/**
 * The mix became three profiles (founder rulings, 9 Dec 2026 evening): Conservative = steady 100,
 * Balanced = steady 50 / higher 50, Aggressive = higher 100. The 50% cap was lifted for Aggressive
 * only. Under 6 months (or no date) Plunko suggests Conservative, 6 months or more Balanced, never
 * Aggressive. The chosen profile flows through the profile detail, Sign and Track from one stored
 * field, and a record saved with the old 0/30/50 share keeps its meaning.
 */

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const USD = { currency: "USD" as const };

const RATES: VaultRates = {
  ok: true,
  parts: { steady: { todayPct: 2.79, last90dPct: 4.38 }, higher: { todayPct: 7.55, last90dPct: 6.06 } },
  readAt: "2026-12-09T17:15:00.000Z",
  stale: false,
  source: "Kamino API",
};

describe("the three profiles and the cap", () => {
  it("are 0%, 50% and 100% in the higher-yield vault, and only Aggressive passes the old 50% cap", () => {
    expect(PROFILE_IDS.map((id) => PROFILES[id].higherPct)).toEqual([0, 50, 100]);
    expect(PROFILE_IDS.map((id) => higherPctOf(profileSplit(id)))).toEqual([0, 50, 100]);
    expect(MAX_HIGHER_PCT).toBe(100);
    expect(PROFILE_IDS.filter((id) => higherPctOf(profileSplit(id)) > 50)).toEqual(["aggressive"]);
    for (const id of PROFILE_IDS) expect(vaultSharePct(profileSplit(id))).toBe(100);
  });

  it("the profile screen draws its cards from the profiles and writes the choice to state", () => {
    const plan = read("app/plan/index.tsx");
    // The suggestion leads; the other profiles are drawn from PROFILE_IDS behind "Explore a higher return".
    expect(plan).toMatch(/exploreProfiles\(plan\.profile\.suggested\)\.map\(\(id\) => \(/);
    expect(plan).toMatch(/update\(\{ profile: selected \}\)/);
    expect(plan).toMatch(/planLead\(\{ currency: state\.currency, months \}, state\.profile\)/);
    expect(read("app/profile/[id].tsx")).toMatch(/update\(\{ profile: id \}\)/);
  });
});

describe("the suggestion by goal length", () => {
  it("is Conservative for every length, so the money is ready on the date", () => {
    for (const months of [0, 1, 3, 5, 6, 12, 24, 120]) expect(suggestedProfile(months), String(months)).toBe("conservative");
  });

  it("treats a goal with no date as short", () => {
    expect(suggestedProfile(null)).toBe("conservative");
  });

  it("is never Aggressive, for any length", () => {
    for (let months = 0; months <= 600; months++) expect(suggestedProfile(months)).not.toBe("aggressive");
  });
});

describe("the blended rate", () => {
  it("is the weighted average of the two vaults' rates (hand-computed)", () => {
    expect(blendedRatePct(0, 4.38, 6.06)).toBeCloseTo(4.38, 10);
    // 0.5 * 4.38 + 0.5 * 6.06 = 5.22
    expect(blendedRatePct(50, 4.38, 6.06)).toBeCloseTo(5.22, 10);
    // Aggressive: all of it at 6.06.
    expect(blendedRatePct(100, 4.38, 6.06)).toBeCloseTo(6.06, 10);
  });

  it("never blends past 100% or below 0%", () => {
    expect(blendedRatePct(150, 4.38, 6.06)).toBeCloseTo(6.06, 10);
    expect(blendedRatePct(-5, 4.38, 6.06)).toBeCloseTo(4.38, 10);
  });

  it("is what each profile shows, from the same live figures", () => {
    expect(profileRatePct("conservative", RATES)).toBeCloseTo(4.38, 10);
    expect(profileRatePct("balanced", RATES)).toBeCloseTo(5.22, 10);
    expect(profileRatePct("aggressive", RATES)).toBeCloseTo(6.06, 10);
    // No number Plunko has not read.
    expect(profileRatePct("balanced", null)).toBeNull();
    expect(profileRatePct("balanced", { ok: false, reason: "Kamino did not answer." })).toBeNull();
  });

  it("works out a month's earnings on $1,000 at a yearly rate (rate / 12)", () => {
    expect(monthlyEarningsUsd(1_000, 5.22)).toBeCloseTo(4.35, 10);
    expect(monthlyEarningsUsd(1_000, 4.38)).toBeCloseTo(3.65, 10);
    expect(monthlyEarningsUsd(1_000, 0)).toBe(0);
  });

  it("works out how much of $1,000 could come out instantly, each slice capped at its vault's cash", () => {
    expect(mixInstantUsd(1_000, 0, 9_200_000, 942)).toBe(1_000);
    // $500 higher against $120 free: 500 + 120.
    expect(mixInstantUsd(1_000, 50, 9_200_000, 120)).toBe(620);
    // Aggressive: only the higher vault's free cash.
    expect(mixInstantUsd(1_000, 100, 9_200_000, 120)).toBe(120);
    expect(mixInstantUsd(1_000, 50, 9_200_000, null)).toBeNull();
    expect(mixInstantUsd(1_000, 0, 9_200_000, null)).toBe(1_000);
  });

  it("says how each split can lose, the queue whenever it holds higher yield, and the note says past rates", () => {
    expect(mixLoseLine(0)).toMatch(/^It can lose: /);
    expect(mixLoseLine(50)).toMatch(/queue/);
    expect(mixLoseLine(100)).toMatch(/queue/);
    expect(mixWaitLine("June 2027").lead).toBe("The higher part is for money you will not need before June 2027.");
    expect(MIX_RATES_NOTE).toMatch(/past rates, not a promise/);
  });
});

describe("the chosen profile on the plan", () => {
  it("uses Plunko's suggestion until the user picks a profile", () => {
    expect(chosenProfile(null, 12)).toEqual({ id: "conservative", suggested: "conservative", isSuggestion: true });
    expect(chosenProfile(null, 3)).toEqual({ id: "conservative", suggested: "conservative", isSuggestion: true });
    expect(chosenProfile("balanced", 12)).toEqual({ id: "balanced", suggested: "conservative", isSuggestion: false });
    expect(planLead({ ...USD, months: 12 }).split).toEqual(profileSplit("conservative"));
  });

  it("applies the user's own profile, Aggressive included", () => {
    expect(chosenProfile("aggressive", 3)).toEqual({ id: "aggressive", suggested: "conservative", isSuggestion: false });
    expect(planLead({ ...USD, months: 3 }, "aggressive").split.parts).toEqual([{ id: "higher", pct: 100 }]);
    expect(planLead({ ...USD, months: 12 }, "conservative").split.parts).toEqual([{ id: "steady", pct: 100 }]);
  });

  it("reads anything that is not a profile as the suggestion", () => {
    for (const value of ["bold", 50, null, undefined]) {
      expect(chosenProfile(value as never, 12).id, String(value)).toBe("conservative");
    }
  });

  it("keeps the CDB first for a goal in reais; the profile only changes the dollar plan behind it", () => {
    const brl = planLead({ currency: "BRL", months: 12 }, "aggressive");
    expect(brl.lead).toBe("cdb");
    expect(brl.split.parts).toEqual([{ id: "higher", pct: 100 }]);
  });
});

describe("the chosen profile flows through the detail, Sign and Track", () => {
  it("the backtest request carries the profile's parts and the server accepts it", () => {
    const schema = backtestInputSchema(() => new Date("2026-12-09T12:00:00Z"));
    for (const id of PROFILE_IDS) {
      const request = backtestRequest(profileSplit(id), { currency: "USD", target: 1_000 }, "2026-12-09");
      expect(schema.safeParse(request).success, id).toBe(true);
    }
    const balanced = backtestRequest(profileSplit("balanced"), { currency: "USD", target: 1_000 }, "2026-12-09");
    expect(balanced.parts).toEqual([
      { id: planPart("steady").backtestId, pct: 50 },
      { id: planPart("higher").backtestId, pct: 50 },
    ]);
    // All steady reaches back further than the younger vault allows.
    const steadyOnly = backtestRequest(profileSplit("conservative"), { currency: "USD", target: 1_000 }, "2026-12-09");
    expect(steadyOnly.start < balanced.start).toBe(true);
  });

  it("Sign splits the first deposit by the profile, one signed step per vault, never past $50", () => {
    const amounts = splitAmounts(profileSplit("balanced"), 50);
    expect(amounts).toEqual([
      { id: "steady", usd: 25 },
      { id: "higher", usd: 25 },
    ]);
    expect(signSteps(amounts).steps.map((s) => s.id)).toEqual(["steady", "higher"]);
    expect(splitAmounts(profileSplit("aggressive"), 50)).toEqual([{ id: "higher", usd: 50 }]);
    expect(amounts.reduce((sum, a) => sum + a.usd, 0)).toBe(50);
  });

  it("the explanation is asked for the chosen profile", () => {
    const request = explainRequest(profileSplit("balanced"), { currency: "USD", months: 12, feeling: null }, null);
    expect(request.parts.map((p) => p.pct)).toEqual([50, 50]);
    expect(request.riskiestPartId).toBe("higher");
    expect(explainRequest(profileSplit("aggressive"), { currency: "USD", months: 12, feeling: null }, null).riskiestPartId).toBe("higher");
  });

  it("every path screen, the goal ring and the commitment read the same stored profile", () => {
    // The goal ring (lib/data/use-goal-progress.ts) left this list on 12 Dec 2026: it reads both vault
    // parts whatever the plan says, as Earnings does (tests/home-vault-position.test.ts).
    for (const file of ["app/plan/index.tsx", "app/plan/sign.tsx", "app/plan/track.tsx", "app/goal/edit.tsx"]) {
      expect(read(file), file).toMatch(/planLead\([^;]*state\.profile\)/);
      expect(read(file), file).not.toMatch(/planLead\(\{[^}]*\}\);/);
    }
    expect(read("app/plan/track.tsx")).toMatch(/parts=\{plan\.split\.parts\.map/);
    expect(read("components/kobby/backtest-card.tsx")).toMatch(/backtestRequest\(split,/);
  });

  it("holdsHigher is true exactly for the profiles with a higher part", () => {
    expect(PROFILE_IDS.filter(holdsHigher)).toEqual(["balanced", "aggressive"]);
  });
});

describe("state: the profile is a new field on the old record (migration)", () => {
  it("does not rename a storage key or bump the version", () => {
    expect(STORAGE_KEY).toBe("kobby:state:v1");
    expect(COMMITMENT_STORAGE_KEY).toBe("kobby:commitment:v1");
    expect(STATE_VERSION).toBe(3);
    expect(INITIAL_STATE.profile).toBeNull();
    expect("higherPct" in INITIAL_STATE).toBe(false);
    expect("riskFeeling" in INITIAL_STATE).toBe(false);
  });

  const old = {
    version: 3,
    onboarded: true,
    goal: "trip",
    goalName: "Lisbon",
    goalPicture: "plane",
    currency: "USD",
    goalBy: "2027-12",
    target: 1500,
    riskFeeling: "nervous",
    pretendSaved: 40,
    practiceOption: null,
    streak: 3,
    freezeTokens: 1,
    lastActiveDay: "2026-12-08",
    xp: 20,
    completedLessons: ["a"],
    badges: [],
    jarTried: true,
    seekerPromptSeen: false,
    onboardingDraft: null,
  };
  const added = { moments: [], lastOpenDay: null, depositMonths: [], firstDepositDay: null, missedAck: null, receipts: [], lastReading: null, pots: [], country: null, language: null, goalReachedFor: null, updatedAt: null, syncedFor: null, signStartChoice: null };

  it("maps the old share: 0 to Conservative, 30 and 50 to Balanced, and drops the feeling", () => {
    const { riskFeeling: _feeling, ...kept } = old;
    for (const [higherPct, profile] of [
      [0, "conservative"],
      [30, "balanced"],
      [50, "balanced"],
    ] as const) {
      const parsed = parseStoredState(JSON.stringify({ ...old, higherPct }));
      expect(parsed.backup).toBeNull();
      expect(parsed.reason).toBeNull();
      expect(parsed.state, String(higherPct)).toEqual({ ...kept, profile, ...added });
    }
    expect(profileFromHigherPct(0)).toBe("conservative");
    expect(profileFromHigherPct(30)).toBe("balanced");
    expect(profileFromHigherPct(50)).toBe("balanced");
  });

  it("reads a record with no share, or a share that was never a preset, as Plunko's suggestion", () => {
    for (const higherPct of [undefined, null, 20, 100, "30", true]) {
      expect(parseStoredState(JSON.stringify({ ...old, higherPct })).state.profile, String(higherPct)).toBeNull();
    }
    expect(parseStoredState(JSON.stringify({ version: 2, onboarded: true, goal: "trip", target: 1000 })).state.profile).toBeNull();
    expect(parseStoredState(JSON.stringify({ version: 1, goal: "trip", demoMode: true })).state.profile).toBeNull();
  });

  it("keeps a stored profile, prefers it over an old share, and drops an unknown one", () => {
    for (const profile of PROFILE_IDS) {
      expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, profile })).state.profile).toBe(profile);
    }
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, profile: "aggressive", higherPct: 0 })).state.profile).toBe("aggressive");
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, profile: "bold" })).state.profile).toBeNull();
  });
});
