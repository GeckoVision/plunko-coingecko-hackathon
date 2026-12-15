import { getAddressDecoder } from "@solana/kit";

import { WSOL_MINT } from "../../shared/trade";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./claim-guard";
import { MAX_PRIORITY_FEE_LAMPORTS } from "./trade-guard";

/**
 * What a transaction MOVES in the owner's own accounts, checked against what was declared.
 * One pure module, used by the server (its simulation), the phone (its own simulation of the
 * exact message it hands the wallet) and the phone again after landing (the confirmed
 * transaction's balances). A route that simulates cleanly can still take more than it says,
 * so every path refuses when:
 * - swap: more leaves than the declared input, or less arrives than the declared minimum;
 * - open: more leaves than the declared amounts plus the position and price-range rent;
 * - close: anything leaves beyond network fees.
 *
 * SOL is counted as the wallet's lamports plus its wrapped-SOL account's lamports, so a
 * wrap/unwrap inside the transaction nets out. Rent paid into a token account the transaction
 * creates for the owner stays the owner's and is allowed.
 */

/** One signature's base fee plus the highest priority fee the guard lets through. */
export const FEE_ALLOWANCE_LAMPORTS = BigInt(MAX_PRIORITY_FEE_LAMPORTS + 5_000);

export const UNREADABLE_EFFECT =
  "Plunko couldn't read what this transaction would move in your wallet, so it won't ask your wallet to sign it. Nothing was sent.";

export class BalanceCheckError extends Error {}

/** An account as the node reported it: before (getMultipleAccounts) or after (simulation). */
export type AccountState = { lamports: bigint; owner: string; data: Uint8Array };
export type WatchedAccount = { address: string; pre: AccountState | null; post: AccountState | null };

export type OwnerAccounts = {
  owner: string;
  wsolAta: string;
  /** Token accounts by mint (USDC, JitoSOL...). wSOL is counted as SOL, never here. */
  tokenAtas: Record<string, string>;
};

/** Every address to watch, in a stable order. */
export function watchList(accounts: OwnerAccounts): string[] {
  return [accounts.owner, accounts.wsolAta, ...Object.values(accounts.tokenAtas)];
}

/** Before and after, for SOL (wallet + wSOL account) and each watched token, plus created rent. */
export type BalanceView = {
  solPre: bigint;
  solPost: bigint;
  tokens: Record<string, { pre: bigint; post: bigint }>;
  /** Rent the transaction put into token accounts it created for the owner (still the owner's). */
  createdRent: bigint;
};

type Side = "pre" | "post";

function stateOf(watched: WatchedAccount[], address: string, side: Side): AccountState | null {
  const entry = watched.find((account) => account.address === address);
  if (!entry) throw new BalanceCheckError("An account Plunko needs to watch was not in the simulation.");
  return entry[side];
}

const addressDecoder = getAddressDecoder();

/** The token balance of an owner's account for `mint`; a missing account holds 0. */
export function tokenAmount(state: AccountState | null, mint: string, owner: string): bigint {
  if (!state) return 0n;
  if (state.owner !== TOKEN_PROGRAM_ID && state.owner !== TOKEN_2022_PROGRAM_ID) {
    throw new BalanceCheckError("A watched token account is not a token account.");
  }
  if (state.data.length < 72) throw new BalanceCheckError("A watched token account is too short to read.");
  const accountMint = addressDecoder.decode(state.data.subarray(0, 32));
  const accountOwner = addressDecoder.decode(state.data.subarray(32, 64));
  if (accountMint !== mint || accountOwner !== owner) throw new BalanceCheckError("A watched token account belongs to someone else.");
  return new DataView(state.data.buffer, state.data.byteOffset, state.data.byteLength).getBigUint64(64, true);
}

/** A simulation's watched accounts as a BalanceView. Throws BalanceCheckError when unreadable. */
export function viewFromWatched(watched: WatchedAccount[], accounts: OwnerAccounts): BalanceView {
  const sol = (side: Side) => (stateOf(watched, accounts.owner, side)?.lamports ?? 0n) + (stateOf(watched, accounts.wsolAta, side)?.lamports ?? 0n);
  const tokens: BalanceView["tokens"] = {};
  let createdRent = 0n;
  for (const [mint, address] of Object.entries(accounts.tokenAtas)) {
    const pre = stateOf(watched, address, "pre");
    const post = stateOf(watched, address, "post");
    tokens[mint] = { pre: tokenAmount(pre, mint, accounts.owner), post: tokenAmount(post, mint, accounts.owner) };
    if (!pre && post) createdRent += post.lamports;
  }
  return { solPre: sol("pre"), solPost: sol("post"), tokens, createdRent };
}

