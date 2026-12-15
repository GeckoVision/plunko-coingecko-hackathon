import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  SignedPayloadError,
  WALLET_SESSION_CLOSED,
  WALLET_SIGN_CANCELLED,
  WALLET_SIGN_FAILED,
  commitmentFailureLog,
  commitmentFailureMessage,
  signCommitmentInOneSession,
  type CommitmentWalletSession,
  type OneSessionWallet,
} from "../lib/wallet/commitment-session";
import { CommitmentError, buildCommitmentMessage, commitmentRecord } from "../shared/commitment";

const NONCE = "abcdef0123456789";
const DATE = new Date("2026-12-09T12:00:00.000Z");

function keypair(fill: number) {
  const secret = new Uint8Array(32).fill(fill);
  const publicKey = ed25519.getPublicKey(secret);
  return { secret, address: getBase58Decoder().decode(publicKey), addressBase64: Buffer.from(publicKey).toString("base64") };
}

const authorized = keypair(7);
const stranger = keypair(9);

const build = (address: string) =>
  buildCommitmentMessage({
    goal: "a trip to Lisbon",
    amount: 1500,
    currency: "USD",
    byMonth: "2027-06",
    parts: [{ label: "Steakhouse USDC vault", pct: 100 }],
    address,
    nonce: NONCE,
    date: DATE,
  });

type Shape = "bare" | "appended" | "garbage";

/** A fake wallet: records every session it opens and every call made inside it. */
function fakeWallet(options: { account?: ReturnType<typeof keypair>; signer?: ReturnType<typeof keypair>; shape?: Shape } = {}) {
  const account = options.account ?? authorized;
  const signer = options.signer ?? account;
  const shape = options.shape ?? "bare";
  const sessions: string[][] = [];
  const signedFor: string[][] = [];
  const wallet: OneSessionWallet = {
    async transact<T>(run: (session: CommitmentWalletSession) => Promise<T>): Promise<T> {
      const calls: string[] = [];
      sessions.push(calls);
      return run({
        async authorize() {
          calls.push("authorize");
          return { address: account.address, addressBase64: account.addressBase64 };
        },
        async signMessages({ addresses, payloads }) {
          calls.push("signMessages");
          signedFor.push(addresses);
          return payloads.map((payload) => {
            const signature = ed25519.sign(payload, signer.secret);
            if (shape === "bare") return signature;
            if (shape === "appended") return new Uint8Array([...payload, ...signature]);
            return new Uint8Array(10);
          });
        },
      });
    },
  };
  return { wallet, sessions, signedFor };
}

describe("signCommitmentInOneSession", () => {
  it("opens exactly one wallet session: authorize then sign, in it", async () => {
    const fake = fakeWallet();
    await signCommitmentInOneSession(fake.wallet, build);
    expect(fake.sessions).toEqual([["authorize", "signMessages"]]);
  });

  it("builds the message for the address that session authorized, and signs for that address", async () => {
    const fake = fakeWallet();
    const signed = await signCommitmentInOneSession(fake.wallet, build);
    expect(signed.address).toBe(authorized.address);
    expect(new TextDecoder().decode(signed.message)).toContain(`Wallet: ${authorized.address}`);
    expect(fake.signedFor).toEqual([[authorized.addressBase64]]);
  });

  it("accepts a bare 64-byte signature", async () => {
    const signed = await signCommitmentInOneSession(fakeWallet({ shape: "bare" }).wallet, build);
    expect(signed.signature).toHaveLength(64);
    expect(() => commitmentRecord({ ...signed, nonce: NONCE, at: DATE })).not.toThrow();
  });

  it("accepts a message+64 signed payload", async () => {
    const signed = await signCommitmentInOneSession(fakeWallet({ shape: "appended" }).wallet, build);
    expect(signed.signature).toHaveLength(64);
    expect(() => commitmentRecord({ ...signed, nonce: NONCE, at: DATE })).not.toThrow();
  });

  it("refuses a payload that is not a signature, carrying lengths only", async () => {
    const error = await signCommitmentInOneSession(fakeWallet({ shape: "garbage" }).wallet, build).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignedPayloadError);
    expect((error as SignedPayloadError).signedLength).toBe(10);
    expect((error as SignedPayloadError).messageLength).toBe(new TextEncoder().encode(build(authorized.address)).length);
  });

  it("fails with CommitmentError when a different account signs", async () => {
    const signed = await signCommitmentInOneSession(fakeWallet({ signer: stranger }).wallet, build);
    expect(() => commitmentRecord({ ...signed, nonce: NONCE, at: DATE })).toThrow(CommitmentError);
  });
});

