import { createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";

import { COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../../lib/wallet/claim-guard";
import { viewFromWatched, watchList } from "../../lib/wallet/trade-balances";
import { ownerAta } from "../../lib/wallet/trade-guard";
import { vaultOwnerAccounts, vaultSimulatedProblem, type VaultEffect } from "../../lib/wallet/vault-balances";
import { guardVault } from "../../lib/wallet/vault-guard";
import type { SerializedInstruction } from "../../shared/portfolio";
import { USDC_MINT, type TradeGroup } from "../../shared/trade";
import {
  KAMINO_VAULTS,
  KOBBY_VAULT_POLICY,
  KVAULT_DATA_LENGTH,
  KVAULT_PROGRAM_ID,
  KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR,
  QUEUE_ACK_MISSING,
  sharesForUsdc,
  usdcForShares,
  VAULT_POSITION_UNREAD,
  vaultTotalFullReason,
  vaultTotalRoomReason,
  type KaminoVault,
  type VaultDepositPreparation,
  type VaultPart,
  type VaultPolicy,
  type VaultWithdrawPreparation,
} from "../../shared/vault";
import { publicErrorMessage, UserFacingError } from "../_core/errors";
import { kaminoPost, isRecord, type KaminoFetch } from "./kamino-api";
import { assertPublicKey, getConnection } from "./solana";
import { toAtomic } from "./swap";
import { VAULT_HIGHER_OFF_REASON, VAULT_OFF_REASON, vaultEnabled, vaultPartEnabled, vaultTotalMaxUsd, type TradeEnv } from "./trade-config";
import { isShareCreate, swapSharePayer } from "../../shared/relay-rent";
import { RELAY_NO_USDC_ACCOUNT, RELAY_UNAVAILABLE } from "../../shared/vault";
import { defaultRelayDeps, relayFeePayer } from "./relay";
import { deserializeInstruction, loadLookupTables, serializeInstruction, simulationFailureReason, sizeAndSimulate, transactionSize } from "./trade-simulate";
import { fetchVaultMetrics, INSTANT_UNAVAILABLE, readShareBalance, savedAcrossVaults, vaultInstant } from "./vault-liquidity";
import type { PlunkoFee, VaultInstant } from "../../shared/vault";
import type { VaultPnl } from "../../shared/earnings";
import { earningsFee, PLUNKO_EARNINGS_FEE_PCT, profitCappedFeeAtomic } from "../../shared/earnings-fee";
import { treasuryUsdcAccount, treasuryWallet } from "./treasury";
import { vaultPnl } from "./vault-pnl";

/**
 * Kamino Earn deposit and withdraw for the TWO pinned vaults (Steakhouse USDC, "steady", and RWA
 * USDC, "higher"), prepared as UNSIGNED instructions and simulated. The phone compiles them with its own blockhash
 * (lib/wallet/trade-send.ts), checks them with lib/wallet/vault-phone.ts, and its wallet signs.
 *
 * Kamino's KTX builder (`POST /ktx/kvault/deposit|withdraw`, `skipFarm: true`) is only the
 * source of the instructions: its bytes are decoded, its lookup table (the vault's own, the
 * only one accepted) is resolved, its compute-budget instructions are dropped, and the
 * instructions are re-emitted with NO lookup table (every key static: 910 / 943 bytes measured
 * for Steakhouse, 1,144 / 1,177 for RWA USDC, which the guard holds under 1,200).
 *
 * One exception: when the RWA vault holds no idle cash (its usual state), Kamino builds a
 * withdraw as kvault `withdraw`, which also pulls from a lending reserve: 43 accounts, 1,296 bytes
 * with every key static. That one group is returned naming the vault's OWN lookup table (and no
 * other), so the phone compiles it with the reserve accounts loaded from the table and every
 * account the guard reads still static (lib/wallet/trade-guard.ts `requiredStaticAccounts`).
 *
 * The kvault withdraw amount is in SHARES. The server converts dollars to shares at the vault's
 * tokens-per-share (rounded down), caps at the share balance read on chain, and writes that
 * exact count into the instruction itself: KTX answers "everything" (u64::MAX plus a Token
 * CloseAccount) for an amount at or above the balance, which Plunko never signs. A withdraw
 * larger than what can come out instantly is refused rather than signed as a queue ticket.
 *
 * Deposits are held to a TOTAL per saver (founder, 14 Dec 2026): what the wallet's shares in BOTH
 * vaults are worth now, plus this deposit, may not exceed KOBBY_VAULT_TOTAL_MAX_USD (default $500,
 * never above VAULT_TOTAL_CEILING_USD). There is no separate per-deposit limit beyond the room left.
 * A position that cannot be read refuses the deposit. Withdraws return the owner's own funds and
 * have no cap. The $50 per-transaction cap (KOBBY_TRADE_MAX_USD) is the Advanced tools' alone.
 * KOBBY_VAULT_ENABLED switches both (off by default). The higher-yield vault also
 * needs KOBBY_VAULT_HIGHER_ENABLED=on, for deposits and withdrawals alike, and its deposit is
 * refused unless the request carries the user's tick on the withdrawal-queue warning.
 */

export type VaultDeps = {
  fetch: KaminoFetch;
  connection: Connection;
  env: TradeEnv;
  now: () => number;
  /** Kora's fee-payer address, for a deposit or withdraw from a sign-in wallet (`relay: true`). */
  relayFeePayer?: () => Promise<string>;
  /** The instant-now figure; defaults to the cached Kamino read. */
  instant?: (part: VaultPart) => Promise<VaultInstant>;
  /** Kamino's per-user record (put in, earned), for the earnings fee; defaults to the Kamino read. */
  pnl?: (owner: string, part: VaultPart) => Promise<VaultPnl>;
  /**
   * What the wallet already holds across both vaults, atomic USDC, for the total cap. Defaults to
   * savedAcrossVaults over `connection` and `fetch`. A throw refuses the deposit.
   */
  saved?: (owner: string) => Promise<bigint>;
};

export function defaultVaultDeps(): VaultDeps {
  return {
    fetch: globalThis.fetch as unknown as KaminoFetch,
    connection: getConnection(),
    env: process.env,
    now: Date.now,
    relayFeePayer: () => relayFeePayer(defaultRelayDeps()),
  };
}

const MAX_KTX_BASE64 = 2_400;
const TOKEN_CLOSE_ACCOUNT = 9;
const SIMULATION_FAILED = "The vault transaction did not simulate cleanly, so Plunko won't ask your wallet to sign it. Nothing was sent.";

/**
 * `relay: true`: the saver signed in with Google, Apple or email and holds no SOL. Plunko's Kora
 * pays the fee and the share account's rent, so the simulation runs with Kora as payer; the
 * instructions returned still name the saver as payer, and the phone moves that one slot to Kora
 * (lib/wallet/relay-send.ts) after its own checks.
 */
export type VaultDepositInput = { owner: string; amountUsdc: number; part?: VaultPart; queueAcknowledged?: boolean; relay?: boolean };

/** The kill-switch refusal for a part, or null when it is on. The main switch is named first. */
function switchedOff(part: VaultPart, env: TradeEnv): string | null {
  if (!vaultEnabled(env)) return VAULT_OFF_REASON;
  return vaultPartEnabled(part, env) ? null : VAULT_HIGHER_OFF_REASON;
}
/** `relay: true` as for a deposit, except Kora pays no rent on a withdraw: the saver's USDC account must exist. */
export type VaultWithdrawInput = { owner: string; part?: VaultPart; relay?: boolean } & ({ amountUsdc: number; all?: false } | { all: true; amountUsdc?: undefined });

/** Atomic (6 decimals) as the decimal string KTX takes. */
export function formatAtomic(atomic: bigint, decimals = 6): string {
  const text = atomic.toString().padStart(decimals + 1, "0");
  return `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

/** The server's guard policy: one deposit never above the saver's total cap (itself under the ceiling). */
function serverPolicy(env: TradeEnv): VaultPolicy {
  return { capUsd: vaultTotalMaxUsd(env), vaults: KOBBY_VAULT_POLICY.vaults };
}

function base(vault: KaminoVault, env: TradeEnv, owner: string | null) {
  return { ok: false, owner, vault: vault.address, groups: [] as TradeGroup[], valueUsd: null, capUsd: vaultTotalMaxUsd(env), preparedAt: new Date().toISOString(), source: null };
}

function depositFailure(reason: string, vault: KaminoVault, env: TradeEnv, extra: Partial<VaultDepositPreparation> = {}): VaultDepositPreparation {
  return { ...base(vault, env, null), action: "deposit", reason, atomic: null, rentLamports: 0, totalCapUsd: vaultTotalMaxUsd(env), ...extra, ok: false };
}

const USDC_ATOMIC_PER_CENT = 10_000n;

/** A dollar cap in USDC base units, at whole cents (the way overCap compares). */
function capAtomic(capUsd: number): bigint {
  return BigInt(Math.round(capUsd * 100)) * USDC_ATOMIC_PER_CENT;
}

/**
 * The total cap for one deposit: what the wallet holds in both vaults plus `atomic` may not pass
 * the cap. Returns the refusal, or null with the room that was left. A read that fails refuses.
 */
async function totalCapCheck(
  deps: VaultDeps,
  owner: string,
  atomic: bigint,
  capUsd: number,
): Promise<{ refusal: string; roomUsd: number | null } | { refusal: null; roomUsd: number }> {
  let saved: bigint;
  try {
    saved = await (deps.saved ?? ((who: string) => savedAcrossVaults(who, { connection: deps.connection, fetch: deps.fetch })))(owner);
    if (typeof saved !== "bigint" || saved < 0n) throw new Error("unreadable position");
  } catch (error) {
    publicErrorMessage(error, VAULT_POSITION_UNREAD, "vault deposit total");
    return { refusal: VAULT_POSITION_UNREAD, roomUsd: null };
  }
  const cap = capAtomic(capUsd);
  const roomAtomic = cap > saved ? cap - saved : 0n;
  // Rounded down to the cent: following the refusal's own number always fits.
  const roomCents = roomAtomic / USDC_ATOMIC_PER_CENT;
  const roomUsd = Number(roomCents) / 100;
  if (atomic <= roomAtomic) return { refusal: null, roomUsd };
  return { refusal: roomCents > 0n ? vaultTotalRoomReason(roomUsd, capUsd) : vaultTotalFullReason(capUsd), roomUsd };
}

function withdrawFailure(reason: string, vault: KaminoVault, env: TradeEnv, extra: Partial<VaultWithdrawPreparation> = {}): VaultWithdrawPreparation {
  return { ...base(vault, env, null), action: "withdraw", reason, shares: null, expectedAtomic: null, tokensPerShare: null, all: false, rentLamports: 0, ...extra, ok: false };
}

/** POST to KTX and return its base64 transaction. */
async function buildWithKtx(deps: VaultDeps, action: "deposit" | "withdraw", body: Record<string, unknown>): Promise<string> {
  const raw = await kaminoPost(deps.fetch, `/ktx/kvault/${action}`, body, `${action} builder`);
  if (!isRecord(raw) || typeof raw.transaction !== "string" || raw.transaction.length === 0 || raw.transaction.length > MAX_KTX_BASE64) {
    throw new UserFacingError("vaultTxUnreadable");
  }
  return raw.transaction;
}

function isCloseOfShares(instruction: SerializedInstruction, owner: string, shareAta: string): boolean {
  const data = Buffer.from(instruction.data, "base64");
  return (
    instruction.programId === TOKEN_PROGRAM_ID &&
    data.length === 1 &&
    data[0] === TOKEN_CLOSE_ACCOUNT &&
    instruction.keys.length === 3 &&
    instruction.keys[0].pubkey === shareAta &&
    instruction.keys[1].pubkey === owner &&
    instruction.keys[2].pubkey === owner
  );
}

/**
 * KTX's bytes as instructions: only the vault's own lookup table may be named (and is resolved
 * from Solana), compute-budget instructions are dropped. On a withdraw, a CloseAccount of the
 * wallet's share account is dropped and the kvault amount is rewritten to `rewriteAmount`.
 */
export async function instructionsFromKtx(
  connection: Connection,
  base64: string,
  vault: KaminoVault,
  owner: string,
  rewriteAmount: bigint | null,
): Promise<SerializedInstruction[]> {
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
  } catch {
    throw new UserFacingError("vaultTxUnreadable");
  }
  const named = transaction.message.addressTableLookups.map((lookup) => lookup.accountKey.toBase58());
  if (named.some((table) => table !== vault.lookupTable)) throw new UserFacingError("vaultLookupForeign");
  const tables = await loadLookupTables(connection, [...new Set(named)]);
  let decompiled: TransactionMessage;
  try {
    decompiled = TransactionMessage.decompile(transaction.message, { addressLookupTableAccounts: tables });
  } catch {
    throw new UserFacingError("vaultLookupUnreadable");
  }
  if (!decompiled.payerKey.equals(new PublicKey(owner))) throw new UserFacingError("vaultWrongWallet");
  const shareAta = await ownerAta(owner, vault.sharesMint);
  const out: SerializedInstruction[] = [];
  for (const instruction of decompiled.instructions.map(serializeInstruction)) {
    if (instruction.programId === COMPUTE_BUDGET_PROGRAM_ID) continue;
    if (rewriteAmount !== null && isCloseOfShares(instruction, owner, shareAta)) continue;
    if (rewriteAmount !== null && instruction.programId === KVAULT_PROGRAM_ID) {
      const data = Buffer.from(instruction.data, "base64");
      if (data.length !== KVAULT_DATA_LENGTH) throw new UserFacingError("vaultLayoutUnknown");
      data.writeBigUInt64LE(rewriteAmount, 8);
      out.push({ ...instruction, data: data.toString("base64") });
      continue;
    }
    out.push(instruction);
  }
  return out;
}

type Checked =
  | {
      groups: TradeGroup[];
      rentLamports: number;
      /** USDC the simulation put in the owner's own account (after any fee), atomic; null when unreadable. */
      usdcInAtomic: bigint | null;
    }
  | { reason: string; groups: TradeGroup[] };

/** True when the group carries kvault `withdraw` (with a reserve leg) for a vault that allows it. */
function needsVaultTable(vault: KaminoVault, instructions: SerializedInstruction[]): boolean {
  if (!vault.reserveWithdraw) return false;
  return instructions.some((instruction) => {
    if (instruction.programId !== KVAULT_PROGRAM_ID) return false;
    const data = Buffer.from(instruction.data, "base64");
    return KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR.every((byte, index) => data[index] === byte);
  });
}

/** Guard, size and simulate (watching the owner's accounts), guard again, then check what moved. */
async function guardAndSimulate(
  deps: VaultDeps,
  vault: KaminoVault,
  owner: string,
  action: "deposit" | "withdraw",
  amount: bigint,
  instructions: SerializedInstruction[],
  effect: VaultEffect,
  kora: string | null = null,
  fee: PlunkoFee | null = null,
): Promise<Checked> {
  const policy = serverPolicy(deps.env);
  // With the relay, Kora pays the fee and the share account; the saver's SOL is never asked for.
  const payer = new PublicKey(kora ?? owner);
  const simulated = kora && action === "deposit" ? swapSharePayer(instructions, owner, vault.sharesMint, owner, kora).instructions : instructions;
  const live = simulated.map(deserializeInstruction);
  // No table, except the vault's own for a withdraw with a reserve leg (it does not fit without one).
  const named = needsVaultTable(vault, instructions) ? [vault.lookupTable] : [];
  const tables = await loadLookupTables(deps.connection, named);
  const guardInput = {
    action,
    owner,
    vault: vault.address,
    amount: amount.toString(),
    lookupTables: [named],
    fee: fee ? { atomic: fee.atomic, treasury: fee.treasury } : null,
  };
  let firstSize: number;
  try {
    firstSize = transactionSize(payer, live, tables);
  } catch {
    return { reason: "The vault transaction is too large to fit one transaction.", groups: [] };
  }
  const pre = await guardVault({ ...guardInput, groups: [instructions], transactionBytes: [firstSize] }, policy);
  if (!pre.ok) return { reason: pre.reason, groups: [] };
  const accounts = await vaultOwnerAccounts(owner, vault);
  const sized = await sizeAndSimulate(deps.connection, payer, live, tables, `vault ${action} simulation`, watchList(accounts).map((entry) => new PublicKey(entry)));
  const sizedInstructions = sized.instructions.map(serializeInstruction);
  // Back to the saver as payer: the phone makes that one swap itself after its own guard.
  const returned = kora && action === "deposit" ? swapSharePayer(sizedInstructions, owner, vault.sharesMint, kora, owner).instructions : sizedInstructions;
  const groups: TradeGroup[] = [
    { instructions: returned, addressLookupTableAddresses: named, simulation: sized.simulation, sizeBytes: sized.sizeBytes },
  ];
  if (!sized.simulation.ok) return { reason: simulationFailureReason(sized.simulation, SIMULATION_FAILED), groups };
  if (sized.sizeBytes === null) return { reason: "The vault transaction is too large to fit one transaction.", groups: [] };
  const final = await guardVault({ ...guardInput, groups: groups.map((group) => group.instructions), transactionBytes: [sized.sizeBytes] }, policy);
  if (!final.ok) return { reason: final.reason, groups: [] };
  const moved = vaultSimulatedProblem(sized.watched, accounts, effect);
  if (moved) return { reason: moved, groups: [] };
  const created = action === "deposit" ? accounts.tokenAtas[vault.sharesMint] : accounts.tokenAtas[vault.tokenMint];
  const watchedCreated = sized.watched?.find((entry) => entry.address === created);
  const rentLamports = watchedCreated && !watchedCreated.pre && watchedCreated.post ? Number(watchedCreated.post.lamports) : 0;
  let usdcInAtomic: bigint | null = null;
  try {
    const usdc = sized.watched ? viewFromWatched(sized.watched, accounts).tokens[vault.tokenMint] : undefined;
    if (usdc) usdcInAtomic = usdc.post - usdc.pre;
  } catch {
    usdcInAtomic = null;
  }
  return { groups, rentLamports, usdcInAtomic };
}

/** The saver's share account exists on chain. A failed read keeps the create (the relay decides). */
async function shareAccountOpen(connection: Connection, owner: string, vault: KaminoVault): Promise<boolean> {
  try {
    return (await connection.getAccountInfo(new PublicKey(await ownerAta(owner, vault.sharesMint)))) !== null;
  } catch {
    return false;
  }
}

export async function vaultDepositPrepare(input: VaultDepositInput, deps: VaultDeps = defaultVaultDeps()): Promise<VaultDepositPreparation> {
  const vault = KAMINO_VAULTS[input.part ?? "steady"];
  if (!vault || vault.tokenMint !== USDC_MINT) return depositFailure("Plunko doesn't save in this vault.", KAMINO_VAULTS.steady, deps.env);
  const off = switchedOff(vault.part, deps.env);
  if (off) return depositFailure(off, vault, deps.env);
  if (vault.queueWarning && input.queueAcknowledged !== true) return depositFailure(QUEUE_ACK_MISSING, vault, deps.env);
  const capUsd = vaultTotalMaxUsd(deps.env);
  try {
    const owner = assertPublicKey(input.owner, "wallet").toBase58();
    const atomic = toAtomic(input.amountUsdc, vault.decimals);
    // The total cap, before Kamino is asked to build anything: USDC is dollars, so the deposit
    // needs no price; what the saver already holds is read from Solana and Kamino's share price.
    const total = await totalCapCheck(deps, owner, atomic, capUsd);
    if (total.refusal !== null) {
      return depositFailure(total.refusal, vault, deps.env, { owner, valueUsd: Number(atomic) / 10 ** vault.decimals, roomUsd: total.roomUsd });
    }
    const roomUsd = total.roomUsd;
    const ktx = await buildWithKtx(deps, "deposit", { wallet: owner, kvault: vault.address, amount: formatAtomic(atomic, vault.decimals), skipFarm: true });
    let instructions = await instructionsFromKtx(deps.connection, ktx, vault, owner, null);
    const valueUsd = Number(atomic) / 10 ** vault.decimals;
    const extra = { owner, valueUsd, atomic: atomic.toString(), roomUsd };
    let kora: string | null = null;
    if (input.relay) {
      if (!deps.relayFeePayer) return depositFailure(RELAY_UNAVAILABLE, vault, deps.env, { roomUsd });
      kora = await deps.relayFeePayer();
      // KTX adds the share-account create on every deposit. When the account already exists it
      // opens nothing, but the phone would still move its payer to Kora and the relay would read
      // it as a rent sponsorship (refused once the saver had theirs). Drop it.
      if (await shareAccountOpen(deps.connection, owner, vault)) instructions = instructions.filter((ix) => !isShareCreate(ix, owner, vault.sharesMint));
    }
    const checked = await guardAndSimulate(deps, vault, owner, "deposit", atomic, instructions, { action: "deposit", vault, atomic }, kora);
    if ("reason" in checked) return depositFailure(checked.reason, vault, deps.env, { ...extra, groups: checked.groups });
    return {
      ok: true,
      reason: null,
      action: "deposit",
      owner,
      vault: vault.address,
      groups: checked.groups,
      valueUsd,
      capUsd,
      preparedAt: new Date().toISOString(),
      source: "Kamino KTX /ktx/kvault/deposit (skipFarm) + Solana RPC simulation",
      atomic: atomic.toString(),
      rentLamports: checked.rentLamports,
      totalCapUsd: capUsd,
      roomUsd,
      ...(kora ? { relayPaid: true as const } : {}),
    };
  } catch (error) {
    return depositFailure(
      `Plunko couldn't prepare this deposit: ${publicErrorMessage(error, "Kamino couldn't be read", "vault deposit prepare")}. Nothing was signed or sent.`,
      vault,
      deps.env,
    );
  }
}