/** A token balance as getTransaction's meta reports it. */
export type LandedTokenBalance = { accountIndex: number; mint: string; owner?: string | null; amount: string };

/** What a confirmed transaction's meta says about balances, with the message's full key list. */
export type LandedBalances = {
  /** Static keys, then lookup-loaded writable, then lookup-loaded readonly: the meta's index order. */
  accountKeys: string[];
  preBalances: readonly bigint[];
  postBalances: readonly bigint[];
  preTokenBalances: readonly LandedTokenBalance[];
  postTokenBalances: readonly LandedTokenBalance[];
};

/**
 * A landed transaction's meta as a BalanceView. An owner account the transaction never named
 * did not change; a token entry for a watched account that names another mint or owner is
 * refused as unreadable.
 */
export function viewFromLanded(landed: LandedBalances, accounts: OwnerAccounts): BalanceView {
  const { accountKeys, preBalances, postBalances } = landed;
  if (preBalances.length !== accountKeys.length || postBalances.length !== accountKeys.length) {
    throw new BalanceCheckError("The confirmed transaction's balances don't line up with its accounts.");
  }
  const indexOf = (address: string) => accountKeys.indexOf(address);
  const ownerAt = indexOf(accounts.owner);
  if (ownerAt < 0) throw new BalanceCheckError("The confirmed transaction doesn't name your wallet.");
  const lamports = (address: string, side: Side) => {
    const at = indexOf(address);
    if (at < 0) return null;
    return side === "pre" ? preBalances[at] : postBalances[at];
  };
  const sol = (side: Side) => (lamports(accounts.owner, side) ?? 0n) + (lamports(accounts.wsolAta, side) ?? 0n);
  const tokenOf = (list: readonly LandedTokenBalance[], at: number, mint: string): bigint => {
    const entry = list.find((balance) => balance.accountIndex === at);
    if (!entry) return 0n;
    if (entry.mint !== mint || (entry.owner && entry.owner !== accounts.owner)) {
      throw new BalanceCheckError("A watched token account belongs to someone else.");
    }
    if (!/^\d+$/.test(entry.amount)) throw new BalanceCheckError("A token balance is not a whole number.");
    return BigInt(entry.amount);
  };
  const tokens: BalanceView["tokens"] = {};
  let createdRent = 0n;
  for (const [mint, address] of Object.entries(accounts.tokenAtas)) {
    const at = indexOf(address);
    if (at < 0) {
      tokens[mint] = { pre: 0n, post: 0n };
      continue;
    }
    tokens[mint] = { pre: tokenOf(landed.preTokenBalances, at, mint), post: tokenOf(landed.postTokenBalances, at, mint) };
    if (preBalances[at] === 0n && postBalances[at] > 0n) createdRent += postBalances[at];
  }
  return { solPre: sol("pre"), solPost: sol("post"), tokens, createdRent };
}

function tokenDelta(view: BalanceView, mint: string): bigint {
  const entry = view.tokens[mint];
  if (!entry) throw new BalanceCheckError("Plunko isn't watching the token account this check needs.");
  return entry.post - entry.pre;
}

/** Where the effect was measured: the words change, the rule does not. */
export type EffectSource = "simulation" | "landed";

function words(source: EffectSource) {
  return source === "simulation"
    ? { lead: "In simulation", tail: " Nothing was sent." }
    : { lead: "On chain", tail: "" };
}

export type SwapEffect = { inputMint: string; outputMint: string; inAmount: bigint; minimumOut: bigint };
export type OpenEffect = { usdcMint: string; amountX: bigint; amountY: bigint; rentLamports: bigint };
export type CloseEffect = { usdcMint: string };

export type TradeEffect = ({ action: "swap" } & SwapEffect) | ({ action: "open" } & OpenEffect) | ({ action: "close" } & CloseEffect);

