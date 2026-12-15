import { JITOSOL_MINT, USDC_MINT, WSOL_MINT } from "../../shared/trade";
import type { KaminoVault } from "../../shared/vault";
import {
  BalanceCheckError,
  FEE_ALLOWANCE_LAMPORTS,
  UNREADABLE_EFFECT,
  viewFromWatched,
  type BalanceView,
  type EffectSource,
  type OwnerAccounts,
  type WatchedAccount,
} from "./trade-balances";
import { ownerAta } from "./trade-guard";
import { maxEarningsFeeAtomic } from "../../shared/earnings-fee";

/**
 * What a vault deposit or withdraw MOVES in the owner's own accounts, from a simulation's
 * watched accounts (server or phone) or a landed transaction's balances:
 * - deposit: USDC leaves, at most the amount asked; shares arrive; SOL leaves only for fees and
 *   the share account a first deposit creates;
 * - withdraw: exactly the prepared shares leave; USDC arrives, within 1% of the dollars asked
 *   (below that the vault paid part now and would queue the rest, which Plunko does not sign);
 *   a withdraw-all leaves no shares behind. SOL leaves only for fees and a created USDC account.
 *   With Plunko's earnings fee, the USDC that arrives is what came out LESS exactly that fee, and
 *   the fee is never more than 10% of what came out (shared/earnings-fee.ts).
 * Any other watched token must not go down.
 */

/** The most a withdraw may land away from the dollars asked, either way: 1%. */
export const WITHDRAW_TOLERANCE_BPS = 100n;

export type VaultEffect =
  | { action: "deposit"; vault: KaminoVault; atomic: bigint }
  | {
      action: "withdraw";
      vault: KaminoVault;
      shares: bigint;
      /** The dollars asked, atomic; null for "everything". */
      requestedAtomic: bigint | null;
      /** True when the shares are the whole balance (asked for everything, or capped at it). */
      all: boolean;
      /** Plunko's earnings fee moved to the treasury in the same transaction, atomic; 0 or absent: none. */
      feeAtomic?: bigint;
    };

/** The band a withdraw of `requested` must land in: 1% either way. */
export function withdrawBand(requested: bigint): { low: bigint; high: bigint } {
  return {
    low: (requested * (10_000n - WITHDRAW_TOLERANCE_BPS)) / 10_000n,
    high: (requested * (10_000n + WITHDRAW_TOLERANCE_BPS)) / 10_000n + 1n,
  };
}

/** The owner's accounts to watch: wallet, wSOL, USDC, the vault's share account and the other listed tokens. */
export async function vaultOwnerAccounts(owner: string, vault: KaminoVault): Promise<OwnerAccounts> {
  const tokenAtas: Record<string, string> = {};
  for (const mint of [vault.tokenMint, vault.sharesMint, USDC_MINT, JITOSOL_MINT]) {
    if (!tokenAtas[mint]) tokenAtas[mint] = await ownerAta(owner, mint);
  }
  return { owner, wsolAta: await ownerAta(owner, WSOL_MINT), tokenAtas };
}

function delta(view: BalanceView, mint: string): { pre: bigint; post: bigint; change: bigint } {
  const entry = view.tokens[mint];
  if (!entry) throw new BalanceCheckError("Plunko isn't watching the token account this check needs.");
  return { ...entry, change: entry.post - entry.pre };
}

function words(source: EffectSource) {
  return source === "simulation" ? { lead: "In simulation", tail: " Nothing was sent." } : { lead: "On chain", tail: "" };
}

function dollars(atomic: bigint): string {
  return (Number(atomic) / 1e6).toFixed(2);
}

export function vaultViewProblem(view: BalanceView, effect: VaultEffect, source: EffectSource = "simulation"): string | null {
  const { lead, tail } = words(source);
  const { tokenMint, sharesMint } = effect.vault;
  for (const [mint, entry] of Object.entries(view.tokens)) {
    if (mint !== tokenMint && mint !== sharesMint && entry.post < entry.pre) {
      return `${lead} the transaction took a token from your wallet that this action doesn't use.${tail}`;
    }
  }
  const solSpent = view.solPre - view.solPost;
  if (solSpent > FEE_ALLOWANCE_LAMPORTS + view.createdRent) return `${lead} the vault ${effect.action} took SOL from your wallet beyond fees and account rent.${tail}`;
  const usdc = delta(view, tokenMint);
  const shares = delta(view, sharesMint);
  if (effect.action === "deposit") {
    if (-usdc.change > effect.atomic) return `${lead} the deposit took more USDC than you asked to put in.${tail}`;
    if (usdc.change >= 0n) return `${lead} the deposit didn't take any USDC.${tail}`;
    if (shares.change <= 0n) return `${lead} the deposit gave you no vault shares.${tail}`;
    return null;
  }
  if (-shares.change !== effect.shares) return `${lead} the withdrawal burnt a different number of shares than prepared.${tail}`;
  const fee = effect.feeAtomic ?? 0n;
  if (fee < 0n) return `${lead} the Plunko fee is not an amount Plunko can check.${tail}`;
  // What came out of the vault: the USDC that stayed in the wallet plus the fee that went on.
  const gross = usdc.change + fee;
  if (gross <= 0n) return `${lead} the withdrawal returned no USDC.${tail}`;
  if (fee > maxEarningsFeeAtomic(gross)) return `${lead} the Plunko fee is more than 10% of what came out.${tail}`;
  if (effect.all && shares.post !== 0n) return `${lead} the withdrawal left shares behind.${tail}`;
  if (effect.requestedAtomic !== null) {
    const { low, high } = withdrawBand(effect.requestedAtomic);
    // Capped at the whole balance, less than asked is expected; more never is.
    if (!effect.all && gross < low) {
      return `${lead} only about $${dollars(gross)} would come out now, not $${dollars(effect.requestedAtomic)}. Try $${dollars(gross)} or less.${tail}`;
    }
    if (gross > high) return `${lead} the withdrawal took out more than the $${dollars(effect.requestedAtomic)} you asked for.${tail}`;
  }
  return null;
}

/** A simulation's watched accounts against a vault effect; a missing post-state is refused. */
export function vaultSimulatedProblem(watched: WatchedAccount[] | null, accounts: OwnerAccounts, effect: VaultEffect): string | null {
  if (!watched) return UNREADABLE_EFFECT;
  try {
    return vaultViewProblem(viewFromWatched(watched, accounts), effect, "simulation");
  } catch (error) {
    if (error instanceof BalanceCheckError) return UNREADABLE_EFFECT;
    throw error;
  }
}
