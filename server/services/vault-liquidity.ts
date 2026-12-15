import { PublicKey, type Connection } from "@solana/web3.js";

import { BalanceCheckError, tokenAmount } from "../../lib/wallet/trade-balances";
import { ownerAta } from "../../lib/wallet/trade-guard";
import { KAMINO_VAULTS, usdcForShares, VAULT_PARTS, type KaminoVault, type VaultInstant, type VaultPart, type VaultPosition, type VaultRate, type VaultRates } from "../../shared/vault";
import { publicErrorMessage } from "../_core/errors";
import { decimalField, isRecord, kaminoGet, KaminoApiError, numberField, type KaminoFetch } from "./kamino-api";

/**
 * How much of a Kamino vault could leave right now, the vault's share price, and one wallet's
 * position in it. Read from Kamino's public API (metrics, allocations, reserve metrics) and,
 * for the wallet's shares, from Solana itself.
 *
 * instant = vault idle cash + for each reserve the vault supplies, min(the vault's supply there,
 * the reserve's unlent cash). An upper bound: a reserve's unlent cash is shared with every
 * other depositor in it.
 *
 * Cached 60 s per vault. When Kamino fails, the last good answer is served for up to 15 minutes
 * marked `stale`; after that the answer is `ok: false`.
 */

export const INSTANT_TTL_MS = 60_000;
export const INSTANT_STALE_MS = 15 * 60_000;
export const INSTANT_UNAVAILABLE = "Plunko couldn't read how much can come out of the vault right now.";

export type VaultLiquidityDeps = { fetch: KaminoFetch; now: () => number };

export function defaultLiquidityDeps(): VaultLiquidityDeps {
  return { fetch: globalThis.fetch as unknown as KaminoFetch, now: Date.now };
}

export type VaultMetrics = { tokensPerShare: string; sharePrice: number; tokensAvailableUsd: number; tokensInvestedUsd: number; queuedUsd: number };

export async function fetchVaultMetrics(fetch: KaminoFetch, vault: KaminoVault): Promise<VaultMetrics> {
  const raw = await kaminoGet(fetch, `/kvaults/vaults/${vault.address}/metrics`, "vault metrics");
  if (!isRecord(raw)) throw new KaminoApiError("Kamino vault metrics are not an object.");
  const tokensPerShare = decimalField(raw, "tokensPerShare", "vault metrics");
  const perShare = Number(tokensPerShare);
  // A share of a USDC lending vault is worth a little over 1 USDC; anything far from that is not a price.
  if (!/^\d+(\.\d+)?$/.test(tokensPerShare) || !(perShare >= 0.5 && perShare <= 10)) {
    throw new KaminoApiError("Kamino's share price for the vault is not plausible.");
  }
  return {
    tokensPerShare,
    sharePrice: numberField(raw, "sharePrice", "vault metrics"),
    tokensAvailableUsd: Math.max(0, numberField(raw, "tokensAvailableUsd", "vault metrics")),
    tokensInvestedUsd: Math.max(0, numberField(raw, "tokensInvestedUsd", "vault metrics")),
    queuedUsd: raw.queuedUsd == null ? 0 : Math.max(0, numberField(raw, "queuedUsd", "vault metrics")),
  };
}

type Allocation = { reserve: string; market: string; suppliedUsd: number };

async function fetchAllocations(fetch: KaminoFetch, vault: KaminoVault): Promise<{ asOf: string; allocations: Allocation[] }> {
  const raw = await kaminoGet(fetch, `/kvaults/vaults/${vault.address}/allocations`, "vault allocations");
  if (!isRecord(raw) || !Array.isArray(raw.allocations)) throw new KaminoApiError("Kamino vault allocations are not readable.");
  const allocations = raw.allocations.map((entry) => {
    if (!isRecord(entry) || typeof entry.reserve !== "string" || typeof entry.market !== "string") {
      throw new KaminoApiError("A Kamino vault allocation is not readable.");
    }
    return { reserve: entry.reserve, market: entry.market, suppliedUsd: Math.max(0, numberField(entry, "suppliedUsd", "vault allocation")) };
  });
  return { asOf: typeof raw.asOf === "string" ? raw.asOf : new Date().toISOString(), allocations };
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function fetchUnlent(fetch: KaminoFetch, market: string): Promise<Map<string, number>> {
  if (!BASE58.test(market)) throw new KaminoApiError("A Kamino market address is not readable.");
  const raw = await kaminoGet(fetch, `/kamino-market/${market}/reserves/metrics`, "reserve metrics");
  if (!Array.isArray(raw)) throw new KaminoApiError("Kamino reserve metrics are not a list.");
  const unlent = new Map<string, number>();
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.reserve !== "string") continue;
    const free = numberField(entry, "totalSupplyUsd", "reserve metrics") - numberField(entry, "totalBorrowUsd", "reserve metrics");
    unlent.set(entry.reserve, Math.max(0, free));
  }
  return unlent;
}

