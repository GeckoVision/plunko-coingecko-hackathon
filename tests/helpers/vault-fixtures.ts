import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { NATIVE_MINT } from "@solana/spl-token";
import { AddressLookupTableAccount, ComputeBudgetProgram, PublicKey, type VersionedTransaction } from "@solana/web3.js";

import type { FetchLike } from "../../server/services/trade-price";
import { JITOSOL_MINT, USDC_MINT } from "../../shared/trade";
import { HIGHER_VAULT, STEADY_VAULT } from "../../shared/vault";
import { ata } from "./trade-builders";
import { ATA_RENT, FEE, Ledger, tokenAccount, wallet, WALLET_LAMPORTS } from "./trade-ledger";

/**
 * Recorded Kamino responses (tests/fixtures/kamino/, captured with curl on 9 Dec 2026): KTX
 * deposit / withdraw for a random wallet that holds nothing, the vault's lookup table, and the
 * vault's metrics, allocations and reserve metrics. Nothing here reaches the network.
 */

const DIR = fileURLToPath(new URL("../fixtures/kamino/", import.meta.url));

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(`${DIR}${name}`, "utf8")) as T;
}

/** The random wallet the KTX fixtures were built for. */
export const KTX_OWNER = "HmqV2A79UYPKJhdMpFHdRLwzCqM1E5cggaNScGUeyokh";
export const OWNER = new PublicKey(KTX_OWNER);
export const USDC = new PublicKey(USDC_MINT);
export const SHARES = new PublicKey(STEADY_VAULT.sharesMint);
export const TOKENS_PER_SHARE = "1.0694901891821284539";

export function steadyLut(): AddressLookupTableAccount {
  const recorded = fixture<{ address: string; addresses: string[] }>("steakhouse-lut.json");
  return new AddressLookupTableAccount({
    key: new PublicKey(recorded.address),
    state: {
      deactivationSlot: BigInt("18446744073709551615"),
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      addresses: recorded.addresses.map((entry) => new PublicKey(entry)),
    },
  });
}

/** The RWA USDC vault's own lookup table, recorded from mainnet on 9 Dec 2026. */
export function higherLut(): AddressLookupTableAccount {
  const recorded = fixture<{ address: string; addresses: string[] }>("higher-lut.json");
  return new AddressLookupTableAccount({
    key: new PublicKey(recorded.address),
    state: {
      deactivationSlot: BigInt("18446744073709551615"),
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      addresses: recorded.addresses.map((entry) => new PublicKey(entry)),
    },
  });
}

export const HIGHER_SHARES = new PublicKey(HIGHER_VAULT.sharesMint);
export const HIGHER_TOKENS_PER_SHARE = "1.046639855421308462";

export type KaminoResponses = {
  deposit?: unknown;
  withdraw?: unknown;
  metrics?: unknown;
  allocations?: unknown;
  /** Make every Kamino read fail (status 503). */
  down?: boolean;
};

export type KaminoCall = { url: string; method: string; body: Record<string, unknown> | null };

/** Serves the recorded Kamino API by path; records every call. */
export function fakeKamino(responses: KaminoResponses = {}) {
  const calls: KaminoCall[] = [];
  const state = { ...responses };
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null });
    const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (state.down) return { ok: false, status: 503, json: async () => ({}) };
    const path = new URL(url).pathname;
    // The higher-yield vault has its own recordings (higher-*.json); everything else is Steakhouse's.
    const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    const higher = path.includes(HIGHER_VAULT.address) || body?.kvault === HIGHER_VAULT.address;
    const named = (name: string) => fixture(higher ? `higher-${name}` : name);
    if (path === "/ktx/kvault/deposit") return reply(state.deposit ?? named("ktx-deposit-10.json"));
    if (path === "/ktx/kvault/withdraw") return reply(state.withdraw ?? named("ktx-withdraw-shares.json"));
    if (path.endsWith("/metrics") && path.startsWith("/kvaults/")) return reply(state.metrics ?? named("metrics.json"));
    if (path.endsWith("/allocations")) return reply(state.allocations ?? named("allocations.json"));
    const market = /^\/kamino-market\/([^/]+)\/reserves\/metrics$/.exec(path)?.[1];
    if (market) return reply(fixture(`reserves-${market}.json`));
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls, state };
}

