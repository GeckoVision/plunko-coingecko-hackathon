import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { NATIVE_MINT, TOKEN_PROGRAM_ID as SPL_TOKEN, createCloseAccountInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SYSVAR_RENT_PUBKEY, SystemProgram, TransactionInstruction } from "@solana/web3.js";

import { DLMM_DISCRIMINATORS } from "../../lib/wallet/trade-guard";
import type { SerializedInstruction } from "../../shared/portfolio";
import { USDC_MINT } from "../../shared/trade";

/**
 * Test builders for the instructions the trade guard checks. DLMM data and account order
 * follow the installed SDK IDL (tests/trade-guard.test.ts pins both); Jupiter instructions come
 * from the recorded /swap/v1 fixtures. Every key is random or public program state.
 */

// The DLMM ESM build trips over a directory import in anchor; its CJS build loads fine.
const require = createRequire(import.meta.url);
export const dlmmSdk = require("@meteora-ag/dlmm") as {
  IDL: {
    instructions: { name: string; discriminator: number[]; accounts: { name: string }[] }[];
    types: { name: string; type: { kind: string; variants?: { name: string }[] } }[];
  };
  LBCLMM_PROGRAM_IDS: Record<string, string>;
  StrategyType: Record<string, number>;
  toStrategyParameters(args: { minBinId: number; maxBinId: number; strategyType: number }): { strategyType: Record<string, unknown> };
  derivePosition(lbPair: PublicKey, base: PublicKey, lower: unknown, width: unknown, programId: PublicKey): [PublicKey, number];
  deriveBinArray(lbPair: PublicKey, index: unknown, programId: PublicKey): [PublicKey, number];
  autoFillYByStrategy: (...args: unknown[]) => { toString(): string };
};
export const BN = createRequire(require.resolve("@meteora-ag/dlmm"))("@coral-xyz/anchor").BN as new (value: number | string) => {
  toString(): string;
  isZero(): boolean;
};

export const DLMM = new PublicKey(dlmmSdk.LBCLMM_PROGRAM_IDS["mainnet-beta"]);
export const POOL = new PublicKey("BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y");
export const USDC = new PublicKey(USDC_MINT);
const EVENT_AUTHORITY = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], DLMM)[0];
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function serialize(instruction: TransactionInstruction): SerializedInstruction {
  return {
    programId: instruction.programId.toBase58(),
    keys: instruction.keys.map((key) => ({ pubkey: key.pubkey.toBase58(), isSigner: key.isSigner, isWritable: key.isWritable })),
    data: Buffer.from(instruction.data).toString("base64"),
  };
}

export function ata(owner: PublicKey, mint: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, owner, true, SPL_TOKEN);
}

function i32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeInt32LE(value);
  return out;
}

function u64(value: bigint): Buffer {
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(value);
  return out;
}

const w = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const r = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });

export function initializePositionPda(owner: PublicKey, position: PublicKey, lower: number, width: number, pool = POOL) {
  return new TransactionInstruction({
    programId: DLMM,
    keys: [w(owner, true), r(owner, true), w(position), r(pool), r(owner), r(SystemProgram.programId), r(SYSVAR_RENT_PUBKEY), r(EVENT_AUTHORITY), r(DLMM)],
    data: Buffer.concat([Buffer.from(DLMM_DISCRIMINATORS.initializePositionPda), i32(lower), i32(width)]),
  });
}

export function initializePositionKeypair(owner: PublicKey, position: PublicKey, lower: number, width: number, pool = POOL) {
  return new TransactionInstruction({
    programId: DLMM,
    keys: [w(owner, true), w(position, true), r(pool), r(owner), r(SystemProgram.programId), r(SYSVAR_RENT_PUBKEY), r(EVENT_AUTHORITY), r(DLMM)],
    data: Buffer.concat([Buffer.from(DLMM_DISCRIMINATORS.initializePosition), i32(lower), i32(width)]),
  });
}