function mwaError(name: string, code: string | number, message = "wallet error") {
  const error = new Error(message) as Error & { code: string | number };
  error.name = name;
  error.code = code;
  return error;
}

describe("commitmentFailureMessage", () => {
  const cases: [string, unknown, string][] = [
    ["Scenario closed while connecting", new Error("Scenario closed while connecting"), WALLET_SESSION_CLOSED],
    ["Failed establishing local association", new Error("Failed establishing local association with wallet"), WALLET_SESSION_CLOSED],
    ["ERROR_SESSION_CLOSED", mwaError("SolanaMobileWalletAdapterError", "ERROR_SESSION_CLOSED"), WALLET_SESSION_CLOSED],
    ["ERROR_SESSION_TIMEOUT", mwaError("SolanaMobileWalletAdapterError", "ERROR_SESSION_TIMEOUT"), WALLET_SESSION_CLOSED],
    ["ERROR_ASSOCIATION_CANCELLED", mwaError("SolanaMobileWalletAdapterError", "ERROR_ASSOCIATION_CANCELLED"), WALLET_SESSION_CLOSED],
    ["ERROR_AUTHORIZATION_FAILED", mwaError("SolanaMobileWalletAdapterError", "ERROR_AUTHORIZATION_FAILED"), WALLET_SESSION_CLOSED],
    ["protocol authorization failed (-1)", mwaError("SolanaMobileWalletAdapterProtocolError", -1), WALLET_SESSION_CLOSED],
    ["user cancelled", new Error("User cancelled"), WALLET_SIGN_CANCELLED],
    ["user declined", new Error("Request declined"), WALLET_SIGN_CANCELLED],
    ["rejected", new Error("User rejected the request"), WALLET_SIGN_CANCELLED],
    ["dismissed", new Error("Sheet dismissed"), WALLET_SIGN_CANCELLED],
    ["closed", new Error("Wallet closed"), WALLET_SIGN_CANCELLED],
    ["not signed (-3)", mwaError("SolanaMobileWalletAdapterProtocolError", -3), WALLET_SIGN_FAILED],
    ["anything else", new Error("boom"), WALLET_SIGN_FAILED],
    ["bad payload", new SignedPayloadError(10, 200), WALLET_SIGN_FAILED],
  ];
  it.each(cases)("%s", (_label, error, expected) => {
    expect(commitmentFailureMessage(error, false)).toBe(expected);
  });

  it("shows a CommitmentError's own message", () => {
    const error = new CommitmentError("The commitment names a different wallet.");
    expect(commitmentFailureMessage(error, true)).toBe("The commitment names a different wallet.");
  });
});

describe("commitmentFailureLog", () => {
  it("names the class, the MWA code and the lengths, and nothing from the message", () => {
    const line = commitmentFailureLog(new SignedPayloadError(10, 200));
    expect(line).toContain('"class":"SignedPayloadError"');
    expect(line).toContain('"signedLength":10');
    expect(line).toContain('"messageLength":200');
    expect(line).not.toContain("not a signature");
  });

  it("keeps the code and drops the wallet's words and any address", () => {
    const line = commitmentFailureLog(mwaError("SolanaMobileWalletAdapterError", "ERROR_SESSION_CLOSED", `Scenario closed for ${authorized.address}`));
    expect(line).toContain('"code":"ERROR_SESSION_CLOSED"');
    expect(line).not.toContain(authorized.address);
    expect(line).not.toContain("Scenario");
  });

  it("drops a code that is not a short constant", () => {
    const line = commitmentFailureLog(mwaError("Error", `leak ${authorized.address}`));
    expect(line).not.toContain(authorized.address);
    expect(line).not.toContain("code");
  });
});
