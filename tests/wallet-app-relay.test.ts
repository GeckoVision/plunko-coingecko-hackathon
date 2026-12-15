// Plunko pays the network fee for wallet apps too (founder, 11 Dec 2026): the routing rule, the
// wallet asked to SIGN ONLY a Kora-paid transaction, the fallback to the old self-paid path, the
// guards that still refuse, and the server's wallet-app limits.
import { Keypair, PublicKey, Transaction as LegacyTransaction, TransactionInstruction, SystemProgram } from "@solana/web3.js";
import {
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  decompileTransactionMessage,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
  type SignatureBytes,
  type Transaction,
  type TransactionSendingSigner,
} from "@solana/kit";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { bytesOwnerSigner, mwaOwnerSigner, relayThenSelfPaid, WalletAltered } from "../lib/wallet/owner-sign";
import { LIGHTHOUSE_PROGRAM_ID, type RelaySendDeps } from "../lib/wallet/relay-send";
import { ownerAta } from "../lib/wallet/trade-guard";
import { signAndSendWithTables } from "../lib/wallet/trade-send";
import { canSignOnly } from "../lib/wallet/web-standard";
import {
  KORA_SOL_REFUSED,
  RENT_ALREADY,
  WALLET_APPS_BUDGET,
  WALLET_APPS_OFF,
  WALLET_APPS_RENT_BUDGET,
  WALLET_APPS_TWO_SIGNERS,
  relaySign,
  walletAppsRelayOn,
  type RelayDeps,
  type WalletAppSpend,
} from "../server/services/relay";
import { feeRoute, relayAsk } from "../shared/fee-route";
import type { SerializedInstruction } from "../shared/portfolio";
import { ASSOCIATED_TOKEN_PROGRAM, VAULT_SHARE_MINTS } from "../shared/relay-rent";
import { buildSendInstructions, checkSendMessage, type SendRequest } from "../shared/send";
import { relayPaidFor, signFeeLine, signRelayPaid, solToHold } from "../shared/sign-preview";
import { RELAY_NO_USDC_ACCOUNT, RELAY_UNAVAILABLE, retryPrepareSelfPaid } from "../shared/vault";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const owner = Keypair.generate().publicKey.toBase58();
const kora = Keypair.generate().publicKey.toBase58();
const recipient = Keypair.generate().publicKey.toBase58();
const thief = Keypair.generate().publicKey.toBase58();
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";
const b64 = getBase64Encoder();
const toB64 = getBase64Decoder();
const ON = { enabled: true, feePayer: kora, walletApps: true };

