import { describe, expect, it } from "vitest";

import {
  NO_PENALTY_LINE,
  arrivesLine,
  backInWalletLine,
  beforeDateCard,
  goalReachedDue,
  goalReachedKey,
  goalReachedLine,
  goalReachedRows,
  takeOutAsk,
} from "../shared/take-out";

const dec2026 = new Date(2026, 11, 11, 12);

describe("beforeDateCard", () => {
  it("before the goal month: the three facts, no penalty for the steady vault", () => {
    const card = beforeDateCard({ goalBy: "2027-02", now: dec2026, part: "steady" });
    expect(card?.heading).toBe("Your date is February 2027. If you take it out now:");
    expect(card?.bullets).toEqual(["What it earned so far stays yours, less Plunko's 10%", "It stops earning", NO_PENALTY_LINE]);
    expect(NO_PENALTY_LINE).toBe("There is no penalty; Plunko keeps 10% of what it earned. You see the exact amount before you sign.");
    expect(card?.queue).toBe(false);
  });

  it("the higher-yield vault says it may take days to come out instead of promising no penalty", () => {
    const card = beforeDateCard({ goalBy: "2027-02", now: dec2026, part: "higher" });
    expect(card?.queue).toBe(true);
    expect(card?.bullets).not.toContain(NO_PENALTY_LINE);
    // Plain words (glossary, 11 Dec 2026): the saver reads "come out", never "Kamino's queue".
    expect(card?.bullets[2]).toBe("It can wait in line to come out; Plunko can't say for how long");
  });

  it("no card in or after the goal month, or without a date", () => {
    expect(beforeDateCard({ goalBy: "2026-12", now: dec2026, part: "steady" })).toBeNull();
    expect(beforeDateCard({ goalBy: "2026-06", now: dec2026, part: "steady" })).toBeNull();
    expect(beforeDateCard({ goalBy: null, now: dec2026, part: "steady" })).toBeNull();
    expect(beforeDateCard({ goalBy: "soon", now: dec2026, part: "steady" })).toBeNull();
  });

  it("never says the money cannot be frozen or is risk-free", () => {
    const text = JSON.stringify([beforeDateCard({ goalBy: "2027-02", now: dec2026, part: "steady" }), beforeDateCard({ goalBy: "2027-02", now: dec2026, part: "higher" })]);
    expect(text).not.toMatch(/nobody can freeze|low risk|guaranteed/i);
  });
});

describe("takeOutAsk", () => {
  it("all of it takes the whole vault, rounded down to the cent", () => {
    expect(takeOutAsk({ choice: "all", typed: NaN, heldUsd: 298.509 })).toEqual({ ok: true, all: true, usd: 298.5 });
  });

  it("part of it takes the typed dollars", () => {
    expect(takeOutAsk({ choice: "part", typed: 50, heldUsd: 298.5 })).toEqual({ ok: true, all: false, usd: 50 });
  });

  it("nothing typed yet is not an error; more than held is", () => {
    expect(takeOutAsk({ choice: "part", typed: NaN, heldUsd: 10 })).toEqual({ ok: false, problem: null });
    const over = takeOutAsk({ choice: "part", typed: 11, heldUsd: 10 });
    expect(over.ok).toBe(false);
    expect(!over.ok && over.problem).toMatch(/About \$10/);
  });

  it("a part within a cent of everything becomes all, so no dust is left", () => {
    expect(takeOutAsk({ choice: "part", typed: 9.995, heldUsd: 10 })).toEqual({ ok: true, all: true, usd: 10 });
  });

  it("an empty vault refuses with a sentence", () => {
    const empty = takeOutAsk({ choice: "all", typed: NaN, heldUsd: 0 });
    expect(empty.ok).toBe(false);
    expect(takeOutAsk({ choice: "all", typed: NaN, heldUsd: null }).ok).toBe(false);
  });

  it("the lines say what arrives", () => {
    expect(arrivesLine(298.5)).toBe("You get about $298.50 USDC");
    expect(backInWalletLine(301.12)).toBe("$301.12 is back in your wallet, as USDC.");
    expect(backInWalletLine(null)).toBe("Your money is back in your wallet, as USDC.");
  });
});

