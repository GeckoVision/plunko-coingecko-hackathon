import { readFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  COMMITMENT_UNAVAILABLE,
  cdpMessageArg,
  commitmentRoute,
  decodeCdpSignature,
  signForRoute,
  signWithCdp,
  type CdpMessageSigner,
} from "../lib/wallet/commitment-route";
import { SignedPayloadError, signCommitmentInOneSession, type OneSessionWallet } from "../lib/wallet/commitment-session";
import {
  COMMITMENT_COPY,
  COMMITMENT_COPY_PLUNKO,
  CommitmentError,
  buildCommitmentMessage,
  commitmentCopy,
  commitmentRecord,
  verifyWalletSignature,
} from "../shared/commitment";

const NONCE = "abcdef0123456789";
const DATE = new Date("2026-12-11T12:00:00.000Z");

function keypair(fill: number) {
  const secret = new Uint8Array(32).fill(fill);
  return { secret, address: getBase58Decoder().decode(ed25519.getPublicKey(secret)) };
}

const saver = keypair(5);
const other = keypair(6);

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

/** A fake CDP: decodes the base64 message, signs it with the key, returns base58 as CDP documents. */
function fakeCdp(secret: Uint8Array, encode: (bytes: Uint8Array) => string = (bytes) => getBase58Decoder().decode(bytes)) {
  const calls: { owner: string; message: string }[] = [];
  const cdp: CdpMessageSigner = {
    async signMessage(owner, message) {
      calls.push({ owner, message });
      return encode(ed25519.sign(new Uint8Array(Buffer.from(message, "base64")), secret));
    },
  };
  return { cdp, calls };
}

/** A fake MWA that counts sessions and fails the test if one opens. */
function countingWallet() {
  const counter = { sessions: 0 };
  const wallet: OneSessionWallet = {
    async transact() {
      counter.sessions += 1;
      throw new Error("MWA must not open for this route");
    },
  };
  return { wallet, counter };
}

describe("commitmentRoute", () => {
  const base = { address: saver.address, cdpReady: true, cdpSignedIn: true, platform: "native" as const };

  it("sends a Plunko (CDP) wallet to the embedded signer, on the phone and on the web", () => {
    expect(commitmentRoute({ ...base, source: "plunko", method: "google" })).toEqual({ kind: "embedded", address: saver.address });
    expect(commitmentRoute({ ...base, source: "plunko", method: "email", platform: "web" })).toEqual({ kind: "embedded", address: saver.address });
  });

  it("sends a wallet app to MWA on the phone and to the browser wallet on the web", () => {
    expect(commitmentRoute({ ...base, source: "wallet-app", method: "wallet" })).toEqual({ kind: "mwa" });
    expect(commitmentRoute({ ...base, source: "wallet-app", method: "wallet", platform: "web" })).toEqual({ kind: "web-wallet" });
  });

  it("lets a connected wallet app win over a Google session, as resolveWallet does", () => {
    expect(commitmentRoute({ ...base, source: "wallet-app", method: "google" })).toEqual({ kind: "mwa" });
  });

  it("keeps the wallet path for a wallet sign-in whose wallet is not connected yet", () => {
    expect(commitmentRoute({ ...base, address: null, source: null, method: "wallet" })).toEqual({ kind: "mwa" });
  });

  it("refuses the preview with a clear line", () => {
    expect(commitmentRoute({ ...base, address: null, source: null, method: "preview" })).toEqual({
      kind: "unavailable",
      reason: COMMITMENT_UNAVAILABLE.preview,
    });
  });

  it("refuses a CDP saver when CDP is not mounted, never falling back to a wallet app", () => {
    expect(commitmentRoute({ ...base, source: "plunko", method: "google", cdpReady: false })).toEqual({
      kind: "unavailable",
      reason: COMMITMENT_UNAVAILABLE.embeddedOff,
    });
    expect(commitmentRoute({ ...base, address: null, source: null, method: "apple" })).toEqual({
      kind: "unavailable",
      reason: COMMITMENT_UNAVAILABLE.embeddedOff,
    });
  });

  it("keeps the wallet path when signed out, so a shared pot link still signs", () => {
    expect(commitmentRoute({ ...base, address: null, source: null, method: null })).toEqual({ kind: "mwa" });
  });
});