describe("who pays: source x relay", () => {
  it("routes the sign-in wallet to the relay always, a wallet app only while the relay is on for wallet apps", () => {
    expect(feeRoute({ source: "plunko", relay: null })).toBe("relay");
    expect(feeRoute({ source: "plunko", relay: { enabled: false, feePayer: null } })).toBe("relay");
    expect(feeRoute({ source: "wallet-app", relay: ON })).toBe("relay");
    expect(feeRoute({ source: "wallet-app", relay: { ...ON, walletApps: false } })).toBe("self-paid");
    expect(feeRoute({ source: "wallet-app", relay: { enabled: true, feePayer: kora } })).toBe("self-paid"); // an older server
    expect(feeRoute({ source: "wallet-app", relay: { enabled: false, feePayer: null, walletApps: false } })).toBe("self-paid");
    expect(feeRoute({ source: "wallet-app", relay: undefined })).toBe("self-paid"); // not read yet
    expect(feeRoute({ source: "wallet-app", relay: ON, canSignOnly: false })).toBe("self-paid");
    expect(feeRoute({ source: null, relay: ON })).toBe("self-paid");
    expect(relayAsk("wallet-app", ON)).toBe(true);
    expect(relayAsk("wallet-app", null)).toBe(false);
  });

  it("Sign says Plunko pays and asks for no SOL for a wallet app's deposits while the relay is on, and keeps the SOL line for a swap", () => {
    expect(relayPaidFor("wallet-app", ON)).toBe(true);
    expect(relayPaidFor("wallet-app")).toBe(false);
    const paid = signRelayPaid({ source: "wallet-app", relay: ON, stepKinds: ["vault-deposit", "keep"] });
    expect(paid).toBe(true);
    expect(signFeeLine({ relayPaid: paid, sol: 0.004289 }).line).toBe("Network fee: under 1 cent, Plunko pays it.");
    expect(solToHold({ relayPaid: paid, sol: 0.004289 })).toBe(0);
    expect(signRelayPaid({ source: "wallet-app", relay: ON, stepKinds: ["vault-deposit", "swap-jitosol"] })).toBe(false);
    expect(signRelayPaid({ source: "wallet-app", relay: { ...ON, walletApps: false }, stepKinds: ["vault-deposit"] })).toBe(false);
    expect(signRelayPaid({ source: "plunko", relay: null, stepKinds: ["vault-deposit", "swap-jitosol"] })).toBe(true);
  });

  it("asks the server again with the wallet paying when a wallet app's relay prepare can't be done; never for the sign-in wallet", () => {
    expect(retryPrepareSelfPaid("wallet-app", { ok: false, reason: RELAY_NO_USDC_ACCOUNT })).toBe(true);
    expect(retryPrepareSelfPaid("wallet-app", { ok: false, reason: RELAY_UNAVAILABLE })).toBe(true);
    expect(retryPrepareSelfPaid("plunko", { ok: false, reason: RELAY_NO_USDC_ACCOUNT })).toBe(false);
    expect(retryPrepareSelfPaid("wallet-app", { ok: false, reason: "Vault deposits are switched off." })).toBe(false);
    expect(retryPrepareSelfPaid("wallet-app", { ok: true, reason: null })).toBe(false);
  });

  it("the screens ask for the relay on deposit, withdraw and USDC send only", () => {
    expect(read("lib/wallet/use-trade-review.ts").match(/feeRelay: true/g)?.length).toBe(1); // the vault review, not trades
    expect(read("app/money/send.tsx").match(/feeRelay: true/g)?.length).toBe(1); // USDC, not the sign-in wallet's SOL
    expect(read("app/plan/sign.tsx")).toMatch(/prepare\.mutate\(relayAsk\(wallet\.source, relayConfig\.data\) \? \{ \.\.\.built\.input, relay: true \} : built\.input\)/);
    expect(read("lib/wallet/use-vault-withdraw.ts")).toMatch(/relayAsk\(wallet\.source, relayConfig\.data\)/);
    for (const provider of ["lib/wallet/wallet-provider.native.tsx", "lib/wallet/wallet-provider.tsx"]) {
      const text = read(provider);
      expect(text).toMatch(/relayThenSelfPaid\(/);
      expect(text).toMatch(/walletApp: true/);
    }
    expect(read("lib/wallet/wallet-provider.native.tsx")).toMatch(/mwaOwnerSigner\(\(transaction\) => wallet\.signTransactions\(transaction\), owner\)/);
  });
});

// ---------------------------------------------------------------- the phone path, with fakes

function setSignature(wire: string, who: string, fill: number): string {
  const tx = getTransactionDecoder().decode(b64.encode(wire));
  return toB64.decode(getTransactionEncoder().encode({ ...tx, signatures: { ...tx.signatures, [who]: new Uint8Array(64).fill(fill) as SignatureBytes } }));
}

/** Kora signs what it is given and appends its Lighthouse assertion, as the real one does. */
function koraReply(wire: string): string {
  const tx = getTransactionDecoder().decode(b64.encode(wire));
  const decompiled = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(tx.messageBytes));
  const lighthouse: Instruction = { programAddress: address(LIGHTHOUSE_PROGRAM_ID), accounts: [{ address: address(kora), role: 0 }], data: new Uint8Array([1]) };
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => appendTransactionMessageInstructions([...(decompiled.instructions as readonly Instruction[]), lighthouse], m),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(kora)), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(BLOCKHASH), lastValidBlockHeight: 100n }, m),
  );
  return setSignature(toB64.decode(getTransactionEncoder().encode(compileTransaction(message))), kora, 7);
}

