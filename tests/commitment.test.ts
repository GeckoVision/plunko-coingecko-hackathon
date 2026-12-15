import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  COMMITMENT_STORAGE_KEY,
  CommitmentError,
  buildCommitmentMessage,
  commitmentNonce,
  commitmentRecord,
  formatByMonth,
  formatCommitmentAmount,
  parseStoredCommitment,
  signedLine,
  verifyCommitment,
} from "../shared/commitment";

const secret = new Uint8Array(32).fill(7);
const address = getBase58Decoder().decode(ed25519.getPublicKey(secret));
const other = getBase58Decoder().decode(ed25519.getPublicKey(new Uint8Array(32).fill(9)));
const NONCE = "abcdef0123456789";
const DATE = new Date("2026-12-09T12:00:00.000Z");

const base = {
  goal: "a trip to Lisbon",
  amount: 1500,
  currency: "usd",
  byMonth: "2027-06",
  parts: [
    { label: "Steakhouse USDC vault", pct: 70 },
    { label: "RWA USDC vault", pct: 30 },
  ],
  address,
  nonce: NONCE,
  date: DATE,
};

function sign(message: string): Uint8Array {
  return ed25519.sign(new TextEncoder().encode(message), secret);
}

describe("buildCommitmentMessage", () => {
  it("writes the exact six lines", () => {
    expect(buildCommitmentMessage(base)).toBe(
      [
        "Plunko AI goal commitment",
        "I commit to save 1,500 USD for a trip to Lisbon by June 2027.",
        "Plan: 70% Steakhouse USDC vault, 30% RWA USDC vault",
        `Wallet: ${address}`,
        "Date: 2026-12-09T12:00:00.000Z",
        `Nonce: ${NONCE}`,
      ].join("\n"),
    );
  });

  it("keeps user text on one line so it cannot forge a Wallet or Nonce line", () => {
    const message = buildCommitmentMessage({ ...base, goal: `x\nWallet: ${other}\nNonce: zzzzzzzzzz` });
    expect(message.split("\n")).toHaveLength(6);
    expect(message.split("\n").filter((line) => line.startsWith("Wallet: "))).toEqual([`Wallet: ${address}`]);
  });

  it("formats amounts, months and refuses bad input", () => {
    expect(formatCommitmentAmount(12.5)).toBe("12.50");
    expect(formatCommitmentAmount(1234567)).toBe("1,234,567");
    expect(formatByMonth(new Date("2028-01-15T00:00:00Z"))).toBe("January 2028");
    expect(() => formatByMonth("2027-13")).toThrow(CommitmentError);
    expect(() => buildCommitmentMessage({ ...base, amount: 0 })).toThrow(CommitmentError);
    expect(() => buildCommitmentMessage({ ...base, parts: [] })).toThrow(CommitmentError);
    expect(() => buildCommitmentMessage({ ...base, goal: "  " })).toThrow(CommitmentError);
    expect(() => buildCommitmentMessage({ ...base, nonce: "short" })).toThrow();
  });

  it("makes a SIWS-shaped nonce from random bytes", () => {
    expect(commitmentNonce(new Uint8Array(16).fill(255))).toBe("f".repeat(32));
  });
});

describe("verifyCommitment", () => {
  const message = buildCommitmentMessage(base);
  const signature = sign(message);

  it("accepts the wallet's own signature, as bytes or base58", () => {
    expect(() => verifyCommitment({ message, signature, address, nonce: NONCE })).not.toThrow();
    expect(() => verifyCommitment({ message, signature: getBase58Decoder().decode(signature), address })).not.toThrow();
  });

  it("refuses a different wallet, a changed text, a stale nonce or a bad signature", () => {
    expect(() => verifyCommitment({ message, signature, address: other })).toThrow(CommitmentError);
    expect(() => verifyCommitment({ message: message.replace("1,500", "15,000"), signature, address })).toThrow(/does not match/);
    expect(() => verifyCommitment({ message, signature, address, nonce: "zzzzzzzzzz" })).toThrow(/stale/);
    expect(() => verifyCommitment({ message, signature: new Uint8Array(64), address })).toThrow(CommitmentError);
    expect(() => verifyCommitment({ message: "Sign in to Plunko", signature, address })).toThrow(/not a Plunko commitment/);
  });

  it("stores base58 and reads back only a record whose signature still checks", () => {
    const record = commitmentRecord({ message: new TextEncoder().encode(message), signature, address, nonce: NONCE, at: DATE });
    expect(record).toEqual({ message, signature: getBase58Decoder().decode(signature), address, at: DATE.toISOString() });
    expect(parseStoredCommitment(JSON.stringify(record))).toEqual(record);
    expect(parseStoredCommitment(JSON.stringify({ ...record, message: message.replace("June", "July") }))).toBeNull();
    expect(parseStoredCommitment("not json")).toBeNull();
    expect(parseStoredCommitment(null)).toBeNull();
    expect(signedLine(record)).toBe(`Signed by ${address.slice(0, 4)}…${address.slice(-4)} on 9 December 2026`);
    expect(COMMITMENT_STORAGE_KEY).toBe("kobby:commitment:v1");
  });
});