type InstantOk = Extract<VaultInstant, { ok: true }>;

/** One fresh read of the instant figure, no cache. */
export async function readVaultInstant(deps: VaultLiquidityDeps, part: VaultPart): Promise<InstantOk> {
  const vault = KAMINO_VAULTS[part];
  const [metrics, { asOf, allocations }] = await Promise.all([fetchVaultMetrics(deps.fetch, vault), fetchAllocations(deps.fetch, vault)]);
  const markets = new Map<string, Map<string, number>>();
  let instant = metrics.tokensAvailableUsd;
  for (const allocation of allocations) {
    if (!markets.has(allocation.market)) markets.set(allocation.market, await fetchUnlent(deps.fetch, allocation.market));
    // A reserve Kamino doesn't list counts as nothing available: the figure errs low.
    const free = markets.get(allocation.market)?.get(allocation.reserve) ?? 0;
    instant += Math.min(allocation.suppliedUsd, free);
  }
  const tvl = metrics.tokensAvailableUsd + metrics.tokensInvestedUsd;
  return {
    ok: true,
    part,
    vault: vault.address,
    instantUsd: instant,
    instantPct: tvl > 0 ? instant / tvl : 0,
    tvlUsd: tvl,
    idleUsd: metrics.tokensAvailableUsd,
    queuedUsd: metrics.queuedUsd,
    asOf,
    readAt: new Date(deps.now()).toISOString(),
    stale: false,
    source: "Kamino API",
  };
}

const lastGood = new Map<VaultPart, { value: InstantOk; at: number }>();

/** Test hook: forget every cached figure. */
export function clearVaultInstantCache(): void {
  lastGood.clear();
}

export async function vaultInstant(part: VaultPart, deps: VaultLiquidityDeps = defaultLiquidityDeps()): Promise<VaultInstant> {
  const now = deps.now();
  const good = lastGood.get(part);
  if (good && now - good.at < INSTANT_TTL_MS) return good.value;
  try {
    const value = await readVaultInstant(deps, part);
    lastGood.set(part, { value, at: now });
    return value;
  } catch (error) {
    publicErrorMessage(error, INSTANT_UNAVAILABLE, "vault instant");
    if (good && now - good.at <= INSTANT_STALE_MS) return { ...good.value, stale: true };
    return { ok: false, reason: INSTANT_UNAVAILABLE };
  }
}

// ---- rates: today and the last 90 days, for the mix chooser --------------------------------

export const RATES_TTL_MS = 10 * 60_000;
export const RATES_STALE_MS = 60 * 60_000;
export const RATES_UNAVAILABLE = "Plunko couldn't read the vaults' rates from Kamino right now.";

/** A Kamino APY field (a fraction, "0.0438") as a percent, held to a plausible band for a USDC lending vault. */
function ratePct(raw: Record<string, unknown>, key: string): number {
  const pct = numberField(raw, key, "vault metrics") * 100;
  if (!(pct >= 0 && pct <= 100)) throw new KaminoApiError(`Kamino's ${key} for the vault is not plausible.`);
  return Math.round(pct * 100) / 100;
}

/**
 * One vault's rates from its metrics: "today" is Kamino's realized rate over the last 24 hours
 * (apy24h), "last 90 days" its realized 90-day rate (apy90d). Both net of the vault's fee.
 */
export async function fetchVaultRate(fetch: KaminoFetch, vault: KaminoVault): Promise<VaultRate> {
  const raw = await kaminoGet(fetch, `/kvaults/vaults/${vault.address}/metrics`, "vault metrics");
  if (!isRecord(raw)) throw new KaminoApiError("Kamino vault metrics are not an object.");
  return { todayPct: ratePct(raw, "apy24h"), last90dPct: ratePct(raw, "apy90d") };
}