describe("CDP signature decoding", () => {
  it("passes the message to CDP as base64 of the exact bytes", () => {
    const bytes = new TextEncoder().encode(build(saver.address));
    expect(Buffer.from(cdpMessageArg(bytes), "base64").equals(Buffer.from(bytes))).toBe(true);
  });

  it("decodes a base58 signature (what CDP documents) that verifies with the existing verifier", () => {
    const messageBytes = new TextEncoder().encode(build(saver.address));
    const encoded = getBase58Decoder().decode(ed25519.sign(messageBytes, saver.secret));
    const signature = decodeCdpSignature(encoded, messageBytes.length);
    expect(signature.length).toBe(64);
    expect(() => verifyWalletSignature({ messageBytes, signature, address: saver.address })).not.toThrow();
  });

  it("decodes a base64 signature too", () => {
    const messageBytes = new TextEncoder().encode(build(saver.address));
    const encoded = Buffer.from(ed25519.sign(messageBytes, saver.secret)).toString("base64");
    expect(() => verifyWalletSignature({ messageBytes, signature: decodeCdpSignature(encoded, messageBytes.length), address: saver.address })).not.toThrow();
  });

  it("refuses something that is not 64 bytes", () => {
    expect(() => decodeCdpSignature("abc", 10)).toThrow(SignedPayloadError);
    expect(() => decodeCdpSignature("not a signature!", 10)).toThrow(SignedPayloadError);
  });
});

describe("signing by route", () => {
  it("a CDP saver's commitment is signed by CDP and passes commitmentRecord", async () => {
    const { cdp, calls } = fakeCdp(saver.secret);
    const signed = await signWithCdp(cdp, saver.address, build);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.owner).toBe(saver.address);
    const record = commitmentRecord({ ...signed, nonce: NONCE, at: DATE });
    expect(record.address).toBe(saver.address);
  });

  it("a CDP saver's signing never opens the Mobile Wallet Adapter", async () => {
    const { cdp } = fakeCdp(saver.secret);
    const { wallet, counter } = countingWallet();
    const route = commitmentRoute({ source: "plunko", address: saver.address, method: "google", cdpReady: true, cdpSignedIn: true, platform: "native" });
    await signForRoute(route, { cdp, walletSign: (text) => signCommitmentInOneSession(wallet, text) }, build);
    expect(counter.sessions).toBe(0);
  });

  it("refuses a CDP signature from a different key before anything keeps it", async () => {
    const { cdp } = fakeCdp(other.secret);
    await expect(signWithCdp(cdp, saver.address, build)).rejects.toBeInstanceOf(CommitmentError);
  });

  it("a wallet-app saver goes through the wallet session, not CDP", async () => {
    const { cdp, calls } = fakeCdp(saver.secret);
    const { wallet, counter } = countingWallet();
    const route = commitmentRoute({ source: "wallet-app", address: saver.address, method: "wallet", cdpReady: true, cdpSignedIn: true, platform: "native" });
    await expect(signForRoute(route, { cdp, walletSign: (text) => signCommitmentInOneSession(wallet, text) }, build)).rejects.toThrow(/MWA/);
    expect(counter.sessions).toBe(1);
    expect(calls).toHaveLength(0);
  });

  it("an unavailable route throws its own line and opens nothing", async () => {
    const { cdp, calls } = fakeCdp(saver.secret);
    const { wallet, counter } = countingWallet();
    await expect(
      signForRoute({ kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.preview }, { cdp, walletSign: (text) => signCommitmentInOneSession(wallet, text) }, build),
    ).rejects.toThrow(COMMITMENT_UNAVAILABLE.preview);
    expect(counter.sessions).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

describe("commitment copy", () => {
  it("never names a wallet for a Plunko account", () => {
    const plunko = commitmentCopy("plunko");
    expect(plunko).toBe(COMMITMENT_COPY_PLUNKO);
    for (const line of [plunko.waiting, plunko.signedNote, plunko.copiedLabel]) expect(line).not.toMatch(/wallet/i);
    expect(plunko.signedNote).toContain("Signed by your Plunko account");
    expect(commitmentCopy("wallet")).toBe(COMMITMENT_COPY);
  });

  it("says the Plunko account signed on the done card for a Google or email saver", () => {
    expect(commitmentCopy("plunko").signedMoment).toBe("Signed by your Plunko account. It moved no money. It is your promise to yourself.");
    expect(commitmentCopy("plunko").signedMoment).not.toMatch(/wallet/i);
    expect(commitmentCopy("wallet").signedMoment).toBe("Signed by your own wallet. It moved no money. It is your promise to yourself.");
    // The done card takes its line from the signer's copy, never a fixed wallet line.
    const card = readFileSync("components/kobby/goal-commitment.tsx", "utf8");
    expect(card).toMatch(/\{copy\.signedMoment\}/);
    expect(card).not.toMatch(/commitmentSigned/);
  });
});