describe("goal reached", () => {
  const goal = { goal: "school", goalName: null, target: 600, goalBy: "2027-02" };
  const key = goalReachedKey(goal);

  it("fires once: when saved reaches the target and this goal was not celebrated", () => {
    expect(goalReachedDue({ savedUsd: 600, targetUsd: 600, currency: "USD", key, seenKey: null })).toBe(true);
    expect(goalReachedDue({ savedUsd: 600, targetUsd: 600, currency: "USD", key, seenKey: key })).toBe(false);
    expect(goalReachedDue({ savedUsd: 599.5, targetUsd: 600, currency: "USD", key, seenKey: null })).toBe(false);
  });

  it("a new amount or date is a new goal, celebrated again", () => {
    const bigger = goalReachedKey({ ...goal, target: 1000 });
    expect(bigger).not.toBe(key);
    expect(goalReachedDue({ savedUsd: 1000, targetUsd: 1000, currency: "USD", key: bigger, seenKey: key })).toBe(true);
  });

  it("not for goals in another currency, without a target, or not yet read", () => {
    expect(goalReachedDue({ savedUsd: 600, targetUsd: 600, currency: "BRL", key, seenKey: null })).toBe(false);
    expect(goalReachedKey({ ...goal, target: null })).toBeNull();
    expect(goalReachedDue({ savedUsd: null, targetUsd: 600, currency: "USD", key, seenKey: null })).toBe(false);
  });

  it("the line and rows", () => {
    expect(goalReachedLine({ amountLabel: "Bs 7,296", goalTitle: "School costs", goalBy: "2027-02" })).toBe(
      "Bs 7,296 for School costs, saved by February 2027. Still in dollars, and still yours.",
    );
    const rows = goalReachedRows({ savedUsd: 604.1, putInUsd: 600, depositMonths: ["2026-12", "2027-01"], firstDepositDay: "2026-12-03", goalBy: "2027-01" });
    expect(rows).toEqual([
      { label: "Saved", value: "$604.10" },
      { label: "Earned", value: "$4.10" },
      { label: "Months kept", value: "2 of 2" },
    ]);
    // No earned row when nothing was earned or what went in is unknown.
    expect(goalReachedRows({ savedUsd: 600, putInUsd: null, depositMonths: [], firstDepositDay: null, goalBy: null })).toEqual([{ label: "Saved", value: "$600" }]);
  });
});

describe("the first estimate subtracts the earnings fee, as the review does", () => {
  it("takes 10% of the earnings attributable to what comes out", async () => {
    const { takeOutEstimate } = await import("../shared/take-out");
    const { earningsFee } = await import("../shared/earnings-fee");
    // $110 in the vault, $100 put in, $10 earned. Taking all of it: fee $1, arrives $109.
    const record = { costBasisUsd: 100, pnlUsd: 10, queuedUsd: 0 };
    expect(takeOutEstimate({ askedUsd: 110, heldUsd: 110, record })).toEqual({ feeUsd: 1, arrivesUsd: 109 });
    // Half of it: half the fee.
    expect(takeOutEstimate({ askedUsd: 55, heldUsd: 110, record })).toEqual({ feeUsd: 0.5, arrivesUsd: 54.5 });
    // Same number the shared rule gives.
    const fee = earningsFee({ withdrawnAtomic: 55_000_000n, positionAtomic: 110_000_000n, record }).feeAtomic;
    expect(fee).toBe(500_000n);
  });

  it("charges nothing on a loss or an unreadable record (the server fails open the same way)", async () => {
    const { takeOutEstimate } = await import("../shared/take-out");
    expect(takeOutEstimate({ askedUsd: 90, heldUsd: 90, record: { costBasisUsd: 100, pnlUsd: -10, queuedUsd: 0 } })).toEqual({ feeUsd: 0, arrivesUsd: 90 });
    expect(takeOutEstimate({ askedUsd: 90, heldUsd: 90, record: null })).toEqual({ feeUsd: 0, arrivesUsd: 90 });
  });

  it("the take-out screen prints the estimate after the fee, not the amount asked", async () => {
    const { readFileSync } = await import("node:fs");
    const screen = readFileSync("app/take-out.tsx", "utf8");
    expect(screen).toMatch(/takeOutEstimate\(/);
    expect(screen).toMatch(/arrivesLine\(estimate\.arrivesUsd/);
    expect(screen).not.toMatch(/arrivesLine\(asked\.usd/);
  });
});