/** A fake Mobile Wallet Adapter wallet: it can sign, and it can sign-and-send. Both are recorded. */
function fakeMwa(mode: "sign" | "decline" | "alter" = "sign") {
  const signed: Transaction[] = [];
  const sentByWallet: unknown[] = [];
  return {
    signed,
    sentByWallet,
    signTransactions: async (transaction: Transaction): Promise<Transaction> => {
      signed.push(transaction);
      if (mode === "decline") throw new Error("User declined the request");
      // A wallet keeps Kora's signature and adds the saver's (some return only their own).
      const own = { [owner]: new Uint8Array(64).fill(9) as SignatureBytes };
      if (mode === "alter") return { messageBytes: new Uint8Array([...transaction.messageBytes].reverse()) as never, signatures: own as never };
      return { ...transaction, signatures: { ...own } as never };
    },
    /** The old path's MWA signer: the wallet signs AND sends. */
    sendingSigner: (): TransactionSendingSigner => ({
      address: address(owner),
      signAndSendTransactions: async (transactions) => {
        sentByWallet.push(...transactions);
        return transactions.map(() => new Uint8Array(64).fill(3) as SignatureBytes);
      },
    }),
  };
}

const request: SendRequest = { owner, recipient, atomic: 1_000_000n };
const sendCheck = (wanted: SendRequest) => ({ check: async (compiled: { groups: SerializedInstruction[][] }) => checkSendMessage(wanted, compiled.groups) });
const latest = async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 100n });

function relayDeps(wallet: ReturnType<typeof fakeMwa>, overrides: Partial<RelaySendDeps> = {}) {
  const asked: string[] = [];
  const sent: string[] = [];
  const deps: RelaySendDeps = {
    owner,
    relayFeePayer: async () => kora,
    relaySign: async (wire) => {
      asked.push(wire);
      return koraReply(wire);
    },
    signAsOwner: mwaOwnerSigner(wallet.signTransactions, owner),
    sendWire: async (wire) => {
      sent.push(wire);
    },
    getLatestBlockhash: latest,
    fetchTables: async () => ({}),
    ...overrides,
  };
  return { deps, asked, sent };
}

function selfPaidWith(wallet: ReturnType<typeof fakeMwa>, groups: { instructions: SerializedInstruction[]; addressLookupTableAddresses: string[] }[], wanted: SendRequest) {
  let called = 0;
  return {
    get called() {
      return called;
    },
    run: () => {
      called += 1;
      return signAndSendWithTables(groups, { feePayer: wallet.sendingSigner(), getLatestBlockhash: latest, fetchTables: async () => ({}), ...sendCheck(wanted) });
    },
  };
}

