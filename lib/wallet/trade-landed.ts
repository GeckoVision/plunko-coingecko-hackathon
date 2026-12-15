import { getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";

import type { SerializedInstruction } from "../../shared/portfolio";
import type { TradePreparation } from "../../shared/trade";
import { vaultByAddress, type VaultPreparation, type VaultRequest } from "../../shared/vault";
import { COMPUTE_BUDGET_PROGRAM_ID } from "./claim-guard";
import { messageShape, type MessageShape, type ShapeInstruction } from "./message-shape";
import { BalanceCheckError, effectProblem, viewFromLanded, type BalanceView, type LandedTokenBalance, type OwnerAccounts } from "./trade-balances";
import { MAX_PRIORITY_FEE_LAMPORTS, priorityFeeOf, type TradeRequest } from "./trade-guard";
import { effectFor, ownerAccountsFor } from "./trade-phone";
import { vaultOwnerAccounts, vaultViewProblem } from "./vault-balances";
import { vaultEffectFor } from "./vault-phone";

/**
 * After the wallet sends, the phone fetches the confirmed transaction by its signature from its
 * own RPC and checks two things:
 *
 * 1. the message is the one the guard checked: same signer (only the wallet), same static keys,
 *    same lookup tables and indexes, and the same instructions in the same order with the same
 *    accounts and the same data bytes. The one tolerance: Compute Budget instructions the
 *    wallet adds or changes (a priority fee) are allowed and reported, as long as the priority
 *    fee stays within the guard's 0.0005 SOL ceiling;
 * 2. what moved in the owner's accounts, read from the confirmed balances, obeys the same rule
 *    as the simulations (lib/wallet/trade-balances.ts).
 *
 * Anything else is a plain warning on the status screen. Nothing here can undo a transaction;
 * it tells the user, which is what a check after the fact can do.
 */

export type LandedMeta = {
  err: unknown;
  preBalances: readonly bigint[];
  postBalances: readonly bigint[];
  preTokenBalances: readonly LandedTokenBalance[];
  postTokenBalances: readonly LandedTokenBalance[];
  loadedAddresses: { writable: readonly string[]; readonly: readonly string[] } | null;
};

/** getTransaction(signature, { encoding: "base64" }) reduced to what the check reads. */
export type LandedTransaction = { transactionBase64: string; meta: LandedMeta };

export type LandedCheck = {
  ok: boolean;
  /** Plain sentences for the user; empty when the landed transaction matches. */
  problems: string[];
  /** Compute Budget changes the wallet made, described for the user. */
  computeBudget: string[];
};

export const LANDED_DIFFERS = "The transaction on chain is not the one Plunko checked before your wallet signed.";

function isComputeBudget(instruction: ShapeInstruction): boolean {
  return instruction.programId === COMPUTE_BUDGET_PROGRAM_ID;
}

const sameInstruction = (a: ShapeInstruction, b: ShapeInstruction) =>
  a.programId === b.programId &&
  a.data === b.data &&
  a.accounts.length === b.accounts.length &&
  a.accounts.every((account, index) => account === b.accounts[index]);

const bytes = (data: string) => new Uint8Array(getBase64Encoder().encode(data));

function describeComputeBudget(data: Uint8Array): string {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[0] === 2 && data.length === 5) return `a compute limit of ${view.getUint32(1, true).toLocaleString("en-US")} units`;
  if (data[0] === 3 && data.length === 9) return `a priority price of ${view.getBigUint64(1, true).toString()} micro-lamports per unit`;
  if (data[0] === 4 && data.length === 5) return "a loaded-data limit";
  return "a compute-budget setting Plunko doesn't recognise";
}