export type AddArgs = {
  owner: PublicKey;
  position: PublicKey;
  amountX: bigint;
  amountY: bigint;
  activeId: number;
  minBinId: number;
  maxBinId: number;
  strategyByte: number;
  pool?: PublicKey;
  maxActiveBinSlippage?: number;
  /** Extra bytes after the last argument (the program ignores them; the guard must refuse). */
  trailing?: Buffer;
};

export function addLiquidityByStrategy2(args: AddArgs) {
  const pool = args.pool ?? POOL;
  const reserve = PublicKey.unique();
  return new TransactionInstruction({
    programId: DLMM,
    keys: [
      w(args.position),
      w(pool),
      r(DLMM),
      w(ata(args.owner, NATIVE_MINT)),
      w(ata(args.owner, USDC)),
      w(reserve),
      w(PublicKey.unique()),
      r(NATIVE_MINT),
      r(USDC),
      r(args.owner, true),
      r(SPL_TOKEN),
      r(SPL_TOKEN),
      r(EVENT_AUTHORITY),
      r(DLMM),
    ],
    data: Buffer.concat([
      Buffer.from(DLMM_DISCRIMINATORS.addLiquidityByStrategy2),
      u64(args.amountX),
      u64(args.amountY),
      i32(args.activeId),
      i32(args.maxActiveBinSlippage ?? 3), // max_active_bin_slippage
      i32(args.minBinId),
      i32(args.maxBinId),
      Buffer.from([args.strategyByte]),
      Buffer.alloc(64),
      Buffer.alloc(4), // remaining_accounts_info: empty vec
      args.trailing ?? Buffer.alloc(0),
    ]),
  });
}

export function removeLiquidityByRange2(owner: PublicKey, position: PublicKey, from: number, to: number, bps: number) {
  const bpsBytes = Buffer.alloc(2);
  bpsBytes.writeUInt16LE(bps);
  return new TransactionInstruction({
    programId: DLMM,
    keys: [
      w(position),
      w(POOL),
      r(DLMM),
      w(ata(owner, NATIVE_MINT)),
      w(ata(owner, USDC)),
      w(PublicKey.unique()),
      w(PublicKey.unique()),
      r(NATIVE_MINT),
      r(USDC),
      r(owner, true),
      r(SPL_TOKEN),
      r(SPL_TOKEN),
      r(MEMO),
      r(EVENT_AUTHORITY),
      r(DLMM),
    ],
    data: Buffer.concat([Buffer.from(DLMM_DISCRIMINATORS.removeLiquidityByRange2), i32(from), i32(to), bpsBytes, Buffer.alloc(4)]),
  });
}

export function claimFee2(owner: PublicKey, position: PublicKey, from: number, to: number) {
  return new TransactionInstruction({
    programId: DLMM,
    keys: [
      w(POOL),
      w(position),
      r(owner, true),
      w(PublicKey.unique()),
      w(PublicKey.unique()),
      w(ata(owner, NATIVE_MINT)),
      w(ata(owner, USDC)),
      r(NATIVE_MINT),
      r(USDC),
      r(SPL_TOKEN),
      r(SPL_TOKEN),
      r(MEMO),
      r(EVENT_AUTHORITY),
      r(DLMM),
    ],
    data: Buffer.concat([Buffer.from(DLMM_DISCRIMINATORS.claimFee2), i32(from), i32(to), Buffer.alloc(4)]),
  });
}

export function closePositionIfEmpty(owner: PublicKey, position: PublicKey, rentReceiver: PublicKey = owner) {
  return new TransactionInstruction({
    programId: DLMM,
    keys: [w(position), r(owner, true), w(rentReceiver), r(EVENT_AUTHORITY), r(DLMM)],
    data: Buffer.from(DLMM_DISCRIMINATORS.closePositionIfEmpty),
  });
}

export function unwrapSol(owner: PublicKey) {
  return createCloseAccountInstruction(ata(owner, NATIVE_MINT), owner, owner);
}

export function computeLimit(units: number) {
  return ComputeBudgetProgram.setComputeUnitLimit({ units });
}

export function computePrice(microLamports: number) {
  return ComputeBudgetProgram.setComputeUnitPrice({ microLamports });
}

// ------------------------------------------------------------------ Jupiter fixtures