function dollars(value: number): string {
  return `$${Math.max(0, Math.floor(value * 100) / 100).toFixed(2)}`;
}

/**
 * Plunko's earnings fee for this withdrawal (shared/earnings-fee.ts), or null when nothing is
 * charged. Fails open for the saver: no treasury configured, a treasury USDC account that is not
 * there, an unreadable Kamino record, a loss or a zero gain all mean no fee, never a refusal.
 */
async function plunkoFeeFor(
  deps: VaultDeps,
  vault: KaminoVault,
  owner: string,
  withdrawnAtomic: bigint,
  positionAtomic: bigint,
  /** What the withdrawal alone brings out in simulation, atomic; null when it could not be read (no fee). */
  grossOutAtomic: bigint | null,
): Promise<PlunkoFee | null> {
  const treasury = treasuryWallet(deps.env);
  if (!treasury.ok) {
    console.warn(`[kobby] vault withdraw: no earnings fee, ${treasury.why}`);
    return null;
  }
  if (treasury.address === owner) return null;
  let record: VaultPnl;
  try {
    record = await (deps.pnl ?? ((who: string, part: VaultPart) => vaultPnl(who, part, { fetch: deps.fetch, now: deps.now })))(owner, vault.part);
  } catch {
    return null;
  }
  if (!record.ok) return null;
  const onRecord = earningsFee({ withdrawnAtomic, positionAtomic, record });
  const gainAtomic = onRecord.gainAtomic;
  // Only after a profit (founder, 15 Dec 2026): held to what really comes out above what was put in.
  const feeAtomic = profitCappedFeeAtomic({ feeAtomic: onRecord.feeAtomic, grossOutAtomic, withdrawnAtomic, positionAtomic, record });
  if (feeAtomic <= 0n || gainAtomic === null) return null;
  let treasuryAta: string;
  try {
    treasuryAta = treasuryUsdcAccount(treasury.address);
    // Never open the treasury's account from a saver's withdrawal: it must already exist.
    if (!(await deps.connection.getAccountInfo(new PublicKey(treasuryAta)))) {
      console.warn("[kobby] vault withdraw: no earnings fee, the treasury's USDC account does not exist (KOBBY_TREASURY_WALLET).");
      return null;
    }
  } catch {
    console.warn("[kobby] vault withdraw: no earnings fee, the treasury's USDC account could not be read (KOBBY_TREASURY_WALLET).");
    return null;
  }
  return { atomic: feeAtomic.toString(), pct: PLUNKO_EARNINGS_FEE_PCT, treasury: treasury.address, treasuryAta, gainAtomic: gainAtomic.toString() };
}

