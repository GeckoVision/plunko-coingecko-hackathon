import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LESSONS } from "../shared/lessons";
import type { Receipt } from "../shared/memory";
import { FREEZE_LESSON_ID, QUICKSTART_HIDDEN, nextQuickStep, quickStartProgress, quickStartSteps, showQuickStartOnGoal } from "../shared/quickstart";

const fresh = { goal: null, profile: null, moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: null };
const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("quickStartSteps", () => {
  it("lists five steps in order, none done for a new saver", () => {
    const steps = quickStartSteps(fresh);
    expect(steps.map((s) => s.id)).toEqual(["goal", "plan", "fund", "deposit", "freeze"]);
    expect(steps.every((s) => !s.done)).toBe(true);
    expect(quickStartProgress(steps)).toBe("0 of 5 done");
    expect(nextQuickStep(steps)?.id).toBe("goal");
  });

  it("ticks the wallet step from dollars counted before any deposit", () => {
    const steps = quickStartSteps({ ...fresh, goal: "travel", savedUsd: 0.5 });
    expect(steps.find((s) => s.id === "fund")?.done).toBe(true);
    expect(steps.find((s) => s.id === "deposit")?.done).toBe(false);
    expect(nextQuickStep(steps)?.id).toBe("plan");
  });

  it("a deposit ticks plan, wallet and deposit even with Plunko's suggested plan", () => {
    const receipts = [{ kind: "deposit", part: "steady", usd: 1, at: "2026-12-11T10:00:00Z", signature: "s" }] as Receipt[];
    const steps = quickStartSteps({ ...fresh, goal: "travel", receipts, savedUsd: 0 });
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(["goal", "plan", "fund", "deposit"]);
    expect(nextQuickStep(steps)?.id).toBe("freeze");
  });

  it("the freeze step opens a lesson that exists", () => {
    expect(LESSONS.some((l) => l.id === FREEZE_LESSON_ID)).toBe(true);
    const all = quickStartSteps({ ...fresh, goal: "travel", profile: "balanced", firstDepositDay: "2026-12-11", completedLessons: [FREEZE_LESSON_ID] });
    expect(nextQuickStep(all)).toBeNull();
    expect(quickStartProgress(all)).toBe("5 of 5 done");
  });
});

describe("showQuickStartOnGoal", () => {
  it("shows until every step is done or the saver hides it", () => {
    const steps = quickStartSteps({ ...fresh, goal: "travel" });
    expect(showQuickStartOnGoal(steps, [])).toBe(true);
    expect(showQuickStartOnGoal(steps, [QUICKSTART_HIDDEN])).toBe(false);
    const done = quickStartSteps({ ...fresh, goal: "travel", profile: "balanced", firstDepositDay: "2026-12-11", completedLessons: [FREEZE_LESSON_ID] });
    expect(showQuickStartOnGoal(done, [])).toBe(false);
  });

  it("the hidden marker fits the store's moment ids", () => {
    expect(QUICKSTART_HIDDEN).toMatch(/^[a-z0-9-]{1,32}$/);
  });
});

describe("where Quick start and the savings plan show", () => {
  it("the Goal tab shows Quick start with a hide link; Me always keeps it", () => {
    expect(read("app/(tabs)/index.tsx")).toMatch(/showQuickStartOnGoal\(quick\.steps, state\.moments\)/);
    expect(read("app/(tabs)/index.tsx")).toMatch(/onHide=\{\(\) => markMoment\(QUICKSTART_HIDDEN\)\}/);
    expect(read("app/(tabs)/me.tsx")).toMatch(/<QuickStartCard steps=\{quick\.steps\} \/>/);
  });

  it("Me leads with the savings plan, and no longer says Total in pools", () => {
    const me = read("app/(tabs)/me.tsx");
    expect(me.indexOf("<SavingsPlanCard />")).toBeGreaterThan(-1);
    expect(me.indexOf("<SavingsPlanCard />")).toBeLessThan(me.indexOf("<QuickStartCard"));
    expect(read("components/kobby/savings-plan-card.tsx")).not.toMatch(/Total in pools|Swap or open a position/);
  });
});
