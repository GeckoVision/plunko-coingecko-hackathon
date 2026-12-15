import {
  ComputeBudgetProgram,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";

import type { ClaimSimulation, SerializedInstruction } from "../../shared/portfolio";
import type { AccountState, WatchedAccount } from "../../lib/wallet/trade-balances";
import { publicErrorMessage } from "../_core/errors";

export function serializeInstruction(instruction: TransactionInstruction): SerializedInstruction {
  return {
    programId: instruction.programId.toBase58(),
    keys: instruction.keys.map((key) => ({
      pubkey: key.pubkey.toBase58(),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    data: Buffer.from(instruction.data).toString("base64"),
  };
}

export function deserializeInstruction(serialized: SerializedInstruction): TransactionInstruction {
  return {
    programId: new PublicKey(serialized.programId),
    keys: serialized.keys.map((key) => ({
      pubkey: new PublicKey(key.pubkey),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    data: Buffer.from(serialized.data, "base64"),
  };
}

export async function loadLookupTables(
  connection: Connection,
  addresses: string[],
): Promise<AddressLookupTableAccount[]> {
  const tables: AddressLookupTableAccount[] = [];
  for (const entry of addresses) {
    const result = await connection.getAddressLookupTable(new PublicKey(entry));
    if (!result.value) throw new Error("A lookup table the route needs could not be read.");
    tables.push(result.value);
  }
  return tables;
}

export type { AccountState, WatchedAccount };

export type SimulationRun = {
  simulation: ClaimSimulation;
  /** Pre and post state of the watched accounts; null when nothing was watched or the run failed. */
  watched: WatchedAccount[] | null;
};

function toState(info: { lamports: number | bigint; owner: PublicKey | string; data: Buffer | Uint8Array | string[] } | null): AccountState | null {
  if (!info) return null;
  const raw = Array.isArray(info.data) ? Buffer.from(info.data[0] ?? "", "base64") : info.data;
  return {
    lamports: BigInt(info.lamports),
    owner: typeof info.owner === "string" ? info.owner : info.owner.toBase58(),
    data: new Uint8Array(raw),
  };
}

/**
 * Simulate an UNSIGNED v0 message: no signature is checked and the node swaps in a fresh
 * blockhash, so nothing here can land. The server never holds a key.
 *
 * With `watch`, the accounts are read just before the run and the node returns their state
 * after it (the `accounts` option), so the caller can check what the transaction would MOVE,
 * not only that it succeeds.
 */
export async function simulateWatched(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  lookupTables: AddressLookupTableAccount[] = [],
  context = "trade simulation",
  watch: PublicKey[] = [],
): Promise<SimulationRun> {
  try {
    const latest = await connection.getLatestBlockhash("confirmed");
    const message = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: latest.blockhash,
      instructions,
    }).compileToV0Message(lookupTables);
    const transaction = new VersionedTransaction(message);
    const addresses = watch.map((key) => key.toBase58());
    const pre = watch.length ? await connection.getMultipleAccountsInfo(watch, "confirmed") : [];
    const result = await connection.simulateTransaction(transaction, {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
      ...(watch.length ? { accounts: { encoding: "base64" as const, addresses } } : {}),
    });
    let feeLamports: number | null = null;
    try {
      feeLamports = (await connection.getFeeForMessage(message, "confirmed")).value ?? null;
    } catch {
      feeLamports = null;
    }
    const simulation: ClaimSimulation = {
      ok: !result.value.err,
      logs: (result.value.logs ?? []).slice(-60),
      error: result.value.err ? JSON.stringify(result.value.err) : null,
      unitsConsumed: result.value.unitsConsumed ?? null,
      feeLamports,
    };
    let watched: WatchedAccount[] | null = null;
    const post = result.value.accounts;
    if (watch.length && simulation.ok) {
      // A node that ignores the option returns nothing; the caller then refuses (fails closed).
      watched =
        Array.isArray(post) && post.length === addresses.length
          ? addresses.map((address, index) => ({ address, pre: toState(pre[index] ?? null), post: toState(post[index] ?? null) }))
          : null;
    }
    return { simulation, watched };
  } catch (error) {
    return {
      simulation: {
        ok: false,
        logs: [],
        error: publicErrorMessage(error, "The simulation could not be run.", context),
        unitsConsumed: null,
        feeLamports: null,
      },
      watched: null,
    };
  }
}

/** simulateWatched without watched accounts, for callers that only need the outcome. */
export async function simulateUnsigned(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  lookupTables: AddressLookupTableAccount[] = [],
  context = "trade simulation",
): Promise<ClaimSimulation> {
  return (await simulateWatched(connection, payer, instructions, lookupTables, context)).simulation;
}

export const COMPUTE_UNIT_MARGIN = 1.2;
export const MAX_COMPUTE_UNITS = 1_400_000;

/** A compute limit from a measured run, with a margin, inside Solana's ceiling. */
export function computeLimitFrom(unitsConsumed: number): number {
  return Math.min(MAX_COMPUTE_UNITS, Math.ceil(unitsConsumed * COMPUTE_UNIT_MARGIN) + 1_000);
}

export function isSetComputeUnitLimit(instruction: TransactionInstruction): boolean {
  return instruction.programId.equals(ComputeBudgetProgram.programId) && instruction.data[0] === 2;
}

/** Replace (or add) the SetComputeUnitLimit instruction with one sized from a fresh simulation. */
export function withComputeLimit(instructions: TransactionInstruction[], units: number): TransactionInstruction[] {
  const rest = instructions.filter((instruction) => !isSetComputeUnitLimit(instruction));
  return [ComputeBudgetProgram.setComputeUnitLimit({ units }), ...rest];
}

/**
 * Wire size of the unsigned v0 transaction these instructions compile to. An unsigned
 * VersionedTransaction carries one zeroed 64-byte slot per required signature, so this is the
 * size the wallet will send. The blockhash value does not change the size.
 */
export function transactionSize(
  payer: PublicKey,
  instructions: TransactionInstruction[],
  lookupTables: AddressLookupTableAccount[] = [],
): number {
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: PublicKey.default.toBase58(),
    instructions,
  }).compileToV0Message(lookupTables);
  return new VersionedTransaction(message).serialize().length;
}

export type SizedSimulation = {
  instructions: TransactionInstruction[];
  simulation: ClaimSimulation;
  sizeBytes: number | null;
  /** The final run's watched accounts (see simulateWatched). */
  watched: WatchedAccount[] | null;
};

/**
 * Probe at Solana's ceiling, size the compute limit from what the probe used, then simulate
 * the FINAL message again. The fee and units reported are the final message's, never the
 * probe's (a 1.4M-unit probe quotes a priority fee several times the real one).
 */
export async function sizeAndSimulate(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  lookupTables: AddressLookupTableAccount[],
  context: string,
  watch: PublicKey[] = [],
): Promise<SizedSimulation> {
  const stripped = instructions.filter((instruction) => !isSetComputeUnitLimit(instruction));
  const probe = withComputeLimit(stripped, MAX_COMPUTE_UNITS);
  let sizeBytes: number | null;
  try {
    sizeBytes = transactionSize(payer, probe, lookupTables);
  } catch {
    // compileToV0Message throws when the keys cannot be encoded at all (too many accounts).
    sizeBytes = null;
  }
  const first = await simulateUnsigned(connection, payer, probe, lookupTables, context);
  if (!first.ok || first.unitsConsumed === null) return { instructions: probe, simulation: first, sizeBytes, watched: null };
  const sized = withComputeLimit(stripped, computeLimitFrom(first.unitsConsumed));
  // The size of the message the wallet will actually send, not the probe's.
  try {
    sizeBytes = transactionSize(payer, sized, lookupTables);
  } catch {
    sizeBytes = null;
  }
  const final = await simulateWatched(connection, payer, sized, lookupTables, context, watch);
  return { instructions: sized, simulation: final.simulation, sizeBytes, watched: final.watched };
}

const NO_SOL =
  "Your wallet has no SOL yet, so it can't pay the network fee. Add a little SOL and try again. Nothing was sent.";
const LOW_SOL =
  "Your wallet doesn't hold enough SOL for this amount plus the network fee and any rent. Add SOL or lower the amount. Nothing was sent.";
const LOW_TOKEN =
  "Your wallet doesn't hold enough of the coin going in for this amount. Add funds or lower the amount. Nothing was sent.";

/**
 * Turn a failed simulation into the reason a person can act on. The common case is a wallet
 * that is empty or short, which the node reports in its own terms (InvalidAccountForFee for a
 * fee payer that does not exist yet, "insufficient lamports" from the System program,
 * "insufficient funds" from the Token program). Anything else keeps the caller's fallback.
 */
export function simulationFailureReason(simulation: ClaimSimulation, fallback: string, extra = ""): string {
  const error = simulation.error ?? "";
  const logs = simulation.logs.join("\n").toLowerCase();
  const withExtra = (reason: string) => (extra ? reason.replace(" Nothing was sent.", ` ${extra} Nothing was sent.`) : reason);
  if (/InvalidAccountForFee|AccountNotFound/.test(error)) return withExtra(NO_SOL);
  if (/InsufficientFundsForRent|InsufficientFundsForFee/.test(error) || logs.includes("insufficient lamports")) return withExtra(LOW_SOL);
  if (logs.includes("error: insufficient funds")) return LOW_TOKEN;
  return fallback;
}
