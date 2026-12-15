import { getBase64Encoder } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { moneySummary, perDayLine, todayPerDayLine } from "../shared/money";
import {
  ATA_PROGRAM,
  SendRefusal,
  TOKEN_PROGRAM,
  buildSendInstructions,
  checkSendMessage,
  formatAtomicUsd,
  receiveLink,
  recipientFromText,
  sendAtomic,
  usdcAccountOf,
} from "../shared/send";
import { USDC_MINT } from "../shared/trade";

// Real, public addresses that belong to nobody in particular.
const OWNER = "So11111111111111111111111111111111111111112";
const FRIEND = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";
const request = { owner: OWNER, recipient: FRIEND, atomic: 12_500_000n };

describe("sending USDC", () => {
  it("reads amounts in dollars up to the $50 cap", () => {
    expect(sendAtomic("12.5")).toBe(12_500_000n);
    expect(sendAtomic("12,50")).toBe(12_500_000n);
    expect(sendAtomic("50")).toBe(50_000_000n);
    expect(sendAtomic("50.01")).toBeNull();
    expect(sendAtomic("0")).toBeNull();
    expect(sendAtomic("abc")).toBeNull();
    expect(formatAtomicUsd(12_500_000n)).toBe("$12.50");
  });

  it("reads a pasted address or a Solana Pay link, and nothing else", () => {
    expect(recipientFromText(` ${FRIEND} `)).toBe(FRIEND);
    expect(recipientFromText(`solana:${FRIEND}?amount=5`)).toBe(FRIEND);
    expect(recipientFromText("hello")).toBeNull();
  });

  it("builds exactly: create the friend's USDC account if missing, then a checked transfer", async () => {
    const [create, transfer] = await buildSendInstructions(request);
    expect(create.programId).toBe(ATA_PROGRAM);
    expect(create.keys[1].pubkey).toBe(await usdcAccountOf(FRIEND));
    expect(create.keys[2].pubkey).toBe(FRIEND);
    expect(transfer.programId).toBe(TOKEN_PROGRAM);
    expect(transfer.keys.map((k) => k.pubkey)).toEqual([await usdcAccountOf(OWNER), USDC_MINT, await usdcAccountOf(FRIEND), OWNER]);
    const data = getBase64Encoder().encode(transfer.data);
    expect(data[0]).toBe(12);
    expect(data[9]).toBe(6);
    expect(new DataView(data.buffer, data.byteOffset + 1, 8).getBigUint64(0, true)).toBe(12_500_000n);
  });

  it("refuses itself, an address it can't read, and anything over $50", async () => {
    await expect(buildSendInstructions({ ...request, recipient: OWNER })).rejects.toThrow(SendRefusal);
    await expect(buildSendInstructions({ ...request, recipient: "nope" })).rejects.toThrow(SendRefusal);
    await expect(buildSendInstructions({ ...request, atomic: 50_000_001n })).rejects.toThrow(SendRefusal);
  });

  it("the guard passes the message Plunko built and refuses any change to it", async () => {
    const built = await buildSendInstructions(request);
    expect(await checkSendMessage(request, [built])).toEqual({ ok: true });
    const otherAmount = await buildSendInstructions({ ...request, atomic: 13_000_000n });
    expect((await checkSendMessage(request, [[built[0], otherAmount[1]]])).ok).toBe(false);
    const otherRecipient = await buildSendInstructions({ ...request, recipient: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" });
    expect((await checkSendMessage(request, [otherRecipient])).ok).toBe(false);
    expect((await checkSendMessage(request, [[...built, built[1]]])).ok).toBe(false);
    expect((await checkSendMessage(request, [built, built])).ok).toBe(false);
  });
});

describe("receiving and the money header", () => {
  it("gives a Solana Pay link for USDC to the user's own wallet", () => {
    expect(receiveLink(OWNER)).toBe(`solana:${OWNER}?spl-token=${USDC_MINT}&label=Plunko%20AI`);
    expect(receiveLink(OWNER, 10)).toContain("amount=10&");
  });

  it("adds the wallet and both vaults, prices it in reais, and never invents a part it couldn't read", () => {
    const rates = { ok: true as const, parts: { steady: { todayPct: 4.38, last90dPct: 4.4 }, higher: { todayPct: 7.3, last90dPct: 7 } }, readAt: "", stale: false, source: "Kamino API" as const };
    const all = moneySummary({ usdc: 100, steady: 1000, higher: 0, rates, brlPerUsdc: 5.68 });
    expect(all.totalUsd).toBe(1100);
    expect(all.complete).toBe(true);
    expect(all.totalBrl).toBe(6248);
    expect(perDayLine(all.perDayUsd)).toBe("Earning about $0.12 a day at the last-90-days rate");
    const partial = moneySummary({ usdc: 100, steady: null, higher: 0, rates: null, brlPerUsdc: null });
    expect(partial).toMatchObject({ totalUsd: 100, complete: false, totalBrl: null, perDayUsd: null, todayPerDayUsd: null });
  });

  it("earns per day at the 90-day rate; the noisy 24-hour rate is only a labelled second line (audit, 12 Dec 2026)", () => {
    // Measured 12 Dec 2026: Steady 8.68% over 24 hours against 4.54% over 90 days.
    const rates = { ok: true as const, parts: { steady: { todayPct: 8.68, last90dPct: 4.54 }, higher: { todayPct: 7.3, last90dPct: 7 } }, readAt: "", stale: false, source: "Kamino API" as const };
    const s = moneySummary({ usdc: 0, steady: 1000, higher: 0, rates, brlPerUsdc: null });
    expect(s.perDayUsd).toBeCloseTo((1000 * 4.54) / 100 / 365, 10);
    expect(s.todayPerDayUsd).toBeCloseTo((1000 * 8.68) / 100 / 365, 10);
    expect(perDayLine(s.perDayUsd)).toBe("Earning about $0.12 a day at the last-90-days rate");
    expect(todayPerDayLine(s.todayPerDayUsd)).toBe("At today's rate: about $0.24 a day. It changes every day.");
    expect(todayPerDayLine(null)).toBeNull();
    const header = readFileSync(join(__dirname, "..", "components/kobby/money-header.tsx"), "utf8");
    expect(header).toMatch(/todayPerDayLine\(summary\.todayPerDayUsd, t\)/);
  });
});