describe("a wallet app on the relay: the wallet signs only, Kora pays", () => {
  it("asks the wallet to SIGN (never sign-and-send) a transaction whose fee payer is Kora, then Plunko sends it", async () => {
    const wallet = fakeMwa();
    const groups = [{ instructions: await buildSendInstructions(request), addressLookupTableAddresses: [] }];
    const { deps, asked, sent } = relayDeps(wallet);
    const fallback = selfPaidWith(wallet, groups, request);
    const [result] = await relayThenSelfPaid(groups, deps, sendCheck(request), fallback.run);

    expect(asked).toHaveLength(1);
    expect(wallet.signed).toHaveLength(1);
    expect(wallet.sentByWallet).toHaveLength(0);
    expect(fallback.called).toBe(0);
    const message = getCompiledTransactionMessageDecoder().decode(wallet.signed[0].messageBytes);
    expect(message.staticAccounts.slice(0, 2).map(String)).toEqual([kora, owner]);
    expect(message.header.numSignerAccounts).toBe(2);
    // Kora signed before the wallet was asked; the wallet's copy keeps it.
    expect(wallet.signed[0].signatures[address(kora)]).toBeTruthy();
    const landed = getTransactionDecoder().decode(b64.encode(sent[0]));
    expect(landed.signatures[address(kora)]).toEqual(new Uint8Array(64).fill(7));
    expect(landed.signatures[address(owner)]).toEqual(new Uint8Array(64).fill(9));
    expect(result.expected.numSigners).toBe(2);
  });

  it("the send guard still refuses a transaction that pays anyone but the recipient, on the relay and on the fallback", async () => {
    const wallet = fakeMwa();
    const toThief = [{ instructions: await buildSendInstructions({ ...request, recipient: thief }), addressLookupTableAddresses: [] }];
    const { deps, asked, sent } = relayDeps(wallet);
    const fallback = selfPaidWith(wallet, toThief, request);
    await expect(relayThenSelfPaid(toThief, deps, sendCheck(request), fallback.run)).rejects.toThrow();
    expect(asked).toHaveLength(0); // refused before Kora saw it
    expect(fallback.called).toBe(1); // the old path ran its own guard and refused too
    expect(wallet.signed).toHaveLength(0);
    expect(wallet.sentByWallet).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("refuses an instruction that names Kora anywhere but the fee slot, before Kora or the wallet is asked", async () => {
    const wallet = fakeMwa();
    const fromKora = [{ instructions: await buildSendInstructions({ ...request, owner: kora }), addressLookupTableAddresses: [] }];
    const { deps, asked } = relayDeps(wallet);
    await expect(relayThenSelfPaid(fromKora, deps, sendCheck({ ...request, owner: kora }), async () => [])).resolves.toEqual([]);
    expect(asked).toHaveLength(0);
    expect(wallet.signed).toHaveLength(0);
  });
});

describe("the fallback to the wallet paying its own fee", () => {
  async function run(wallet: ReturnType<typeof fakeMwa>, overrides: Partial<RelaySendDeps> = {}) {
    const groups = [{ instructions: await buildSendInstructions(request), addressLookupTableAddresses: [] }];
    const { deps, sent } = relayDeps(wallet, overrides);
    const fallback = selfPaidWith(wallet, groups, request);
    const outcome = await relayThenSelfPaid(groups, deps, sendCheck(request), fallback.run).then(
      () => "ok",
      (error: Error) => error.message,
    );
    return { outcome, fallback: fallback.called, relaySent: sent.length, walletSent: wallet.sentByWallet.length };
  }

  it("falls back when the relay is off or the server refuses, before the wallet is asked", async () => {
    expect(await run(fakeMwa(), { relayFeePayer: async () => null })).toEqual({ outcome: "ok", fallback: 1, relaySent: 0, walletSent: 1 });
    expect(await run(fakeMwa(), { relaySign: async () => Promise.reject(new Error(RENT_ALREADY)) })).toEqual({ outcome: "ok", fallback: 1, relaySent: 0, walletSent: 1 });
  });

  it("falls back when the wallet changed the message (it cannot land), never when the user declined", async () => {
    expect(await run(fakeMwa("alter"))).toEqual({ outcome: "ok", fallback: 1, relaySent: 0, walletSent: 1 });
    const declined = await run(fakeMwa("decline"));
    expect(declined).toMatchObject({ fallback: 0, relaySent: 0, walletSent: 0 });
    expect(declined.outcome).toMatch(/declined/);
  });

  it("never falls back once sending started: a second transaction could pay twice", async () => {
    const result = await run(fakeMwa(), { sendWire: async () => Promise.reject(new Error("RPC timeout")) });
    expect(result).toEqual({ outcome: "RPC timeout", fallback: 0, relaySent: 0, walletSent: 0 });
  });
});

describe("Wallet Standard: solana:signTransaction", () => {
  it("knows a wallet that can sign without sending, and takes only the saver's signature from its bytes", async () => {
    expect(canSignOnly({ features: { "solana:signTransaction": {} } } as never)).toBe(true);
    expect(canSignOnly({ features: { "solana:signAndSendTransaction": {} } } as never)).toBe(false);
    const groups = [{ instructions: await buildSendInstructions(request), addressLookupTableAddresses: [] }];
    const asked: Uint8Array[] = [];
    const wallet = fakeMwa();
    const signBytes = async (bytes: Uint8Array) => {
      asked.push(bytes);
      const tx = getTransactionDecoder().decode(bytes);
      // A wallet that drops Kora's signature: Plunko keeps the one Kora gave.
      return new Uint8Array(getTransactionEncoder().encode({ ...tx, signatures: { [kora]: null, [owner]: new Uint8Array(64).fill(9) as SignatureBytes } as never }));
    };
    const { deps, sent } = relayDeps(wallet, { signAsOwner: bytesOwnerSigner(signBytes, owner) });
    const fellBack: string[] = [];
    await relayThenSelfPaid(groups, deps, sendCheck(request), async () => (fellBack.push("self-paid"), []));
    expect(fellBack).toEqual([]);
    expect(asked).toHaveLength(1);
    expect(getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(asked[0]).messageBytes).staticAccounts[0]).toBe(kora);
    expect(getTransactionDecoder().decode(b64.encode(sent[0])).signatures[address(kora)]).toEqual(new Uint8Array(64).fill(7));
  });

  it("refuses bytes that don't decode as a changed transaction", async () => {
    const signer = bytesOwnerSigner(async () => new Uint8Array([1, 2, 3]), owner);
    const wire = koraReply(toB64.decode(getTransactionEncoder().encode(compileTransaction(pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(kora)), m),
      (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(BLOCKHASH), lastValidBlockHeight: 100n }, m),
    )))));
    await expect(signer(wire)).rejects.toBeInstanceOf(WalletAltered);
  });
});