export const SHARE_ATA = ata(OWNER, SHARES);
export const USDC_ATA = ata(OWNER, USDC);

/**
 * A deposit's honest effect: `atomic` USDC leaves, `minted` shares arrive in a share account the
 * deposit creates (rent from the wallet), the fee is paid.
 */
export function depositLedger(atomic: bigint, patch: { usdcDebit?: bigint; minted?: bigint; extraSol?: number } = {}): Ledger {
  const ledger = new Ledger();
  ledger.set(ata(OWNER, NATIVE_MINT), null);
  ledger.set(ata(OWNER, new PublicKey(JITOSOL_MINT)), null);
  ledger.set(USDC_ATA, tokenAccount(USDC, OWNER, 100_000_000n), tokenAccount(USDC, OWNER, 100_000_000n - (patch.usdcDebit ?? atomic)));
  ledger.set(SHARE_ATA, null, tokenAccount(SHARES, OWNER, patch.minted ?? 9_350_241n));
  ledger.set(OWNER, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - FEE - ATA_RENT - (patch.extraSol ?? 0)));
  return ledger;
}

/** A withdraw's effect: `burnt` of `balance` shares leave, `credited` USDC arrives. */
export function withdrawLedger(balance: bigint, burnt: bigint, credited: bigint): Ledger {
  const ledger = new Ledger();
  ledger.set(ata(OWNER, NATIVE_MINT), null);
  ledger.set(ata(OWNER, new PublicKey(JITOSOL_MINT)), null);
  ledger.set(USDC_ATA, tokenAccount(USDC, OWNER, 1_000_000n), tokenAccount(USDC, OWNER, 1_000_000n + credited));
  ledger.set(SHARE_ATA, tokenAccount(SHARES, OWNER, balance), tokenAccount(SHARES, OWNER, balance - burnt));
  ledger.set(OWNER, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - FEE));
  return ledger;
}

/** A node that resolves the vault's table, holds `ledger`, and simulates cleanly. */
export function fakeVaultConnection(ledger: Ledger, options: { units?: number; err?: unknown; tables?: AddressLookupTableAccount[] } = {}) {
  const tables = new Map((options.tables ?? [steadyLut(), higherLut()]).map((table) => [table.key.toBase58(), table]));
  const sims: Array<{ computeLimit: number | null; keys: string[] }> = [];
  const connection = {
    async getAddressLookupTable(key: PublicKey) {
      return { context: { slot: 1 }, value: tables.get(key.toBase58()) ?? null };
    },
    async getLatestBlockhash() {
      return { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 };
    },
    async getAccountInfo(key: PublicKey) {
      return ledger.pre.get(key.toBase58()) ?? null;
    },
    async getMultipleAccountsInfo(keys: PublicKey[]) {
      return ledger.getMultiple(keys);
    },
    async simulateTransaction(transaction: VersionedTransaction, config?: { accounts?: { addresses: string[] } }) {
      const message = transaction.message;
      const keys = message.staticAccountKeys;
      const limit = message.compiledInstructions
        .filter((ix) => keys[ix.programIdIndex].equals(ComputeBudgetProgram.programId) && ix.data[0] === 2)
        .map((ix) => Buffer.from(ix.data).readUInt32LE(1))[0];
      sims.push({ computeLimit: limit ?? null, keys: keys.map((key) => key.toBase58()) });
      return {
        context: { slot: 1 },
        value: {
          err: options.err ?? null,
          logs: [],
          unitsConsumed: options.units ?? 165_000,
          accounts: ledger.simulated(config?.accounts?.addresses),
        },
      };
    },
    async getFeeForMessage() {
      return { context: { slot: 1 }, value: FEE };
    },
  };
  return { connection, sims };
}