export type JupiterFixture = {
  owner: string;
  quote: {
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
    otherAmountThreshold: string;
    routePlan: { swapInfo: { label?: string } }[];
    [key: string]: unknown;
  };
  swapInstructions: {
    computeBudgetInstructions: JupiterIx[];
    setupInstructions: JupiterIx[];
    swapInstruction: JupiterIx;
    cleanupInstruction: JupiterIx | null;
    addressLookupTableAddresses: string[];
    [key: string]: unknown;
  };
};
export type JupiterIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };

export function loadJupiterFixture(name: string): JupiterFixture {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../fixtures/jupiter/${name}.json`, import.meta.url)), "utf8")) as JupiterFixture;
}

export function jupiterToSerialized(instruction: JupiterIx): SerializedInstruction {
  return { programId: instruction.programId, keys: instruction.accounts.map((account) => ({ ...account })), data: instruction.data };
}

/** The instruction order the swap service sends: compute, setup, route, cleanup. */
export function fixtureGroup(fixture: JupiterFixture): SerializedInstruction[] {
  const built = fixture.swapInstructions;
  return [
    ...built.computeBudgetInstructions,
    ...built.setupInstructions,
    built.swapInstruction,
    ...(built.cleanupInstruction ? [built.cleanupInstruction] : []),
  ].map(jupiterToSerialized);
}

/** Rewrite the 19-byte tail of a Jupiter route: in u64, quoted_out u64, slippage u16, fee u8. */
export function withRouteTail(
  instruction: SerializedInstruction,
  patch: { slippageBps?: number; platformFeeBps?: number; inAmount?: bigint },
): SerializedInstruction {
  const data = Buffer.from(instruction.data, "base64");
  const tail = data.length - 19;
  if (patch.inAmount !== undefined) data.writeBigUInt64LE(patch.inAmount, tail);
  if (patch.slippageBps !== undefined) data.writeUInt16LE(patch.slippageBps, tail + 16);
  if (patch.platformFeeBps !== undefined) data.writeUInt8(patch.platformFeeBps, tail + 18);
  return { ...instruction, data: data.toString("base64") };
}

/** The 19 argument bytes after the route plan, as the program lays them out. */
export function routeArgsBytes(args: { inAmount: bigint; quotedOut: bigint; slippageBps: number; platformFeeBps: number }): Buffer {
  const out = Buffer.alloc(19);
  out.writeBigUInt64LE(args.inAmount, 0);
  out.writeBigUInt64LE(args.quotedOut, 8);
  out.writeUInt16LE(args.slippageBps, 16);
  out.writeUInt8(args.platformFeeBps, 18);
  return out;
}

/** Append bytes after a Jupiter instruction's real arguments. */
export function withAppended(instruction: SerializedInstruction, extra: Buffer): SerializedInstruction {
  return { ...instruction, data: Buffer.concat([Buffer.from(instruction.data, "base64"), extra]).toString("base64") };
}

/** Rewrite the real (front-decoded) arguments of an honest route; for honest data they sit in the last 19 bytes. */
export function withRouteArgs(
  instruction: SerializedInstruction,
  patch: { inAmount?: bigint; quotedOut?: bigint; slippageBps?: number; platformFeeBps?: number },
): SerializedInstruction {
  const data = Buffer.from(instruction.data, "base64");
  const at = data.length - 19;
  if (patch.inAmount !== undefined) data.writeBigUInt64LE(patch.inAmount, at);
  if (patch.quotedOut !== undefined) data.writeBigUInt64LE(patch.quotedOut, at + 8);
  if (patch.slippageBps !== undefined) data.writeUInt16LE(patch.slippageBps, at + 16);
  if (patch.platformFeeBps !== undefined) data.writeUInt8(patch.platformFeeBps, at + 18);
  return { ...instruction, data: data.toString("base64") };
}

/** A real LbPair account body with only the discriminator and active_id set. */
export function lbPairData(activeId: number): Buffer {
  const data = Buffer.alloc(904);
  Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]).copy(data, 0);
  data.writeInt32LE(activeId, 76);
  return data;
}