/** Static keys, then lookup-loaded writable, then readonly: the order meta balances use. */
function landedKeys(shape: MessageShape, meta: LandedMeta): string[] {
  return [...shape.staticAccounts, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
}

function compareShapes(owner: string, expected: MessageShape, actual: MessageShape): { problems: string[]; computeBudget: string[] } {
  const problems: string[] = [];
  const computeBudget: string[] = [];
  // A sign-in wallet's transaction has two signers: Plunko's Kora (fee payer, key 0) and the
  // saver (key 1), as the phone checked them before signing (lib/wallet/relay-send.ts).
  const relayed =
    expected.numSigners === 2 &&
    expected.staticAccounts[1] === owner &&
    actual.numSigners === 2 &&
    actual.staticAccounts[0] === expected.staticAccounts[0] &&
    actual.staticAccounts[1] === owner;
  if (!relayed && (actual.numSigners !== 1 || actual.staticAccounts[0] !== owner)) {
    problems.push(`${LANDED_DIFFERS} It was signed by a different set of keys.`);
  }
  const wanted = expected.instructions.filter((instruction) => !isComputeBudget(instruction));
  const landed = actual.instructions.filter((instruction) => !isComputeBudget(instruction));
  if (wanted.length !== landed.length || wanted.some((instruction, index) => !sameInstruction(instruction, landed[index]))) {
    problems.push(`${LANDED_DIFFERS} Its instructions were changed or added to.`);
  }
  const cb = COMPUTE_BUDGET_PROGRAM_ID;
  const expectedKeys = new Set(expected.staticAccounts.filter((key) => key !== cb));
  const actualKeys = new Set(actual.staticAccounts.filter((key) => key !== cb));
  if (expectedKeys.size !== actualKeys.size || [...expectedKeys].some((key) => !actualKeys.has(key))) {
    problems.push(`${LANDED_DIFFERS} It names different accounts.`);
  }
  if (JSON.stringify(expected.lookups) !== JSON.stringify(actual.lookups)) {
    problems.push(`${LANDED_DIFFERS} It reads different lookup tables.`);
  }
  const wantedBudget = expected.instructions.filter(isComputeBudget);
  const landedBudget = actual.instructions.filter(isComputeBudget);
  const changed = landedBudget.filter((instruction) => !wantedBudget.some((candidate) => sameInstruction(candidate, instruction)));
  const dropped = wantedBudget.filter((instruction) => !landedBudget.some((candidate) => sameInstruction(candidate, instruction)));
  if (changed.length > 0 || dropped.length > 0) {
    for (const instruction of changed) computeBudget.push(`Your wallet set ${describeComputeBudget(bytes(instruction.data))}.`);
    if (dropped.length > 0) computeBudget.push("Your wallet replaced Plunko's compute-budget settings.");
    const fee = priorityFeeOf(landedBudget.map((instruction) => bytes(instruction.data)));
    if (fee === null) problems.push(`${LANDED_DIFFERS} Its compute-budget settings can't be read.`);
    else if (fee > BigInt(MAX_PRIORITY_FEE_LAMPORTS)) {
      problems.push(`Your wallet set a priority fee of ${(Number(fee) / 1e9).toFixed(6)} SOL, above the 0.0005 SOL Plunko allows.`);
    }
  }
  return { problems, computeBudget };
}

/** The guarded message's instructions in the shape the effect rule reads (program and data). */
function asSerialized(shape: MessageShape): SerializedInstruction[] {
  return shape.instructions.map((instruction) => ({
    programId: instruction.programId,
    keys: instruction.accounts.map((pubkey) => ({ pubkey, isSigner: false, isWritable: false })),
    data: instruction.data,
  }));
}

/** The balance rule for one landed transaction: a sentence when it was broken, null when it held. */
type LandedEffectRule = { accounts: () => Promise<OwnerAccounts>; problem: (view: BalanceView) => string | null } | null;

export async function verifyLanded(input: {
  request: TradeRequest;
  prepared: TradePreparation;
  expected: MessageShape;
  landed: LandedTransaction;
}): Promise<LandedCheck> {
  const { request, prepared, expected, landed } = input;
  const effect = effectFor(request, prepared, asSerialized(expected));
  const rule: LandedEffectRule = effect ? { accounts: () => ownerAccountsFor(request), problem: (view) => effectProblem(view, effect, "landed") } : null;
  return verifyAgainst(request.owner, expected, landed, rule);
}

/**
 * The same check for a vault deposit or withdraw: the landed message must be the one the vault
 * guard passed, and what moved on chain obeys the vault effect rule (lib/wallet/vault-balances.ts)
 * with source "landed": USDC out no more than typed and shares in, or exactly the prepared shares
 * burnt and USDC back within 1% of the dollars asked.
 */
export async function verifyVaultLanded(input: {
  request: VaultRequest;
  prepared: VaultPreparation;
  expected: MessageShape;
  landed: LandedTransaction;
}): Promise<LandedCheck> {
  const { request, prepared, expected, landed } = input;
  const vault = vaultByAddress(request.vault);
  const effect = vault && prepared.ok && prepared.action === request.action ? vaultEffectFor(request, prepared, vault) : null;
  const rule: LandedEffectRule =
    vault && effect ? { accounts: () => vaultOwnerAccounts(request.owner, vault), problem: (view) => vaultViewProblem(view, effect, "landed") } : null;
  return verifyAgainst(request.owner, expected, landed, rule);
}

/** Shared by trades and vault actions: decode, refuse a failed transaction, compare shapes, then the balance rule. */
async function verifyAgainst(owner: string, expected: MessageShape, landed: LandedTransaction, rule: LandedEffectRule): Promise<LandedCheck> {
  let actual: MessageShape;
  try {
    const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(landed.transactionBase64));
    actual = messageShape(getCompiledTransactionMessageDecoder().decode(transaction.messageBytes));
  } catch {
    return { ok: false, problems: ["Plunko couldn't read the confirmed transaction to compare it with what it checked."], computeBudget: [] };
  }
  if (landed.meta.err !== null && landed.meta.err !== undefined) {
    return {
      ok: false,
      problems: ["This transaction failed on chain. Nothing it describes happened; only the network fee was charged."],
      computeBudget: [],
    };
  }
  const { problems, computeBudget } = compareShapes(owner, expected, actual);
  if (!rule) {
    problems.push("Plunko couldn't tell what this transaction was allowed to move.");
  } else {
    try {
      const view = viewFromLanded(
        {
          accountKeys: landedKeys(actual, landed.meta),
          preBalances: landed.meta.preBalances,
          postBalances: landed.meta.postBalances,
          preTokenBalances: landed.meta.preTokenBalances,
          postTokenBalances: landed.meta.postTokenBalances,
        },
        await rule.accounts(),
      );
      const moved = rule.problem(view);
      if (moved) problems.push(moved);
    } catch (error) {
      if (!(error instanceof BalanceCheckError)) throw error;
      problems.push("Plunko couldn't read what this transaction moved in your wallet on chain.");
    }
  }
  return { ok: problems.length === 0, problems, computeBudget };
}
