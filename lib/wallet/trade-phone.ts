import type { SerializedInstruction } from "../../shared/portfolio";
import { BIN_ARRAY_RENT_LAMPORTS, POSITION_RENT_LAMPORTS, tradePool, USDC_MINT, WSOL_MINT, type TradePreparation } from "../../shared/trade";
import { PHONE_TRADE_POLICY } from "./phone-policy";
import { simulatedEffectProblem, type OwnerAccounts, type TradeEffect, type WatchedAccount } from "./trade-balances";
import {
  guardPreparation,
  openFacts,
  ownerAta,
  requiredStaticAccounts,
  type IndependentPrices,
  type TradeGuardResult,
  type TradeRequest,
} from "./trade-guard";
import { STATIC_ACCOUNT_REFUSAL, type CompiledForCheck, type TradeCheck } from "./trade-send";

/** The phone RPC's answer to simulating an unsigned transaction with `accounts` watched. */
export type PhoneSimulation = {
  ok: boolean;
  error: string | null;
  /** Pre-state read just before, post-state from the simulation; null when the node gave none. */
  watched: WatchedAccount[] | null;
};

/** Simulates base64 wire bytes on the phone's own RPC, returning the watched accounts. */
export type PhoneSimulator = (wireBase64: string, watch: string[]) => Promise<PhoneSimulation>;

/** What the device read itself, never through Plunko's server. */
export type DeviceReads = {
  /** USD per whole token, read by the phone from CoinGecko's public endpoint. */
  pricesUsd?: IndependentPrices;
  /** The pool's active bin, read by the phone from its own RPC (opens only). */
  liveActiveBinId?: number;
  /** The phone's own simulation of the exact bytes it will hand the wallet. Required. */
  simulate?: PhoneSimulator;
};

export const PHONE_SIMULATION_FAILED = "This transaction failed when this phone simulated it, so Plunko won't ask your wallet to sign it. Nothing was sent.";
export const PHONE_SIMULATION_UNAVAILABLE = "Plunko couldn't simulate this transaction on this phone, so it won't ask your wallet to sign it. Nothing was sent.";

function actionMints(request: TradeRequest): string[] {
  if (request.action === "swap") return [request.inputMint, request.outputMint];
  const pool = tradePool(request.pool);
  return pool ? [pool.tokenXMint, pool.tokenYMint] : [];
}

/**
 * The owner's accounts whose balances the effect rule reads, derived on the phone: the wallet,
 * its wSOL account and its account for every token Plunko lists (not only the pair), so a token
 * the action doesn't use is watched too and may not go down.
 */
export async function ownerAccountsFor(request: TradeRequest): Promise<OwnerAccounts> {
  const tokenAtas: Record<string, string> = {};
  for (const mint of [...actionMints(request), ...PHONE_TRADE_POLICY.mints]) {
    if (mint !== WSOL_MINT && !tokenAtas[mint]) tokenAtas[mint] = await ownerAta(request.owner, mint);
  }
  return { owner: request.owner, wsolAta: await ownerAta(request.owner, WSOL_MINT), tokenAtas };
}

/**
 * What one transaction may move, from what the user asked (the request) and from what the
 * guard already checked in the instructions. The server's numbers enter only where the guard
 * has tied them to the instruction bytes (the swap's minimum, the open's amounts).
 */
export function effectFor(request: TradeRequest, prepared: TradePreparation, instructions: SerializedInstruction[]): TradeEffect | null {
  if (request.action === "swap" && prepared.action === "swap" && prepared.quote) {
    return {
      action: "swap",
      inputMint: request.inputMint,
      outputMint: request.outputMint,
      inAmount: BigInt(request.inAmount),
      minimumOut: BigInt(prepared.quote.otherAmountThreshold),
    };
  }
  if (request.action === "open") {
    const facts = openFacts(instructions);
    return {
      action: "open",
      usdcMint: USDC_MINT,
      amountX: facts.amountX,
      amountY: facts.amountY,
      rentLamports: BigInt(POSITION_RENT_LAMPORTS) + BigInt(facts.binArrayInits) * BigInt(BIN_ARRAY_RENT_LAMPORTS),
    };
  }
  if (request.action === "close") return { action: "close", usdcMint: USDC_MINT };
  return null;
}

/** Accounts the phone derives itself that must be static keys of every message that names them. */
async function pinnedAccounts(request: TradeRequest, prepared: TradePreparation): Promise<string[]> {
  const pinned = [request.owner];
  for (const mint of actionMints(request)) pinned.push(await ownerAta(request.owner, mint));
  if (request.action !== "swap") pinned.push(request.pool);
  if (request.action === "close") pinned.push(request.position);
  if (request.action === "open" && prepared.action === "open" && prepared.position) pinned.push(prepared.position);
  return pinned;
}

