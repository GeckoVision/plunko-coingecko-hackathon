import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { KORA_SOL_REFUSED, relayFeePayer, relayReady, relaySign, type RelayDeps } from "../server/services/relay";

const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const kora = Keypair.generate();
const saver = Keypair.generate().publicKey;
const stranger = Keypair.generate().publicKey;
const env = { KORA_RPC_URL: "https://kora.example", KORA_API_KEY: "k", CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "s" };
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";

function memo(payer: PublicKey, signer: PublicKey): string {
  const tx = new Transaction({ feePayer: payer, recentBlockhash: BLOCKHASH }).add(
    new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from("plunko") }),
  );
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

/** Kora signs the bytes it is given, as the real one does (without the Lighthouse instruction). */
function deps(overrides: Partial<RelayDeps> = {}): RelayDeps & { calls: [string, Record<string, unknown>][] } {
  const calls: [string, Record<string, unknown>][] = [];
  return {
    calls,
    env,
    validateAccessToken: async (token) => {
      if (token !== "good-token-for-the-saver") throw new Error("invalid");
      return { solanaAccounts: [saver.toBase58()] };
    },
    kora: async (method, params) => {
      calls.push([method, params]);
      if (method === "getPayerSigner") return { signer_address: kora.publicKey.toBase58() };
      const tx = Transaction.from(Buffer.from(String(params.transaction), "base64"));
      tx.partialSign(kora);
      return { signed_transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
    },
    ...overrides,
  };
}

describe("fee relay", () => {
  it("is off until every variable is set", () => {
    expect(relayReady({})).toBe(false);
    expect(relayReady({ ...env, CDP_API_KEY_SECRET: " " })).toBe(false);
    expect(relayReady(env)).toBe(true);
  });

  it("names Kora's fee payer", async () => {
    expect(await relayFeePayer(deps())).toBe(kora.publicKey.toBase58());
  });

  it("has Kora sign a saver's transaction, counting it against the saver", async () => {
    const d = deps();
    const out = await relaySign({ transaction: memo(kora.publicKey, saver), accessToken: "good-token-for-the-saver" }, d);
    const signed = Transaction.from(Buffer.from(out.transaction, "base64"));
    expect(signed.feePayer?.equals(kora.publicKey)).toBe(true);
    expect(signed.signatures.find((s) => s.publicKey.equals(kora.publicKey))?.signature).not.toBeNull();
    const sign = d.calls.find(([method]) => method === "signTransaction");
    expect(sign?.[1]).toMatchObject({ signer_key: kora.publicKey.toBase58(), user_id: saver.toBase58() });
  });

  it("refuses a caller CDP does not vouch for, before Kora signs anything", async () => {
    const d = deps();
    await expect(relaySign({ transaction: memo(kora.publicKey, saver), accessToken: "stolen-or-expired-token" }, d)).rejects.toThrow(/sign-in has expired/);
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(false);
  });

  it("refuses a transaction another wallet signs, even with a valid token", async () => {
    const d = deps();
    await expect(relaySign({ transaction: memo(kora.publicKey, stranger), accessToken: "good-token-for-the-saver" }, d)).rejects.toThrow(/your Plunko wallet/);
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(false);
  });

  it("refuses a transaction whose fee payer is not Kora", async () => {
    const d = deps();
    await expect(relaySign({ transaction: memo(saver, saver), accessToken: "good-token-for-the-saver" }, d)).rejects.toThrow(/pay its fee/);
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(false);
  });

  it("refuses bytes Kora changed to a different payer", async () => {
    const d = deps({
      kora: async (method) => (method === "getPayerSigner" ? { signer_address: kora.publicKey.toBase58() } : { signed_transaction: memo(stranger, saver) }),
    });
    await expect(relaySign({ transaction: memo(kora.publicKey, saver), accessToken: "good-token-for-the-saver" }, d)).rejects.toThrow(/different transaction/);
  });

  it("refuses unreadable or oversized bytes", async () => {
    await expect(relaySign({ transaction: "bm90IGEgdHJhbnNhY3Rpb24=", accessToken: "good-token-for-the-saver" }, deps())).rejects.toThrow(/couldn't be read/);
    await expect(relaySign({ transaction: Buffer.alloc(1300).toString("base64"), accessToken: "good-token-for-the-saver" }, deps())).rejects.toThrow(/too large/);
  });

  it("does nothing while switched off", async () => {
    await expect(relaySign({ transaction: memo(kora.publicKey, saver), accessToken: "good-token-for-the-saver" }, deps({ env: {} }))).rejects.toThrow(/isn't switched on/);
  });
});

describe("fee relay: SOL out of the sign-in wallet", () => {
  const solSend = (from: PublicKey, to: PublicKey, extra: TransactionInstruction[] = []) =>
    new Transaction({ feePayer: kora.publicKey, recentBlockhash: BLOCKHASH })
      .add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: 1_000_000 }), ...extra)
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");

  it("signs a System transfer from the saver: Kora pays only the fee", async () => {
    const d = deps();
    const out = await relaySign({ transaction: solSend(saver, stranger), accessToken: "good-token-for-the-saver" }, d);
    expect(out.feePayer).toBe(kora.publicKey.toBase58());
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(true);
  });

  it("refuses a System transfer out of Kora's own account, before Kora signs", async () => {
    const d = deps();
    const drain = SystemProgram.transfer({ fromPubkey: kora.publicKey, toPubkey: saver, lamports: 1_000_000 });
    await expect(relaySign({ transaction: solSend(saver, stranger, [drain]), accessToken: "good-token-for-the-saver" }, d)).rejects.toThrow(KORA_SOL_REFUSED);
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(false);
  });

  it("refuses assigning Kora's account to another program", async () => {
    const d = deps();
    const assign = SystemProgram.assign({ accountPubkey: kora.publicKey, programId: MEMO });
    await expect(relaySign({ transaction: solSend(saver, stranger, [assign]), accessToken: "good-token-for-the-saver" }, d)).rejects.toThrow(KORA_SOL_REFUSED);
    expect(d.calls.some(([method]) => method === "signTransaction")).toBe(false);
  });
});