export function swapViewProblem(view: BalanceView, swap: SwapEffect, source: EffectSource = "simulation"): string | null {
  const { lead, tail } = words(source);
  const allowance = FEE_ALLOWANCE_LAMPORTS + view.createdRent;
  const solChange = view.solPost - view.solPre;
  if (swap.inputMint === WSOL_MINT) {
    if (-solChange > swap.inAmount + allowance) return `${lead} the swap took more SOL from your wallet than you asked to spend.${tail}`;
  } else {
    if (-tokenDelta(view, swap.inputMint) > swap.inAmount) return `${lead} the swap took more from your wallet than you asked to spend.${tail}`;
    if (swap.outputMint !== WSOL_MINT && -solChange > allowance) return `${lead} the swap took SOL from your wallet beyond network fees.${tail}`;
  }
  const received = swap.outputMint === WSOL_MINT ? solChange + allowance : tokenDelta(view, swap.outputMint);
  if (received < swap.minimumOut) return `${lead} the swap returned less than its stated minimum.${tail}`;
  return null;
}

export function openViewProblem(view: BalanceView, open: OpenEffect, source: EffectSource = "simulation"): string | null {
  const { lead, tail } = words(source);
  const allowance = FEE_ALLOWANCE_LAMPORTS + open.rentLamports + view.createdRent;
  const solSpent = view.solPre - view.solPost;
  if (solSpent > open.amountX + allowance) return `${lead} opening the position took more SOL than it declared plus rent and fees.${tail}`;
  if (-tokenDelta(view, open.usdcMint) > open.amountY) return `${lead} opening the position took more USDC than it declared.${tail}`;
  return null;
}

export function closeViewProblem(view: BalanceView, close: CloseEffect, source: EffectSource = "simulation"): string | null {
  const { lead, tail } = words(source);
  const solSpent = view.solPre - view.solPost;
  if (solSpent > FEE_ALLOWANCE_LAMPORTS + view.createdRent) return `${lead} closing the position took SOL from your wallet beyond network fees.${tail}`;
  if (tokenDelta(view, close.usdcMint) < 0n) return `${lead} closing the position took USDC from your wallet.${tail}`;
  return null;
}

/**
 * The one rule for an effect, wherever the view came from. Any watched token the action does
 * not use must not go down at all (the phone watches every listed token, not only the pair).
 */
export function effectProblem(view: BalanceView, effect: TradeEffect, source: EffectSource): string | null {
  const involved = effect.action === "swap" ? [effect.inputMint, effect.outputMint] : [effect.usdcMint];
  for (const [mint, entry] of Object.entries(view.tokens)) {
    if (!involved.includes(mint) && entry.post < entry.pre) {
      const { lead, tail } = words(source);
      return `${lead} the transaction took a token from your wallet that this action doesn't use.${tail}`;
    }
  }
  if (effect.action === "swap") return swapViewProblem(view, effect, source);
  if (effect.action === "open") return openViewProblem(view, effect, source);
  return closeViewProblem(view, effect, source);
}

function guarded(check: () => string | null): string | null {
  try {
    return check();
  } catch (error) {
    if (error instanceof BalanceCheckError) return UNREADABLE_EFFECT;
    throw error;
  }
}

/** A simulation's watched accounts against an effect; a missing post-state is refused. */
export function simulatedEffectProblem(watched: WatchedAccount[] | null, accounts: OwnerAccounts, effect: TradeEffect): string | null {
  if (!watched) return UNREADABLE_EFFECT;
  return guarded(() => effectProblem(viewFromWatched(watched, accounts), effect, "simulation"));
}

// The server's existing entry points, unchanged in behaviour.

export function swapBalanceProblem(watched: WatchedAccount[] | null, accounts: OwnerAccounts, swap: SwapEffect): string | null {
  return simulatedEffectProblem(watched, accounts, { action: "swap", ...swap });
}

export function openBalanceProblem(watched: WatchedAccount[] | null, accounts: OwnerAccounts, open: OpenEffect): string | null {
  return simulatedEffectProblem(watched, accounts, { action: "open", ...open });
}

export function closeBalanceProblem(watched: WatchedAccount[] | null, accounts: OwnerAccounts, close: CloseEffect): string | null {
  return simulatedEffectProblem(watched, accounts, { action: "close", ...close });
}