async function staticProblem(request: TradeRequest, prepared: TradePreparation, compiled: CompiledForCheck): Promise<string | null> {
  if (!Array.isArray(compiled.staticAccounts) || compiled.staticAccounts.length !== compiled.groups.length) return STATIC_ACCOUNT_REFUSAL;
  const pinned = await pinnedAccounts(request, prepared);
  for (const [index, group] of compiled.groups.entries()) {
    const keys = new Set(compiled.staticAccounts[index]);
    const named = new Set(group.flatMap((instruction) => instruction.keys.map((key) => key.pubkey)));
    for (const account of requiredStaticAccounts(group)) if (!keys.has(account)) return STATIC_ACCOUNT_REFUSAL;
    // The phone's own derivation: wherever the message names one of these, it must be static.
    for (const account of pinned) if (named.has(account) && !keys.has(account)) return STATIC_ACCOUNT_REFUSAL;
  }
  return null;
}

async function simulationProblem(
  request: TradeRequest,
  prepared: TradePreparation,
  compiled: CompiledForCheck,
  simulate: PhoneSimulator | undefined,
): Promise<string | null> {
  if (!simulate) return PHONE_SIMULATION_UNAVAILABLE;
  if (!Array.isArray(compiled.wireTransactions) || compiled.wireTransactions.length !== compiled.groups.length) return PHONE_SIMULATION_UNAVAILABLE;
  const accounts = await ownerAccountsFor(request);
  const watch = [accounts.owner, accounts.wsolAta, ...Object.values(accounts.tokenAtas)];
  for (const [index, wire] of compiled.wireTransactions.entries()) {
    const effect = effectFor(request, prepared, compiled.groups[index]);
    if (!effect) return PHONE_SIMULATION_UNAVAILABLE;
    let run: PhoneSimulation;
    try {
      run = await simulate(wire, watch);
    } catch {
      return PHONE_SIMULATION_UNAVAILABLE;
    }
    if (!run.ok) return PHONE_SIMULATION_FAILED;
    const moved = simulatedEffectProblem(run.watched, accounts, effect);
    if (moved) return moved;
  }
  return null;
}

/**
 * The check the phone runs on the review screen and again on the exact messages it is about
 * to hand the wallet. It has no policy parameter on purpose: the policy is PHONE_TRADE_POLICY,
 * compiled into the app, and nothing in `prepared` can stand in for it.
 *
 * In order, all on the phone: the structural guard on the DECOMPILED instructions of the
 * phone's own compile (with its measured sizes); every account the guard reads is a static key;
 * then the phone RPC simulates those exact wire bytes and what would move in the owner's
 * accounts is held to the same rules the server uses (lib/wallet/trade-balances.ts). A failed
 * simulation or a missing post-state is refused.
 */
export function phoneCheck(request: TradeRequest, prepared: TradePreparation, reads: DeviceReads): TradeCheck {
  return async (compiled: CompiledForCheck): Promise<TradeGuardResult> => {
    if (!prepared.ok) return { ok: false, reason: prepared.reason ?? "The server did not prepare this transaction." };
    if (prepared.groups.length === 0 || compiled.groups.length !== prepared.groups.length) {
      return { ok: false, reason: "The transaction Plunko built on this phone doesn't match what the server prepared." };
    }
    if (!prepared.groups.every((group) => group.simulation?.ok === true)) {
      return { ok: false, reason: "Not every transaction passed its simulation, so Plunko won't ask your wallet to sign." };
    }
    const checked: TradePreparation = {
      ...prepared,
      groups: prepared.groups.map((group, index) => ({ ...group, instructions: compiled.groups[index] })),
    };
    const guard = await guardPreparation(
      request,
      checked,
      { transactionBytes: compiled.transactionBytes, pricesUsd: reads.pricesUsd, liveActiveBinId: reads.liveActiveBinId },
      PHONE_TRADE_POLICY,
    );
    if (!guard.ok) return guard;
    try {
      const notStatic = await staticProblem(request, prepared, compiled);
      if (notStatic) return { ok: false, reason: notStatic };
      const moved = await simulationProblem(request, checked, compiled, reads.simulate);
      if (moved) return { ok: false, reason: moved };
    } catch {
      return { ok: false, reason: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it." };
    }
    return { ok: true };
  };
}