// ---------------------------------------------------------------- the server route

const koraKey = Keypair.generate();
const saver = Keypair.generate().publicKey;
const env = { KORA_RPC_URL: "https://kora.example", KORA_API_KEY: "k", CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "s" };
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const SHARES = VAULT_SHARE_MINTS[0];

function budget(caps: Record<WalletAppSpend, number> = { sign: 5, rent: 5 }) {
  const taken: WalletAppSpend[] = [];
  return {
    taken,
    take: async (kind: WalletAppSpend) => {
      taken.push(kind);
      return taken.filter((entry) => entry === kind).length <= caps[kind];
    },
  };
}

function ledger() {
  const paid = new Set<string>();
  return {
    reserve: async (who: string) => (paid.has(who) ? false : (paid.add(who), true)),
    release: async (who: string) => void paid.delete(who),
    refresh: async (who: string) => void paid.add(who),
  };
}

function serverDeps(overrides: Partial<RelayDeps> = {}): RelayDeps & { signed: () => number } {
  let signed = 0;
  return {
    env,
    validateAccessToken: async () => {
      throw new Error("a wallet app carries no CDP token");
    },
    kora: async (method, params) => {
      if (method === "getPayerSigner") return { signer_address: koraKey.publicKey.toBase58() };
      signed += 1;
      const tx = LegacyTransaction.from(Buffer.from(String(params.transaction), "base64"));
      tx.partialSign(koraKey);
      return { signed_transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
    },
    walletAppBudget: budget(),
    rentLedger: ledger(),
    signed: () => signed,
    ...overrides,
  };
}

function legacyWire(...instructions: TransactionInstruction[]): string {
  return new LegacyTransaction({ feePayer: koraKey.publicKey, recentBlockhash: BLOCKHASH })
    .add(...instructions)
    .serialize({ requireAllSignatures: false, verifySignatures: false })
    .toString("base64");
}

const saverStep = (signer = saver) => new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from("deposit") });

