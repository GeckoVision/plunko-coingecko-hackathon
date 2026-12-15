// Roast 1.0.7 (12 Dec 2026): Home said "US$ 11,50 … still outside your plan" and left "Make your
// first deposit" unticked while Earnings showed US$ 10,00 in Steady dollars. The deposit was read
// on-chain by Earnings, but Home only trusted what this phone remembered (firstDepositDay,
// receipts), which a restored session or a re-run onboarding does not carry. A vault position read
// from Solana is a deposit.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { walletOnlyLine } from "../shared/goal-home";
import { goalStep, homePrimary } from "../shared/plan";
import { quickStartSteps } from "../shared/quickstart";
import { copyFor, type Tr } from "../shared/i18n/catalog";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const pt: Tr = { copy: copyFor("pt-BR"), locale: "pt-BR" };
const es: Tr = { copy: copyFor("es"), locale: "es" };

describe("Home reads the vault position, as Earnings does", () => {
  const now = new Date(2026, 11, 12, 12);
  const reviewer = { goal: "trip" as const, target: 1500, goalBy: "2028-06", currency: "USD" as const, profile: "conservative", receipts: [], firstDepositDay: null };

  it("the first-deposit step is done when a vault position exists, with no receipt on this phone", () => {
    const steps = quickStartSteps({ goal: "travel", profile: "conservative", moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: 11.5, vaultUsd: 10 });
    expect(steps.find((s) => s.id === "deposit")?.done).toBe(true);
    expect(steps.find((s) => s.id === "fund")?.done).toBe(true);
  });

  it("no vault position (or an unread one) leaves the first deposit to do", () => {
    const base = { goal: "travel", profile: "conservative", moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: 1.5 };
    expect(quickStartSteps({ ...base, vaultUsd: 0 }).find((s) => s.id === "deposit")?.done).toBe(false);
    expect(quickStartSteps({ ...base, vaultUsd: null }).find((s) => s.id === "deposit")?.done).toBe(false);
  });

  it("only the loose wallet dollars are named as outside the plan once a vault position exists", () => {
    const line = walletOnlyLine({ savedUsd: 11.5, firstDepositDay: null, vaultUsd: 10, walletUsd: 1.5 }, pt);
    expect(line).not.toBeNull();
    expect(line).toContain("US$ 1,50");
    expect(line).not.toContain("11,50");
    expect(line).not.toMatch(/primeiro depósito/);
    expect(walletOnlyLine({ savedUsd: 11.5, firstDepositDay: null, vaultUsd: 10, walletUsd: 1.5 }, es)).toContain("US$ 1,50");
    expect(walletOnlyLine({ savedUsd: 11.5, firstDepositDay: null, vaultUsd: 10, walletUsd: 1.5 })).toBe("$1.50 more is in your wallet, not in your plan yet.");
  });

  it("a vault position and an empty wallet say nothing is outside the plan", () => {
    expect(walletOnlyLine({ savedUsd: 10, firstDepositDay: null, vaultUsd: 10, walletUsd: 0 }, pt)).toBeNull();
  });

  it("before any deposit the line says all of it is wallet money, with the amount", () => {
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, vaultUsd: 0, walletUsd: 1.5 }, pt)).toBe(pt.copy.home.goal.walletOnly("US$ 1,50"));
  });

  it("the Goal tab's button moves past the first deposit when the vault holds dollars", () => {
    expect(goalStep({ ...reviewer, walletUsdc: 1.5 }, now).kind).toBe("put-to-work");
    const step = goalStep({ ...reviewer, walletUsdc: 1.5, vaultUsd: 10 }, now);
    expect(step.kind).toBe("add-month");
    expect(homePrimary({ ...reviewer, walletUsdc: 1.5, vaultUsd: 10 }, now).href).toContain("add=1");
  });

  it("Home, Quick start and the goal card pass the vault reading in", () => {
    expect(read("app/(tabs)/index.tsx")).toMatch(/vaultUsd/);
    expect(read("components/kobby/quickstart-card.tsx")).toMatch(/vaultUsd: progress\.vaultUsd/);
    expect(read("components/kobby/goal-card.tsx")).toMatch(/vaultUsd: progress\.vaultUsd/);
  });

  it("Home reads both vault parts whatever the plan says, so a part held outside today's plan still counts", () => {
    const hook = read("lib/data/use-goal-progress.ts");
    expect(hook).not.toMatch(/hasSteady|hasHigher/);
  });
});
