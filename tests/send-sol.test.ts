import { Keypair } from "@solana/web3.js";
import { getBase64Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { SYSTEM_PROGRAM } from "../shared/send";
import {
  RENT_EXEMPT_LAMPORTS,
  SOL_DUST_LEFT,
  SOL_NEW_WALLET,
  SOL_SHORT,
  buildSolSendInstructions,
  checkSolSendMessage,
  formatSol,
  solLamports,
  solSendProblem,
} from "../shared/send-sol";

const owner = Keypair.generate().publicKey.toBase58();
const recipient = Keypair.generate().publicKey.toBase58();
const other = Keypair.generate().publicKey.toBase58();
const toB64 = getBase64Decoder();

describe("SOL amounts", () => {
  it("reads SOL with up to 9 decimals and refuses zero or junk", () => {
    expect(solLamports("0.5")).toBe(500_000_000n);
    expect(solLamports("0,000000001")).toBe(1n);
    expect(solLamports("0")).toBeNull();
    expect(solLamports("1.0000000001")).toBeNull();
    expect(solLamports("abc")).toBeNull();
  });

  it("formats lamports as SOL", () => {
    expect(formatSol(RENT_EXEMPT_LAMPORTS)).toBe("0.00089088");
    expect(formatSol(2_000_000_000n)).toBe("2.0");
  });
});

describe("what Solana would refuse", () => {
  const balance = 10_000_000n;
  it("lets the whole balance go (Kora pays the fee)", () => {
    expect(solSendProblem({ balance, lamports: balance, recipientExists: true })).toBeNull();
  });
  it("refuses more than the wallet holds", () => {
    expect(solSendProblem({ balance, lamports: balance + 1n, recipientExists: true })).toBe(SOL_SHORT);
  });
  it("refuses leaving a balance Solana won't keep", () => {
    expect(solSendProblem({ balance, lamports: balance - 1n, recipientExists: true })).toBe(SOL_DUST_LEFT);
    expect(solSendProblem({ balance, lamports: balance - RENT_EXEMPT_LAMPORTS, recipientExists: true })).toBeNull();
  });
  it("refuses opening a new wallet with less than the minimum", () => {
    expect(solSendProblem({ balance, lamports: RENT_EXEMPT_LAMPORTS - 1n, recipientExists: false })).toBe(SOL_NEW_WALLET);
    expect(solSendProblem({ balance, lamports: RENT_EXEMPT_LAMPORTS, recipientExists: false })).toBeNull();
    expect(solSendProblem({ balance, lamports: 1_000n, recipientExists: true })).toBeNull();
  });
});

describe("the SOL send and its guard", () => {
  const request = { owner, recipient, lamports: 1_500_000n };
  it("builds one System transfer from the saver", () => {
    const [transfer, ...rest] = buildSolSendInstructions(request);
    expect(rest).toHaveLength(0);
    expect(transfer.programId).toBe(SYSTEM_PROGRAM);
    expect(transfer.keys.map((key) => key.pubkey)).toEqual([owner, recipient]);
    expect(transfer.keys[0].isSigner).toBe(true);
  });
  it("refuses sending to yourself", () => {
    expect(() => buildSolSendInstructions({ ...request, recipient: owner })).toThrow(/your own wallet/);
  });
  it("passes exactly that transfer and refuses a changed amount, recipient or an extra instruction", () => {
    const built = buildSolSendInstructions(request);
    expect(checkSolSendMessage(request, [built])).toEqual({ ok: true });
    const other10 = buildSolSendInstructions({ ...request, lamports: 10_000_000n });
    expect(checkSolSendMessage(request, [other10])).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/amount/),
    });
    const elsewhere = buildSolSendInstructions({ ...request, recipient: other });
    expect(checkSolSendMessage(request, [elsewhere])).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/account/),
    });
    expect(checkSolSendMessage(request, [[...built, built[0]]])).toMatchObject({ ok: false });
    expect(checkSolSendMessage(request, [[{ ...built[0], data: toB64.decode(new Uint8Array([3])) }]])).toMatchObject({
      ok: false,
    });
  });
});

describe("Receive's network warning", () => {
  it("names both tokens that can leave the wallet, and the loss", async () => {
    const { RECEIVE_WARNING_BODY, RECEIVE_WARNING_TITLE } = await import("../shared/send");
    expect(RECEIVE_WARNING_TITLE).toBe("Send only USDC or SOL, on Solana.");
    expect(RECEIVE_WARNING_BODY).toBe("Other tokens or networks can be lost.");
  });
});
