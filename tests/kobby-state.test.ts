import { afterEach, describe, expect, it } from "vitest";

import {
  BACKUP_KEY_PREFIX,
  INITIAL_STATE,
  STATE_VERSION,
  STORAGE_KEY,
  applyLessonCompletion,
  dayKey,
  parseStoredState,
} from "../lib/state/kobby-state";

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
});

describe("dayKey", () => {
  it("uses the local calendar day, not the UTC one (UTC-3 evening)", () => {
    process.env.TZ = "America/Sao_Paulo";
    // 01:30 UTC on the 6th is 22:30 on the 5th in Sao Paulo.
    expect(dayKey(new Date("2026-12-06T01:30:00Z"))).toBe("2026-12-05");
  });

  it("pads month and day", () => {
    process.env.TZ = "UTC";
    expect(dayKey(new Date("2026-03-04T12:00:00Z"))).toBe("2026-03-04");
  });
});

describe("applyLessonCompletion", () => {
  it("reports firstEver from the state it was given, with no setState involved", () => {
    const { next, firstEver, newBadges } = applyLessonCompletion(INITIAL_STATE, "swap-jar", "2026-12-06");
    expect(firstEver).toBe(true);
    expect(next.completedLessons).toEqual(["swap-jar"]);
    expect(next.streak).toBe(1);
    expect(next.lastActiveDay).toBe("2026-12-06");
    expect(next.xp).toBeGreaterThan(0);
    expect(Array.isArray(newBadges)).toBe(true);
  });

  it("is a no-op for a lesson already done", () => {
    const once = applyLessonCompletion(INITIAL_STATE, "swap-jar", "2026-12-06").next;
    const twice = applyLessonCompletion(once, "swap-jar", "2026-12-07");
    expect(twice.next).toBe(once);
    expect(twice.firstEver).toBe(false);
    expect(twice.newBadges).toEqual([]);
  });

  it("is not firstEver for the second lesson", () => {
    const once = applyLessonCompletion(INITIAL_STATE, "swap-jar", "2026-12-06").next;
    expect(applyLessonCompletion(once, "other", "2026-12-06").firstEver).toBe(false);
  });
});

