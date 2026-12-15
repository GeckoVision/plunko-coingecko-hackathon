import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { UsdcRate } from "../shared/country";
import { amountGate, switchEntryAmount, type RateBook } from "../shared/goal-amount";
import { ONBOARDING_COPY } from "../shared/onboarding";
import { goalSubStepLabel } from "../shared/plan";

// The Seeker bug (11 Dec 2026): R$ 3,444 for a $600 goal; tapping EUR or USD emptied the field, the
// monthly line went away, "Choose a plan" stayed on, and the plan screen showed "$1,000 for 12
// months" the user never typed.
const brl: UsdcRate = { ok: true, vs: "brl", rate: 5.74, readAt: "2026-12-11T14:02:00Z", stale: false, source: "CoinGecko" };
const eur: UsdcRate = { ok: true, vs: "eur", rate: 0.9267, readAt: "2026-12-11T14:02:00Z", stale: false, source: "CoinGecko" };
const book: RateBook = { BRL: brl, EUR: eur };

describe("switching the amount's currency", () => {
  it("converts reais to euros instead of emptying the field", () => {
    const out = switchEntryAmount("3444", "BRL", "EUR", book);
    expect(out).toEqual({ ok: true, entry: "EUR", typed: "556", note: null });
  });

  it("converts reais to dollars", () => {
    expect(switchEntryAmount("3444", "BRL", "USD", book)).toEqual({ ok: true, entry: "USD", typed: "600", note: null });
  });

  it("converts dollars to reais and back to the same amount", () => {
    const there = switchEntryAmount("600", "USD", "BRL", book);
    expect(there.typed).toBe("3444");
    expect(switchEntryAmount(there.typed, "BRL", "USD", book).typed).toBe("600");
  });

  it("keeps the amount in the old currency, and says so, when the new one has no rate", () => {
    const out = switchEntryAmount("3444", "BRL", "EUR", { BRL: brl });
    expect(out.ok).toBe(false);
    expect(out.entry).toBe("BRL");
    expect(out.typed).toBe("3444");
    expect(out.note).toBe("There is no rate for euros right now, so the amount stays in reais.");
  });

  it("keeps the amount when the old currency has no rate either", () => {
    const out = switchEntryAmount("3444", "BRL", "USD", { EUR: eur });
    expect(out).toMatchObject({ ok: false, entry: "BRL", typed: "3444" });
    expect(out.note).toMatch(/no rate for reais/);
  });

  it("ignores a rate read for another currency", () => {
    const out = switchEntryAmount("3444", "BRL", "EUR", { BRL: brl, EUR: brl });
    expect(out).toMatchObject({ ok: false, entry: "BRL", typed: "3444" });
  });

  it("switches freely when there is no amount yet", () => {
    expect(switchEntryAmount("", "BRL", "EUR", {})).toEqual({ ok: true, entry: "EUR", typed: "", note: null });
  });

  it("never turns a small amount into zero", () => {
    expect(switchEntryAmount("1", "EUR", "USD", book).typed).toBe("1");
  });
});

describe("the gate on Choose a plan", () => {
  it("is shut with a hint while the amount is empty", () => {
    expect(amountGate("", "USD", null)).toEqual({ ok: false, usd: null, reason: "Add an amount to continue." });
  });

  it("is shut for zero and for text that holds no number", () => {
    expect(amountGate("0", "USD", null).ok).toBe(false);
    expect(amountGate("abc", "USD", null).ok).toBe(false);
  });

  it("is shut when the amount cannot be converted, with the no-rate line", () => {
    expect(amountGate("3444", "BRL", null)).toEqual({ ok: false, usd: null, reason: ONBOARDING_COPY.noRate });
  });

  it("is shut when the amount is worth less than a dollar", () => {
    expect(amountGate("2", "BRL", brl).ok).toBe(false);
  });

  it("opens with the amount in dollars", () => {
    expect(amountGate("3444", "BRL", brl)).toEqual({ ok: true, usd: 600, reason: null });
    expect(amountGate("600", "USD", null)).toEqual({ ok: true, usd: 600, reason: null });
  });
});

describe("the goal's three screens", () => {
  it("says which of the three the user is on, under Step 1 of 3", () => {
    expect([1, 2, 3].map((s) => goalSubStepLabel(s as 1 | 2 | 3))).toEqual([
      "Step 1 of 3 · Goal · 1 of 3",
      "Step 1 of 3 · Goal · 2 of 3",
      "Step 1 of 3 · Goal · 3 of 3",
    ]);
  });
});

describe("the amount screen uses these rules", () => {
  const code = readFileSync("app/onboarding.tsx", "utf8");

  it("converts on a currency tap and never empties the field there", () => {
    expect(code).toMatch(/switchEntryAmount\(draft\.typed, draft\.entry, to, rateBook, t\)/);
    expect(code).not.toMatch(/typed: converted !== null \? String\(Math\.round\(converted\)\) : ""/);
    expect(code).toMatch(/\{switchNote \? <Reason>\{switchNote\}<\/Reason> : null\}/);
  });

  it("keeps Choose a plan off until the amount passes, and says why", () => {
    expect(code).toMatch(/disabled=\{draft\.goal === null \|\| !gate\.ok\}/);
    expect(code).toMatch(/if \(draft\.goal === null \|\| !gate\.ok\) return;/);
    expect(code).toMatch(/gate\.reason \? <Reason>\{needsRate \? COPY\.noRate : gate\.reason === AMOUNT_COPY\.needAmount \? COPY\.amountGate\.needAmount : gate\.reason\}<\/Reason> : null/);
    // The saved target is the gated amount: never null, so the plan never falls back to $1,000.
    expect(code).toMatch(/target: Math\.round\(gate\.usd\)/);
  });
});