/** The one fee transfer: USDC from the saver's own account to the treasury's, signed by the saver. */
function feeInstruction(owner: string, vault: KaminoVault, fee: PlunkoFee): SerializedInstruction {
  const ownerPk = new PublicKey(owner);
  const mint = new PublicKey(vault.tokenMint);
  const source = getAssociatedTokenAddressSync(mint, ownerPk, true);
  return serializeInstruction(createTransferCheckedInstruction(source, mint, new PublicKey(fee.treasuryAta), ownerPk, BigInt(fee.atomic), vault.decimals));
}

export async function vaultWithdrawPrepare(input: VaultWithdrawInput, deps: VaultDeps = defaultVaultDeps()): Promise<VaultWithdrawPreparation> {
  const vault = KAMINO_VAULTS[input.part ?? "steady"];
  if (!vault || vault.tokenMint !== USDC_MINT) return withdrawFailure("Plunko doesn't save in this vault.", KAMINO_VAULTS.steady, deps.env);
  const off = switchedOff(vault.part, deps.env);
  if (off) return withdrawFailure(off, vault, deps.env);
  const all = input.all === true;
  if (!all && !(typeof input.amountUsdc === "number" && input.amountUsdc > 0)) return withdrawFailure("Enter an amount above zero.", vault, deps.env);
  try {
    const owner = assertPublicKey(input.owner, "wallet").toBase58();
    const [metrics, balance] = await Promise.all([fetchVaultMetrics(deps.fetch, vault), readShareBalance(deps.connection, owner, vault)]);
    if (balance === 0n) return withdrawFailure("You have no savings in this vault to withdraw.", vault, deps.env, { owner });
    const requestedAtomic = all ? null : toAtomic(input.amountUsdc as number, vault.decimals);
    const wanted = requestedAtomic === null ? balance : sharesForUsdc(requestedAtomic, metrics.tokensPerShare);
    // Never more than the wallet holds, and never u64::MAX: the exact count goes in the instruction.
    const shares = wanted >= balance ? balance : wanted;
    const wholeBalance = shares === balance;
    if (shares <= 0n) return withdrawFailure("That amount is too small to withdraw.", vault, deps.env, { owner });
    const expected = usdcForShares(shares, metrics.tokensPerShare);
    const valueUsd = Number(expected) / 10 ** vault.decimals;
    const extra = { owner, valueUsd, shares: shares.toString(), expectedAtomic: expected.toString(), tokensPerShare: metrics.tokensPerShare, all: wholeBalance };

    const instant = await (deps.instant ?? ((part: VaultPart) => vaultInstant(part, { fetch: deps.fetch, now: deps.now })))(vault.part);
    if (!instant.ok) return withdrawFailure(`${INSTANT_UNAVAILABLE} Nothing was prepared.`, vault, deps.env, extra);
    if (valueUsd > instant.instantUsd) {
      return withdrawFailure(
        vault.queueWarning
          ? `About ${dollars(instant.instantUsd)} can come out of this vault right now. Anything above waits in a queue until borrowers repay or new deposits arrive, and Plunko does not sign a queued withdrawal. Try ${dollars(instant.instantUsd)} or less. Nothing was prepared.`
          : `About ${dollars(instant.instantUsd)} can come out of the vault right now; anything above waits in line. Try ${dollars(instant.instantUsd)} or less. Nothing was prepared.`,
        vault,
        deps.env,
        extra,
      );
    }

    // The sign-in wallet: Kora pays the fee only. A withdraw that would open the saver's USDC
    // account needs rent nobody here pays, so it is refused before Kamino is asked.
    let kora: string | null = null;
    if (input.relay) {
      if (!deps.relayFeePayer) return withdrawFailure(RELAY_UNAVAILABLE, vault, deps.env, extra);
      if (!(await deps.connection.getAccountInfo(new PublicKey(await ownerAta(owner, vault.tokenMint))))) {
        return withdrawFailure(RELAY_NO_USDC_ACCOUNT, vault, deps.env, extra);
      }
      kora = await deps.relayFeePayer();
    }

    const ktx = await buildWithKtx(deps, "withdraw", { wallet: owner, kvault: vault.address, amount: formatAtomic(shares, vault.decimals) });
    const instructions = await instructionsFromKtx(deps.connection, ktx, vault, owner, shares);
    const effect: VaultEffect = { action: "withdraw", vault, shares, requestedAtomic, all: wholeBalance };
    const position = usdcForShares(balance, metrics.tokensPerShare);
    // The withdrawal alone first: what it really brings out decides whether there is a profit to
    // take a fee from (founder, 15 Dec 2026). The fee never blocks a withdrawal (13 Dec 2026).
    const plain = await guardAndSimulate(deps, vault, owner, "withdraw", shares, instructions, effect, kora);
    let fee = "reason" in plain ? null : await plunkoFeeFor(deps, vault, owner, expected, position, plain.usdcInAtomic);
    let withFee: Checked | null = null;
    if (fee) {
      withFee = await guardAndSimulate(deps, vault, owner, "withdraw", shares, [...instructions, feeInstruction(owner, vault, fee)], { ...effect, feeAtomic: BigInt(fee.atomic) }, kora, fee);
      // If the transaction with the fee does not pass (too large, a refused check, a failed
      // simulation), the one without it is prepared.
      if ("reason" in withFee) {
        console.warn(`[kobby] vault withdraw: prepared without the earnings fee (${withFee.reason.slice(0, 160)})`);
        fee = null;
        withFee = null;
      }
    }
    const checked = withFee ?? plain;
    if (kora && !("reason" in checked) && checked.rentLamports > 0) return withdrawFailure(RELAY_NO_USDC_ACCOUNT, vault, deps.env, extra);
    if ("reason" in checked) return withdrawFailure(checked.reason, vault, deps.env, { ...extra, groups: checked.groups });
    return {
      ...extra,
      ok: true,
      reason: null,
      action: "withdraw",
      vault: vault.address,
      groups: checked.groups,
      rentLamports: checked.rentLamports,
      plunkoFee: fee,
      ...(kora ? { relayPaid: true as const } : {}),
      capUsd: vaultTotalMaxUsd(deps.env),
      preparedAt: new Date().toISOString(),
      source: `Kamino KTX /ktx/kvault/withdraw + vault metrics (tokens per share ${metrics.tokensPerShare}) + Solana RPC simulation`,
    };
  } catch (error) {
    return withdrawFailure(
      `Plunko couldn't prepare this withdrawal: ${publicErrorMessage(error, "Kamino couldn't be read", "vault withdraw prepare")}. Nothing was signed or sent.`,
      vault,
      deps.env,
    );
  }
}