describe("parseStoredState", () => {
  it("returns the initial state and no backup when nothing is stored", () => {
    expect(parseStoredState(null)).toEqual({ state: INITIAL_STATE, backup: null, reason: null });
  });

  it("keeps the raw text as a backup when it cannot be parsed", () => {
    const r = parseStoredState("{not json");
    expect(r.state).toEqual(INITIAL_STATE);
    expect(r.backup).toBe("{not json");
    expect(r.reason).toMatch(/parse/i);
  });

  it("migrates a version 1 record and drops the retired fields", () => {
    const v1 = {
      version: 1,
      onboarded: true,
      goal: "trip",
      target: 250,
      riskFeeling: "calm",
      streak: 4,
      xp: 30,
      completedLessons: ["a", "b", "c"],
      demoMode: false,
      activeDays: ["2026-12-01"],
    };
    const r = parseStoredState(JSON.stringify(v1));
    expect(r.backup).toBeNull();
    expect(r.state.version).toBe(STATE_VERSION);
    expect(r.state.onboarded).toBe(true);
    expect(r.state.streak).toBe(4);
    expect(r.state.completedLessons).toEqual(["a", "b", "c"]);
    expect("demoMode" in r.state).toBe(false);
    expect("activeDays" in r.state).toBe(false);
  });

  it("migrates a version 2 goal into the version 3 goal shape", () => {
    const v2 = { version: 2, onboarded: true, goal: "trip", target: 1000, pretendSaved: 35, riskFeeling: "calm" };
    const r = parseStoredState(JSON.stringify(v2));
    expect(r.backup).toBeNull();
    expect(r.state.version).toBe(3);
    expect(r.state.goal).toBe("trip");
    expect(r.state.goalName).toBeNull();
    expect(r.state.goalPicture).toBe("plane");
    // Version 2 targets were pretend dollars.
    expect(r.state.currency).toBe("USD");
    expect(r.state.target).toBe(1000);
    expect(r.state.pretendSaved).toBe(35);
    expect(r.state.goalBy).toBeNull();
    expect(r.state.practiceOption).toBeNull();
  });

  it("keeps the old goal words when a version 2 goal has no version 3 kind", () => {
    const rainy = parseStoredState(JSON.stringify({ version: 2, goal: "rainy" })).state;
    expect(rainy.goal).toBe("own");
    expect(rainy.goalName).toBe("A rainy day");
    const big = parseStoredState(JSON.stringify({ version: 2, goal: "big" })).state;
    expect(big.goal).toBe("own");
    expect(big.goalName).toBe("Something big");
    const none = parseStoredState(JSON.stringify({ version: 2, goal: null })).state;
    expect(none.goal).toBeNull();
    expect(none.goalPicture).toBeNull();
  });

  it("migrates version 1 all the way to version 3", () => {
    const r = parseStoredState(JSON.stringify({ version: 1, goal: "big", demoMode: true }));
    expect(r.state.version).toBe(3);
    expect(r.state.goal).toBe("own");
    expect("demoMode" in r.state).toBe(false);
  });

  it("drops a version 3 field that holds a value it cannot have", () => {
    const r = parseStoredState(
      JSON.stringify({ version: 3, goal: "yacht", currency: "GBP", goalBy: "next year", practiceOption: "best" }),
    ).state;
    expect(r.goal).toBeNull();
    expect(r.currency).toBe("USD");
    expect(r.goalBy).toBeNull();
    expect(r.practiceOption).toBeNull();
  });

  // The "reserve" goal kind (9 Dec 2026) is a new value of an existing field, so it needs no
  // version bump: records saved before it still load, and one saved with it is kept as is.
  it("keeps a reserve goal, and still loads every record saved before the kind existed", () => {
    expect(STORAGE_KEY).toBe("kobby:state:v1");
    expect(STATE_VERSION).toBe(3);
    const reserve = parseStoredState(JSON.stringify({ version: 3, onboarded: true, goal: "reserve", goalName: "Three months of rent", goalPicture: "home", target: 500, goalBy: "2027-06" }));
    expect(reserve.backup).toBeNull();
    expect(reserve.state.goal).toBe("reserve");
    expect(reserve.state.goalName).toBe("Three months of rent");
    expect(reserve.state.goalPicture).toBe("home");
    expect(reserve.state.target).toBe(500);
    for (const goal of ["trip", "phone", "own"] as const) {
      expect(parseStoredState(JSON.stringify({ version: 3, goal })).state.goal).toBe(goal);
    }
    // Version 2 never had the kind: its old goals map as before, and none becomes a reserve.
    expect(parseStoredState(JSON.stringify({ version: 2, goal: "rainy" })).state.goal).toBe("own");
    expect(parseStoredState(JSON.stringify({ version: 2, goal: "reserve" })).state.goal).toBeNull();
    // A draft that chose the new kind survives a reload too.
    const draft = parseStoredState(JSON.stringify({ version: 3, onboardingDraft: { goal: "reserve", name: "Rent", typed: "500", typing: true } })).state.onboardingDraft;
    expect(draft?.goal).toBe("reserve");
    expect(draft?.name).toBe("Rent");
  });

  it("reads the moment and deposit fields as plain facts, and drops values they cannot hold", () => {
    const fresh = parseStoredState(JSON.stringify({ version: 3, goal: "trip" })).state;
    expect(fresh.moments).toEqual([]);
    expect(fresh.depositMonths).toEqual([]);
    expect(fresh.firstDepositDay).toBeNull();
    expect(fresh.missedAck).toBeNull();
    expect(fresh.lastOpenDay).toBeNull();
    const kept = parseStoredState(
      JSON.stringify({ version: 3, moments: ["first-deposit", "first-deposit", 7, "milestone-50", "Not An Id"], depositMonths: ["2026-11", "soon", "2026-12"], firstDepositDay: "2026-11-03", missedAck: "2026-10", lastOpenDay: "2026-12-09" }),
    ).state;
    expect(kept.moments).toEqual(["first-deposit", "milestone-50"]);
    expect(kept.depositMonths).toEqual(["2026-11", "2026-12"]);
    expect(kept.firstDepositDay).toBe("2026-11-03");
    expect(kept.missedAck).toBe("2026-10");
    const bad = parseStoredState(JSON.stringify({ version: 3, moments: "all", firstDepositDay: "yesterday", missedAck: 3, lastOpenDay: "2026-13-40" })).state;
    expect(bad.moments).toEqual([]);
    expect(bad.firstDepositDay).toBeNull();
    expect(bad.missedAck).toBeNull();
    expect(bad.lastOpenDay).toBeNull();
    // Deposits never touch the lesson streak or XP.
    expect(kept.streak).toBe(INITIAL_STATE.streak);
    expect(kept.xp).toBe(INITIAL_STATE.xp);
  });

  it("backs up a record from an unknown (newer) version instead of silently resetting", () => {
    const raw = JSON.stringify({ version: 99, onboarded: true });
    const r = parseStoredState(raw);
    expect(r.state).toEqual(INITIAL_STATE);
    expect(r.backup).toBe(raw);
    expect(r.reason).toMatch(/version/i);
  });

  it("names a backup key prefix", () => {
    expect(BACKUP_KEY_PREFIX.length).toBeGreaterThan(0);
  });
});