async function shareCreate(payer: PublicKey): Promise<TransactionInstruction> {
  return new TransactionInstruction({
    programId: new PublicKey(ASSOCIATED_TOKEN_PROGRAM),
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: new PublicKey(await ownerAta(saver.toBase58(), SHARES)), isSigner: false, isWritable: true },
      { pubkey: saver, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(SHARES), isSigner: false, isWritable: false },
      { pubkey: new PublicKey("11111111111111111111111111111111"), isSigner: false, isWritable: false },
      { pubkey: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

describe("the relay route for a wallet app (no CDP token)", () => {
  it("is on with the relay, off when RELAY_WALLET_APPS=off", () => {
    expect(walletAppsRelayOn(env)).toBe(true);
    expect(walletAppsRelayOn({ ...env, RELAY_WALLET_APPS: "off" })).toBe(false);
    expect(walletAppsRelayOn({})).toBe(false);
  });

  it("has Kora sign a two-signer transaction, counting it against the saver and the daily budget", async () => {
    const d = serverDeps();
    const out = await relaySign({ transaction: legacyWire(saverStep()), walletApp: true }, d);
    expect(out.feePayer).toBe(koraKey.publicKey.toBase58());
    expect(d.signed()).toBe(1);
    expect((d.walletAppBudget as ReturnType<typeof budget>).taken).toEqual(["sign"]);
  });

  it("refuses without the switch or without the budget store, before Kora signs (fail closed)", async () => {
    const off = serverDeps({ env: { ...env, RELAY_WALLET_APPS: "off" } });
    await expect(relaySign({ transaction: legacyWire(saverStep()), walletApp: true }, off)).rejects.toThrow(WALLET_APPS_OFF);
    const noStore = serverDeps({ walletAppBudget: undefined });
    await expect(relaySign({ transaction: legacyWire(saverStep()), walletApp: true }, noStore)).rejects.toThrow(WALLET_APPS_OFF);
    expect(off.signed() + noStore.signed()).toBe(0);
  });

  it("refuses a transaction with a second signer besides the saver: no token names the saver, so the bytes must", async () => {
    const d = serverDeps();
    const other = Keypair.generate().publicKey;
    await expect(relaySign({ transaction: legacyWire(saverStep(), saverStep(other)), walletApp: true }, d)).rejects.toThrow(WALLET_APPS_TWO_SIGNERS);
    expect(d.signed()).toBe(0);
  });

  it("stops at the daily cap", async () => {
    const d = serverDeps({ walletAppBudget: budget({ sign: 1, rent: 5 }) });
    await relaySign({ transaction: legacyWire(saverStep()), walletApp: true }, d);
    await expect(relaySign({ transaction: legacyWire(saverStep()), walletApp: true }, d)).rejects.toThrow(WALLET_APPS_BUDGET);
    expect(d.signed()).toBe(1);
  });

  it("pays the share account once per saver, within the daily rent budget, and never sends Kora's SOL", async () => {
    const d = serverDeps();
    await relaySign({ transaction: legacyWire(await shareCreate(koraKey.publicKey), saverStep()), walletApp: true }, d);
    await expect(relaySign({ transaction: legacyWire(await shareCreate(koraKey.publicKey), saverStep()), walletApp: true }, d)).rejects.toThrow(RENT_ALREADY);
    const tight = serverDeps({ walletAppBudget: budget({ sign: 5, rent: 0 }) });
    await expect(relaySign({ transaction: legacyWire(await shareCreate(koraKey.publicKey), saverStep()), walletApp: true }, tight)).rejects.toThrow(WALLET_APPS_RENT_BUDGET);
    const drain = SystemProgram.transfer({ fromPubkey: koraKey.publicKey, toPubkey: saver, lamports: 1_000_000 });
    await expect(relaySign({ transaction: legacyWire(saverStep(), drain), walletApp: true }, serverDeps())).rejects.toThrow(KORA_SOL_REFUSED);
    expect(tight.signed()).toBe(0);
  });

  it("a repeat deposit (share account exists) spends one sign unit only: no rent unit, no ledger", async () => {
    const reserved: string[] = [];
    const d = serverDeps({
      accountExists: async () => true,
      rentLedger: {
        reserve: async (who) => (reserved.push(who), false),
        release: async () => undefined,
        refresh: async () => undefined,
      },
    });
    await relaySign({ transaction: legacyWire(await shareCreate(koraKey.publicKey), saverStep()), walletApp: true }, d);
    expect((d.walletAppBudget as ReturnType<typeof budget>).taken).toEqual(["sign"]);
    expect(reserved).toEqual([]);
    expect(d.signed()).toBe(1);
  });
});
