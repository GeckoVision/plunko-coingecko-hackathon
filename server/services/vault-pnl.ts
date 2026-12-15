import { KAMINO_VAULTS, type VaultPart } from "../../shared/vault";
import type { VaultPnl } from "../../shared/earnings";
import { publicErrorMessage } from "../_core/errors";
import { decimalField, isRecord, kaminoGet, KaminoApiError, type KaminoFetch } from "./kamino-api";

/**
 * One saver's record in one Kamino vault, from Kamino's own public per-user endpoint: what they
 * put in (cost basis), what it earned or lost (PnL) and what waits in the withdrawal queue, in
 * the vault's own token (USDC). Kamino also sends an oracle-priced `usd` figure; it is not used,
 * because "Worth now" is USDC at 1:1 and mixing the two printed a fake loss whenever USDC's
 * oracle price sat under $1 (audit, 12 Dec 2026). Kamino computes these from the vault's share price and the saver's own deposits and
 * withdrawals, so they hold across phones and reinstalls. Read-only and keyless.
 */
export type VaultPnlDeps = { fetch: KaminoFetch; now: () => number };

export function defaultVaultPnlDeps(): VaultPnlDeps {
  return { fetch: globalThis.fetch as unknown as KaminoFetch, now: Date.now };
}

/** The `token` figure of one PnL block: USDC for both Plunko vaults, so it reads as dollars 1:1. */
function usdcOf(record: Record<string, unknown>, key: string): number {
  const block = record[key];
  if (!isRecord(block)) throw new KaminoApiError(`Kamino PnL has no ${key}.`);
  const value = Number(decimalField(block, "token", `PnL ${key}`));
  if (!Number.isFinite(value)) throw new KaminoApiError(`Kamino PnL has an unreadable ${key}.`);
  return value;
}

export function parseVaultPnl(raw: unknown, part: VaultPart, readAt: string): VaultPnl {
  if (!isRecord(raw)) throw new KaminoApiError("Kamino PnL is not an object.");
  return {
    ok: true,
    part,
    costBasisUsd: usdcOf(raw, "totalCostBasis"),
    pnlUsd: usdcOf(raw, "totalPnl"),
    queuedUsd: Math.max(0, usdcOf(raw, "queuedValue")),
    readAt,
    source: "Kamino API",
  };
}

export async function vaultPnl(owner: string, part: VaultPart, deps: VaultPnlDeps): Promise<VaultPnl> {
  const vault = KAMINO_VAULTS[part];
  try {
    const raw = await kaminoGet(deps.fetch, `/kvaults/${vault.address}/users/${owner}/pnl`, "PnL");
    return parseVaultPnl(raw, part, new Date(deps.now()).toISOString());
  } catch (error) {
    return { ok: false, reason: publicErrorMessage(error, "Plunko couldn't read your earnings right now.", "vault pnl") };
  }
}
