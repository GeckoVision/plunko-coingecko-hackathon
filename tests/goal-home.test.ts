import { getAddressEncoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { freezeCardLine, freezeReadLine, freezeRows, freezeTokenLine, mintFreezeAuthority, readUsdcFreeze } from "../shared/freeze";
import { daysLeftLine, goalPill, nextDepositLine, planRowLine, savedOfLine, stillDollarLine, walletOnlyLine } from "../shared/goal-home";

const DEC_11 = new Date(2026, 11, 11, 9);

describe("goalPill", () => {
  const base = { targetUsd: 600, goalBy: "2027-05", now: DEC_11 };
  it("is Just started before a first deposit and during its month", () => {
    expect(goalPill({ ...base, savedUsd: 0, firstDepositDay: null })).toBe("Just started");
    expect(goalPill({ ...base, savedUsd: 50, firstDepositDay: "2026-12-02" })).toBe("Just started");
  });
  it("is On track at or above the straight line, Behind below it", () => {
    // Started October 2026, ends May 2027: 8 months; Oct, Nov, Dec gone = 3 → $225 expected.
    expect(goalPill({ ...base, savedUsd: 225, firstDepositDay: "2026-10-05" })).toBe("On track");
    expect(goalPill({ ...base, savedUsd: 224, firstDepositDay: "2026-10-05" })).toBe("Behind");
  });
  it("is On track once the target is reached, and null with nothing to measure", () => {
    expect(goalPill({ ...base, savedUsd: 600, firstDepositDay: "2026-10-05" })).toBe("On track");
    expect(goalPill({ ...base, targetUsd: null, savedUsd: 10, firstDepositDay: "2026-10-05" })).toBeNull();
    expect(goalPill({ ...base, goalBy: null, savedUsd: 10, firstDepositDay: "2026-10-05" })).toBeNull();
    expect(goalPill({ ...base, savedUsd: null, firstDepositDay: "2026-10-05" })).toBeNull();
  });
});

describe("daysLeftLine and nextDepositLine", () => {
  it("counts whole days to the goal month's last day", () => {
    expect(daysLeftLine("2027-02", DEC_11)).toBe("79 · 28 Feb 2027");
    expect(daysLeftLine(null, DEC_11)).toBeNull();
  });
  it("is this month's step until it lands, then next month's", () => {
    expect(nextDepositLine({ monthlyUsd: 299.2, monthKept: false, now: DEC_11 })).toBe("$300 by 31 Dec");
    expect(nextDepositLine({ monthlyUsd: 300, monthKept: true, now: DEC_11 })).toBe("$300 by 31 Jan");
    expect(nextDepositLine({ monthlyUsd: null, monthKept: false, now: DEC_11 })).toBeNull();
  });
});

describe("planRowLine, savedOfLine, stillDollarLine", () => {
  it("names the plan and adds the rate once read", () => {
    expect(planRowLine("conservative", 4.44)).toBe("Steady dollars · about 4.4%");
    expect(planRowLine("aggressive", null)).toBe("Higher yield");
  });
  it("shows the local money at the dated rate, dollars only without one", () => {
    expect(savedOfLine({ savedUsd: 298.5, targetUsd: 600, local: "BOB", perDollar: 10 })).toBe("of $600 · Bs 2,985 of Bs 6,000");
    expect(savedOfLine({ savedUsd: null, targetUsd: 600, local: "BOB", perDollar: 10 })).toBe("of $600 · Bs 6,000");
    expect(savedOfLine({ savedUsd: 298.5, targetUsd: 600, local: "BOB", perDollar: null })).toBe("of $600");
    expect(savedOfLine({ savedUsd: 298.5, targetUsd: 600, local: "USD", perDollar: 1 })).toBe("of $600");
  });
  it("prices USDC in the saver's money, else in dollars", () => {
    const readAt = new Date(2026, 11, 11, 14, 2).toISOString();
    expect(stillDollarLine({ local: "BOB", localRate: { rate: 12.161, readAt, official: true }, usd: null })).toBe("1 USDC = Bs 12.16 · official rate · CoinGecko, 14:02");
    expect(stillDollarLine({ local: "BRL", localRate: { rate: 5.77, readAt, official: false }, usd: null })).toBe("1 USDC = R$5.77 · CoinGecko, 14:02");
    expect(stillDollarLine({ local: "USD", localRate: null, usd: { price: 0.99981, readAt } })).toBe("1 USDC = $0.9998 · CoinGecko, 14:02");
    expect(stillDollarLine({ local: "BOB", localRate: null, usd: null })).toBeNull();
  });
});

const CIRCLE = "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar";

function mintBytes(freeze: string | null): Uint8Array {
  const data = new Uint8Array(82);
  data[45] = 1;
  if (freeze) {
    data[46] = 1;
    data.set(getAddressEncoder().encode(freeze as never), 50);
  }
  return data;
}

describe("freeze", () => {
  it("reads the freeze authority from a mint's bytes", () => {
    expect(mintFreezeAuthority(mintBytes(CIRCLE))).toBe(CIRCLE);
    expect(mintFreezeAuthority(mintBytes(null))).toBeNull();
    expect(() => mintFreezeAuthority(new Uint8Array(10))).toThrow();
    const bad = mintBytes(null);
    bad[46] = 7;
    expect(() => mintFreezeAuthority(bad)).toThrow();
  });
  it("builds the rows from a live read and claims nothing when it failed", async () => {
    const set = await readUsdcFreeze(async () => mintBytes(CIRCLE));
    const none = await readUsdcFreeze(async () => mintBytes(null));
    const failed = await readUsdcFreeze(async () => {
      throw new Error("rpc down");
    });
    const missing = await readUsdcFreeze(async () => null);
    expect(freezeRows(set)?.map((r) => r.answer)).toEqual(["Can't", "Can't", "This one wallet", "No one"]);
    expect(freezeRows(none)?.[2].answer).toBe("Can't (switched off)");
    expect(freezeRows(failed)).toBeNull();
    expect(freezeRows(missing)).toBeNull();
    expect(freezeTokenLine("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", set)).toBe("Token: USDC · EPjF…Dt1v · freeze authority: set");
    expect(freezeTokenLine("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", none)).toMatch(/freeze authority: none$/);
    expect(freezeTokenLine("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", failed)).toMatch(/couldn't read$/);
    expect(freezeReadLine(failed)).toMatch(/couldn't read the Solana chain/);
    expect(freezeReadLine(set)).toMatch(/^Read live from the Solana chain at \d\d:\d\d\.$/);
    expect(freezeCardLine(set)).toMatch(/^Circle can block one wallet · checked \d\d:\d\d$/);
    expect(freezeCardLine(failed)).toBe("Tap to read it live from the chain");
  });
  it("never says nobody can freeze it", () => {
    const all = [freezeCardLine(null), freezeReadLine(null)].join(" ").toLowerCase();
    expect(all).not.toMatch(/nobody can freeze|low risk/);
  });
});

describe("Seeker test fixes (11 Dec 2026)", () => {
  it("walletOnlyLine: wallet dollars before the first deposit are named as wallet money, not saving", () => {
    // 13 Dec 2026: the goal counts only the savings fund, so the line names the wallet amount itself.
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, walletUsd: 0.5 })).toBe("$0.50 is in your wallet, not in your plan yet. Your first deposit puts it to work.");
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: "2026-12-11", walletUsd: 0.5 })).toBe("$0.50 more is in your wallet, not in your plan yet.");
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, walletUsd: 0 })).toBeNull();
    expect(walletOnlyLine({ savedUsd: null, firstDepositDay: null })).toBeNull();
  });

  it("the Goal tab has no summary paragraph under the card: the card's Plan and Next deposit rows say it once", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const home = readFileSync(join(__dirname, "..", "app/(tabs)/index.tsx"), "utf8");
    expect(home).not.toMatch(/dreamLine\(|PAST_RATES_LABEL|exampleLine\(/);
    const card = readFileSync(join(__dirname, "..", "components/kobby/goal-card.tsx"), "utf8");
    expect(card.match(/t\.copy\.plan\.profiles\.footer\}/g)?.length).toBe(1);
    expect(card).toMatch(/walletOnlyLine\(\{ savedUsd: saved, firstDepositDay: state\.firstDepositDay, vaultUsd: progress\.vaultUsd, walletUsd: progress\.walletUsd \}, t\)/);
  });
});
