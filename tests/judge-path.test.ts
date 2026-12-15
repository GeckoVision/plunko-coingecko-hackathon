// The judge path with no money (Long Tail, Dec 2026): install, look around, build a goal, connect a
// wallet over the Mobile Wallet Adapter, sign the free goal text, and see "signed" on the goal
// home, with zero USDC and zero SOL. The goal text is a MESSAGE signature, so nothing on this path
// may read a balance, build a transaction or ask for a network fee.
import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { COMMITMENT_UNAVAILABLE, commitmentRoute } from "../lib/wallet/commitment-route";
import { signCommitmentInOneSession, type OneSessionWallet } from "../lib/wallet/commitment-session";
import { buildCommitmentMessage, commitmentRecord, verifyWalletSignature } from "../shared/commitment";

const read = (file: string) => readFileSync(file, "utf8");

/** An empty wallet: it can authorize and sign bytes, and it has no balance and no RPC at all. */
function emptyWallet() {
  const secret = new Uint8Array(32).fill(3);
  const publicKey = ed25519.getPublicKey(secret);
  const address = getBase58Decoder().decode(publicKey);
  const calls: string[] = [];
  const wallet: OneSessionWallet = {
    async transact(run) {
      calls.push("session");
      return run({
        async authorize() {
          calls.push("authorize");
          return { address, addressBase64: Buffer.from(publicKey).toString("base64") };
        },
        async signMessages({ payloads }) {
          calls.push("signMessages");
          return payloads.map((payload) => ed25519.sign(payload, secret));
        },
      });
    },
  };
  return { wallet, address, calls };
}

describe("the goal commitment needs no money", () => {
  it("signs with an empty wallet: one session, authorize then signMessages, a signature the phone checks", async () => {
    const { wallet, address, calls } = emptyWallet();
    const build = (who: string) =>
      buildCommitmentMessage({ goal: "a phone", amount: 600, currency: "USD", byMonth: "2027-06", parts: [{ label: "Steady dollars", pct: 100 }], address: who, nonce: "abcdef0123456789", date: new Date("2026-12-13T12:00:00Z") });
    const signed = await signCommitmentInOneSession(wallet, build);
    expect(calls).toEqual(["session", "authorize", "signMessages"]);
    expect(signed.address).toBe(address);
    expect(() => verifyWalletSignature({ messageBytes: signed.message, signature: signed.signature, address })).not.toThrow();
    expect(commitmentRecord({ ...signed, nonce: "abcdef0123456789", at: new Date("2026-12-13T12:00:00Z") }).address).toBe(address);
  });

  it("routes a preview that connected a wallet app, and a wallet sign-in, to the wallet; a bare preview gets the reason", () => {
    const base = { address: null, cdpReady: false, cdpSignedIn: false, platform: "native" as const };
    expect(commitmentRoute({ ...base, source: "wallet-app", address: "x", method: "preview" })).toEqual({ kind: "mwa" });
    expect(commitmentRoute({ ...base, source: null, method: "wallet" })).toEqual({ kind: "mwa" });
    expect(commitmentRoute({ ...base, source: null, method: "preview" })).toEqual({ kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.preview });
  });

  it("nothing on the commitment path reads a balance, builds a transaction or asks for SOL", () => {
    const files = [
      "lib/wallet/commitment-session.ts",
      "lib/wallet/commitment-route.ts",
      "components/kobby/commitment-signer.native.ts",
      "components/kobby/commitment-signer.ts",
      "components/kobby/goal-commitment.tsx",
      "components/kobby/signed-goal.tsx",
      "lib/data/use-stored-commitment.ts",
    ];
    for (const file of files) {
      const code = read(file);
      expect(code, file).not.toMatch(/readWalletFunds|rpcFunds|useWalletUsdc|getBalance|getLamports|getTokenAccountBalance|phoneRpc|signTransaction|signAndSend|sendTransaction|lamports|needSol|solNeeded/);
    }
  });

  it("the Confirm button is held back only when nothing can sign, never by funds, and the preview is offered a wallet", () => {
    const card = read("components/kobby/goal-commitment.tsx");
    const disabled = [...card.matchAll(/disabled=\{([^}]+)\}/g)].map((m) => m[1].trim());
    expect(disabled.length).toBeGreaterThan(0);
    for (const condition of disabled) expect(condition).toBe("!signer.available");
    expect(card).toMatch(/upgradeHref\(pathname\)/);
    expect(card).toMatch(/judgePath\.connectToSign/);
  });

  it("Sign shows the promise before any deposit step, with no funding gate around it", () => {
    const sign = read("app/plan/sign.tsx");
    const promise = sign.indexOf("<GoalCommitment");
    expect(promise).toBeGreaterThan(0);
    expect(promise).toBeLessThan(sign.indexOf("<VaultDeposit part="));
    // The only condition around the card is that the goal has an amount and a month.
    const before = sign.slice(sign.lastIndexOf("{", promise - 1) - 60, promise);
    expect(before).toMatch(/state\.target !== null && state\.goalBy !== null/);
    expect(before).not.toMatch(/walletUsdc|funds|balance|sol/i);
  });

  it("the goal home shows the signed result, read from the stored signature", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/useStoredCommitment\(\)/);
    expect(home).toMatch(/<SignedGoalLine record=\{commitment\} \/>/);
  });
});
