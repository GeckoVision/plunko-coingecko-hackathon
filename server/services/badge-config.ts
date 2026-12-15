import { createHmac } from "node:crypto";

import { getBase58Encoder } from "@solana/kit";

import type { BadgeCluster, OnchainBadgeKind } from "../../shared/onchain-badges";
import { flag, type TradeEnv } from "./trade-config";

/**
 * The switch, the cluster and the money limits for on-chain badges. Read on every call, so a
 * change on the host takes effect without a rebuild. Everything fails closed: an unreadable
 * switch is off, an unreadable cluster is devnet, a broken cap is the default, and a missing
 * key or collection pauses minting.
 */
export type BadgeEnv = TradeEnv;

/** What one badge costs Plunko: rent, the Metaplex fee and the network fee (measured 9 Dec 2026). */
export const BADGE_COST_SOL = 0.003288;
export const DEFAULT_BADGE_DAILY_SOL = 0.1;
export const DEFAULT_BADGE_MIN_BALANCE_SOL = 0.01;
export const LAMPORTS_PER_SOL = 1_000_000_000;

/** KOBBY_BADGES_ENABLED: off unless set to on. The test runner (NODE_ENV=test) defaults it on. */
export function badgesEnabled(env: BadgeEnv = process.env): boolean {
  return flag(env.KOBBY_BADGES_ENABLED) ?? env.NODE_ENV === "test";
}

/** KOBBY_BADGE_CLUSTER: devnet unless it says exactly "mainnet". */
export function badgeCluster(env: BadgeEnv = process.env): BadgeCluster {
  return env.KOBBY_BADGE_CLUSTER === "mainnet" ? "mainnet" : "devnet";
}

/** KOBBY_BADGE_DAILY_SOL: a broken value is the default, and no value goes above the default. */
export function badgeDailySol(env: BadgeEnv = process.env): number {
  const raw = env.KOBBY_BADGE_DAILY_SOL?.trim();
  if (!raw) return DEFAULT_BADGE_DAILY_SOL;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_BADGE_DAILY_SOL;
  return Math.min(value, DEFAULT_BADGE_DAILY_SOL);
}

/** KOBBY_BADGE_MIN_BALANCE_SOL: a broken value is the default, and no value goes below it. */
export function badgeMinBalanceSol(env: BadgeEnv = process.env): number {
  const raw = env.KOBBY_BADGE_MIN_BALANCE_SOL?.trim();
  if (!raw) return DEFAULT_BADGE_MIN_BALANCE_SOL;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_BADGE_MIN_BALANCE_SOL;
  return Math.max(value, DEFAULT_BADGE_MIN_BALANCE_SOL);
}

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** KOBBY_BADGE_COLLECTION: the collection's address, or null while it is unset or unreadable. */
export function badgeCollection(env: BadgeEnv = process.env): string | null {
  const raw = env.KOBBY_BADGE_COLLECTION?.trim();
  if (!raw || !BASE58_ADDRESS.test(raw)) return null;
  try {
    return getBase58Encoder().encode(raw).length === 32 ? raw : null;
  } catch {
    return null;
  }
}

/** The node the minter talks to. Mainnet uses the server's own (possibly keyed) RPC URL. */
export function badgeRpcUrl(env: BadgeEnv = process.env): string {
  const own = env.KOBBY_BADGE_RPC_URL?.trim();
  if (own) return own;
  if (badgeCluster(env) === "mainnet") return env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
  return "https://api.devnet.solana.com";
}

/**
 * KOBBY_BADGE_MINTER_KEY: the hot key that signs and pays, as the 64-byte secret key in base58
 * or as the JSON array solana-keygen writes. Server only. The value is never logged, returned
 * or put in an error; an unreadable value reads as null and minting pauses.
 */
export function badgeMinterSecret(env: BadgeEnv = process.env): Uint8Array | null {
  const raw = env.KOBBY_BADGE_MINTER_KEY?.trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length !== 64) return null;
      if (!parsed.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return null;
      return Uint8Array.from(parsed as number[]);
    }
    const bytes = new Uint8Array(getBase58Encoder().encode(raw));
    return bytes.length === 64 ? bytes : null;
  } catch {
    return null;
  }
}

/** KOBBY_BADGE_SEED_SECRET: 32 bytes as 64 hex characters. Not a signing key; it never rotates. */
export function badgeSeedSecret(env: BadgeEnv = process.env): Uint8Array | null {
  const raw = env.KOBBY_BADGE_SEED_SECRET?.trim();
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) return null;
  return Uint8Array.from(Buffer.from(raw, "hex"));
}

/**
 * The 32-byte seed of one badge's address: HMAC-SHA256(secret, "plunko-badge:v1:<kind>:<wallet>").
 * One wallet and one kind always give the same address, so a second create fails on-chain and
 * "already there?" is one account read. No database.
 */
export function badgeAssetSeed(secret: Uint8Array, kind: OnchainBadgeKind, wallet: string): Uint8Array {
  return new Uint8Array(createHmac("sha256", secret).update(`plunko-badge:v1:${kind}:${wallet}`).digest());
}
