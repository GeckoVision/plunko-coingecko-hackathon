import {
  DEFAULT_TRADE_MAX_USD,
  MAX_FEE_BPS,
  overCap,
  TRADE_POOLS,
  TRADE_TOKENS,
  type TradeAction,
  type TradePolicy,
  VAULT_TOTAL_CEILING_USD,
  VAULT_TOTAL_DEFAULT_USD,
} from "../../shared/trade";
import type { VaultPart } from "../../shared/vault";

// One home for these in shared/trade.ts (the phone guard reads them too); re-exported for callers.
export { DEFAULT_TRADE_MAX_USD, MAX_FEE_BPS, overCap, VAULT_TOTAL_CEILING_USD, VAULT_TOTAL_DEFAULT_USD };

/**
 * The kill switch and the per-transaction cap for swap, open and close.
 *
 * KOBBY_TRADE turns all three off ("off", "0", "false"); KOBBY_TRADE_SWAP / _OPEN / _CLOSE
 * override it per action, in either direction. KOBBY_TRADE_MAX_USD is the cap, default 50. It caps
 * swaps and positions only: vault deposits are held to a total (vaultTotalMaxUsd, below).
 * Read on every call so flipping an env var on the host takes effect without a rebuild.
 */

/** The environment the switches read: process.env, or a plain map in tests. */
export type TradeEnv = Readonly<Record<string, string | undefined>>;

const OFF = new Set(["off", "0", "false", "no"]);
const ON = new Set(["on", "1", "true", "yes"]);

const ACTION_ENV: Record<TradeAction, string> = {
  swap: "KOBBY_TRADE_SWAP",
  open: "KOBBY_TRADE_OPEN",
  close: "KOBBY_TRADE_CLOSE",
};

export function flag(value: string | undefined): boolean | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return null;
  if (OFF.has(normalized)) return false;
  if (ON.has(normalized)) return true;
  // An unreadable value switches trading off rather than guessing.
  return false;
}

export function tradeEnabled(action: TradeAction, env: TradeEnv = process.env): boolean {
  const perAction = flag(env[ACTION_ENV[action]]);
  if (perAction !== null) return perAction;
  return flag(env.KOBBY_TRADE) ?? true;
}

/**
 * Kamino vault deposit and withdraw: KOBBY_VAULT_ENABLED. Off unless set to on, so production
 * stays off until the founder flips it; the test runner (NODE_ENV=test) defaults it on.
 * An unreadable value is off. Independent of KOBBY_TRADE.
 */
export function vaultEnabled(env: TradeEnv = process.env): boolean {
  return flag(env.KOBBY_VAULT_ENABLED) ?? env.NODE_ENV === "test";
}

/**
 * The higher-yield vault (RWA USDC) has its own switch on top of KOBBY_VAULT_ENABLED:
 * KOBBY_VAULT_HIGHER_ENABLED, on only when it reads exactly "on". Unset, empty or anything else
 * is off, in tests too: a vault where withdrawals can queue is never on by default.
 */
export function vaultHigherEnabled(env: TradeEnv = process.env): boolean {
  return vaultEnabled(env) && env.KOBBY_VAULT_HIGHER_ENABLED?.trim().toLowerCase() === "on";
}

/** Whether deposits and withdrawals are on for one vault part. */
export function vaultPartEnabled(part: VaultPart, env: TradeEnv = process.env): boolean {
  return part === "higher" ? vaultHigherEnabled(env) : vaultEnabled(env);
}

// The words live in shared/vault.ts so the app can recognise the refusal and say it plainly.
export { VAULT_HIGHER_OFF_REASON, VAULT_OFF_REASON } from "../../shared/vault";

export function tradeMaxUsd(env: TradeEnv = process.env): number {
  const raw = env.KOBBY_TRADE_MAX_USD?.trim();
  if (!raw) return DEFAULT_TRADE_MAX_USD;
  const value = Number(raw);
  // A broken cap must never become "no cap": fall back to the default, never above it.
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_TRADE_MAX_USD;
  return Math.min(value, DEFAULT_TRADE_MAX_USD);
}

/**
 * The TOTAL a saver may hold across both pinned Kamino vaults, in US dollars:
 * KOBBY_VAULT_TOTAL_MAX_USD, default VAULT_TOTAL_DEFAULT_USD (500). Any value in
 * (0, VAULT_TOTAL_CEILING_USD] is taken as is; above the ceiling it is held at the ceiling.
 * Separate from KOBBY_TRADE_MAX_USD, which still caps each swap and position at $50.
 */
export function vaultTotalMaxUsd(env: TradeEnv = process.env): number {
  const raw = env.KOBBY_VAULT_TOTAL_MAX_USD?.trim();
  if (!raw) return VAULT_TOTAL_DEFAULT_USD;
  const value = Number(raw);
  // A broken cap must never become "no cap": fall back to the default, never above the ceiling.
  if (!Number.isFinite(value) || value <= 0) return VAULT_TOTAL_DEFAULT_USD;
  return Math.min(value, VAULT_TOTAL_CEILING_USD);
}

export const TRADE_OFF_REASON = "Buying from the app is switched off right now. Nothing was prepared.";

export function overCapReason(capUsd: number): string {
  return `Plunko prepares at most $${capUsd.toFixed(2)} per transaction. Choose a smaller amount.`;
}

export type TradeFee = { bps: number; owner: string | null };

export class TradeFeeConfigError extends Error {}

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Plunko's swap fee. KOBBY_FEE_BPS (default 0) is taken by Jupiter on the swap's USDC leg and
 * paid to the USDC account of KOBBY_FEE_OWNER. A fee above 0 with no readable owner, or a
 * value that isn't a whole number from 0 to MAX_FEE_BPS, is a configuration error: swaps are
 * refused rather than prepared with a fee nobody declared.
 */
export function tradeFee(env: TradeEnv = process.env): TradeFee {
  const raw = env.KOBBY_FEE_BPS?.trim();
  const owner = env.KOBBY_FEE_OWNER?.trim() || null;
  if (!raw) return { bps: 0, owner: null };
  const bps = Number(raw);
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_FEE_BPS) {
    throw new TradeFeeConfigError("The swap fee setting is not readable.");
  }
  if (bps === 0) return { bps: 0, owner: null };
  if (!owner || !BASE58_ADDRESS.test(owner)) throw new TradeFeeConfigError("The swap fee has no account to go to.");
  return { bps, owner };
}

/**
 * The server's own copy of the policy the guard enforces, read from its environment. The phone
 * passes its bundled copy instead; neither ever reads the other's.
 */
export function serverTradePolicy(env: TradeEnv = process.env): TradePolicy {
  const fee = tradeFee(env);
  return {
    capUsd: tradeMaxUsd(env),
    platformFeeBps: fee.bps,
    feeOwner: fee.owner,
    pools: TRADE_POOLS.map((pool) => pool.address),
    mints: Object.values(TRADE_TOKENS).map((token) => token.mint),
  };
}
