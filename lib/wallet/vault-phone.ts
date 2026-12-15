import { QUEUE_ACK_MISSING, vaultByAddress, type KaminoVault, type VaultPreparation, type VaultRequest } from "../../shared/vault";
import { PLUNKO_EARNINGS_FEE_PCT } from "../../shared/earnings-fee";
import { PHONE_TREASURY_WALLET, PHONE_VAULT_POLICY } from "./phone-policy";
import { PHONE_SIMULATION_FAILED, PHONE_SIMULATION_UNAVAILABLE, type PhoneSimulator } from "./trade-phone";
import { watchList } from "./trade-balances";
import { ownerAta, requiredStaticAccounts, type TradeGuardResult } from "./trade-guard";
import { STATIC_ACCOUNT_REFUSAL, type CompiledForCheck, type TradeCheck } from "./trade-send";
import { vaultOwnerAccounts, vaultSimulatedProblem, type VaultEffect } from "./vault-balances";
import { guardVault } from "./vault-guard";

/**
 * The phone's check for a vault deposit or withdraw, handed to `compileAndCheck` /
 * `signAndSendWithTables` (lib/wallet/trade-send.ts) as its `check`. Like `phoneCheck` for
 * trades it has no policy parameter: the policy is PHONE_VAULT_POLICY, compiled into the app.
 *
 * In order, all on the phone: the server's preparation must match what the user asked (same
 * action, wallet, vault, deposit amount); the vault guard runs on the DECOMPILED instructions
 * of the phone's own compile with its measured size; every key is static (the server names no
 * lookup table); then the phone RPC simulates the exact wire bytes and what would move in the
 * owner's accounts is held to the vault effect rule (lib/wallet/vault-balances.ts).
 *
 * A withdraw may carry Plunko's earnings fee. The amount comes from the server (it read the
 * saver's earnings), but the phone holds it to its own rules: the percentage must be the compiled
 * PLUNKO_EARNINGS_FEE_PCT, the bytes must carry exactly that amount to the treasury's USDC account
 * (the guard), the simulation must show it is at most 10% of what came out, and when the build
 * pins a treasury (EXPO_PUBLIC_PLUNKO_TREASURY_WALLET) the fee may go nowhere else.
 */

export type VaultDeviceReads = { simulate?: PhoneSimulator };

const MISMATCH = "The server prepared a different vault action than the one you asked for.";
const FEE_MISMATCH = "The Plunko fee in this withdrawal is not the one this app charges, so Plunko won't ask your wallet to sign it.";

function preparedAmount(request: VaultRequest, prepared: VaultPreparation): string | null {
  if (request.action === "deposit" && prepared.action === "deposit") return prepared.atomic === request.atomic ? request.atomic : null;
  if (request.action === "withdraw" && prepared.action === "withdraw") {
    // The share count can only come from the server (it read the share price); the simulation
    // below ties it to the dollars the user asked for.
    if (request.all && !prepared.all) return null;
    return prepared.shares;
  }
  return null;
}

/** What one transaction may move, from the request and the shares the guard tied to the bytes. */
export function vaultEffectFor(request: VaultRequest, prepared: VaultPreparation, vault: KaminoVault): VaultEffect | null {
  if (request.action === "deposit") return { action: "deposit", vault, atomic: BigInt(request.atomic) };
  if (prepared.action !== "withdraw" || !prepared.shares) return null;
  const requestedAtomic = request.all || request.amountUsd === null ? null : BigInt(Math.round(request.amountUsd * 1e6));
  const feeAtomic = prepared.plunkoFee ? BigInt(prepared.plunkoFee.atomic) : 0n;
  return { action: "withdraw", vault, shares: BigInt(prepared.shares), requestedAtomic, all: request.all || prepared.all, feeAtomic };
}

export function vaultPhoneCheck(request: VaultRequest, prepared: VaultPreparation, reads: VaultDeviceReads): TradeCheck {
  return async (compiled: CompiledForCheck): Promise<TradeGuardResult> => {
    if (!prepared.ok) return { ok: false, reason: prepared.reason ?? "The server did not prepare this transaction." };
    if (prepared.action !== request.action || prepared.owner !== request.owner || prepared.vault !== request.vault) return { ok: false, reason: MISMATCH };
    const vault = vaultByAddress(request.vault);
    if (!vault || !PHONE_VAULT_POLICY.vaults.includes(vault.address)) return { ok: false, reason: "This vault is not one Plunko saves in." };
    // A deposit into a vault that can queue withdrawals needs the user's own tick, whatever the server prepared.
    if (request.action === "deposit" && vault.queueWarning && request.queueAcknowledged !== true) return { ok: false, reason: QUEUE_ACK_MISSING };
    if (prepared.groups.length !== 1 || compiled.groups.length !== 1) return { ok: false, reason: "A vault deposit or withdrawal is one transaction." };
    if (prepared.groups[0].simulation?.ok !== true) return { ok: false, reason: "The transaction did not pass its simulation, so Plunko won't ask your wallet to sign." };
    const amount = preparedAmount(request, prepared);
    if (!amount) return { ok: false, reason: MISMATCH };
    const fee = prepared.action === "withdraw" ? (prepared.plunkoFee ?? null) : null;
    if (fee && fee.pct !== PLUNKO_EARNINGS_FEE_PCT) return { ok: false, reason: FEE_MISMATCH };
    if (fee && PHONE_TREASURY_WALLET !== null && fee.treasury !== PHONE_TREASURY_WALLET) return { ok: false, reason: FEE_MISMATCH };
    const guard = await guardVault(
      {
        action: request.action,
        owner: request.owner,
        vault: vault.address,
        amount,
        groups: compiled.groups,
        transactionBytes: compiled.transactionBytes,
        lookupTables: prepared.groups.map((group) => group.addressLookupTableAddresses ?? []),
        fee: fee ? { atomic: fee.atomic, treasury: fee.treasury } : null,
      },
      PHONE_VAULT_POLICY,
    );
    if (!guard.ok) return guard;
    try {
      const keys = new Set(compiled.staticAccounts?.[0] ?? []);
      const pinned = [request.owner, await ownerAta(request.owner, vault.tokenMint), await ownerAta(request.owner, vault.sharesMint), vault.address];
      for (const account of [...requiredStaticAccounts(compiled.groups[0]), ...pinned]) {
        if (!keys.has(account)) return { ok: false, reason: STATIC_ACCOUNT_REFUSAL };
      }
      if (!reads.simulate || compiled.wireTransactions?.length !== 1) return { ok: false, reason: PHONE_SIMULATION_UNAVAILABLE };
      const effect = vaultEffectFor(request, prepared, vault);
      if (!effect) return { ok: false, reason: PHONE_SIMULATION_UNAVAILABLE };
      const accounts = await vaultOwnerAccounts(request.owner, vault);
      let run;
      try {
        run = await reads.simulate(compiled.wireTransactions[0], watchList(accounts));
      } catch {
        return { ok: false, reason: PHONE_SIMULATION_UNAVAILABLE };
      }
      if (!run.ok) return { ok: false, reason: PHONE_SIMULATION_FAILED };
      const moved = vaultSimulatedProblem(run.watched, accounts, effect);
      if (moved) return { ok: false, reason: moved };
    } catch {
      return { ok: false, reason: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it." };
    }
    return { ok: true };
  };
}