type RatesOk = Extract<VaultRates, { ok: true }>;
let lastRates: { value: RatesOk; at: number } | null = null;

/** Test hook: forget the cached rates. */
export function clearVaultRatesCache(): void {
  lastRates = null;
}

/** Both vaults' rates. Cached 10 min; the last good answer up to an hour, marked stale; then ok: false. */
export async function vaultRates(deps: VaultLiquidityDeps = defaultLiquidityDeps()): Promise<VaultRates> {
  const now = deps.now();
  if (lastRates && now - lastRates.at < RATES_TTL_MS) return lastRates.value;
  try {
    const rates = await Promise.all(VAULT_PARTS.map((part) => fetchVaultRate(deps.fetch, KAMINO_VAULTS[part])));
    const parts = Object.fromEntries(VAULT_PARTS.map((part, index) => [part, rates[index]])) as Record<VaultPart, VaultRate>;
    const value: RatesOk = { ok: true, parts, readAt: new Date(now).toISOString(), stale: false, source: "Kamino API" };
    lastRates = { value, at: now };
    return value;
  } catch (error) {
    publicErrorMessage(error, RATES_UNAVAILABLE, "vault rates");
    if (lastRates && now - lastRates.at <= RATES_STALE_MS) return { ...lastRates.value, stale: true };
    return { ok: false, reason: RATES_UNAVAILABLE };
  }
}

/** The wallet's share balance, read from its share token account on Solana (0 when it has none). */
export async function readShareBalance(connection: Connection, owner: string, vault: KaminoVault): Promise<bigint> {
  const shareAta = await ownerAta(owner, vault.sharesMint);
  const info = await connection.getAccountInfo(new PublicKey(shareAta), "confirmed");
  if (!info) return 0n;
  try {
    return tokenAmount({ lamports: BigInt(info.lamports), owner: info.owner.toBase58(), data: new Uint8Array(info.data) }, vault.sharesMint, owner);
  } catch (error) {
    if (error instanceof BalanceCheckError) throw new KaminoApiError("Your vault share account could not be read.");
    throw error;
  }
}

/**
 * What one wallet already holds across BOTH pinned vaults, in atomic USDC: each vault's share
 * balance read on Solana, converted at that vault's tokens per share the way a withdraw converts
 * it (usdcForShares, rounded down). A vault where the wallet holds no shares needs no price read.
 * Read whether or not a vault's switch is on: shares held in a switched-off vault still count.
 * Throws when any read fails; the deposit is then refused, never prepared without the total.
 */
export async function savedAcrossVaults(owner: string, deps: { connection: Connection; fetch: KaminoFetch }): Promise<bigint> {
  const parts = await Promise.all(
    VAULT_PARTS.map(async (part) => {
      const vault = KAMINO_VAULTS[part];
      // The sum is in USDC base units: a vault in any other unit would make it meaningless.
      if (vault.decimals !== 6) throw new KaminoApiError("A vault is not counted in USDC base units.");
      const shares = await readShareBalance(deps.connection, owner, vault);
      if (shares === 0n) return 0n;
      const metrics = await fetchVaultMetrics(deps.fetch, vault);
      return usdcForShares(shares, metrics.tokensPerShare);
    }),
  );
  return parts.reduce((sum, atomic) => sum + atomic, 0n);
}

export type VaultPositionDeps = VaultLiquidityDeps & { connection: Connection };

export async function vaultPosition(owner: string, part: VaultPart, deps: VaultPositionDeps): Promise<VaultPosition> {
  const vault = KAMINO_VAULTS[part];
  try {
    const [shares, metrics] = await Promise.all([readShareBalance(deps.connection, owner, vault), fetchVaultMetrics(deps.fetch, vault)]);
    const usdc = usdcForShares(shares, metrics.tokensPerShare);
    return {
      ok: true,
      part,
      vault: vault.address,
      owner,
      shares: shares.toString(),
      usdcAtomic: usdc.toString(),
      valueUsd: Number(usdc) / 10 ** vault.decimals,
      tokensPerShare: metrics.tokensPerShare,
      readAt: new Date(deps.now()).toISOString(),
    };
  } catch (error) {
    return { ok: false, reason: publicErrorMessage(error, "Plunko couldn't read your vault savings right now.", "vault position") };
  }
}
