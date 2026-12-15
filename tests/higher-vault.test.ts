import { NATIVE_MINT } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { address, createNoopSigner, getAddressEncoder } from "@solana/kit";
import { beforeEach, describe, expect, it } from "vitest";

import { ASSOCIATED_TOKEN_PROGRAM_ID, COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { PHONE_TRADE_POLICY, PHONE_VAULT_POLICY } from "../lib/wallet/phone-policy";
import type { AccountState } from "../lib/wallet/trade-balances";
import { ownerAta } from "../lib/wallet/trade-guard";
import type { PhoneSimulator } from "../lib/wallet/trade-phone";
import { compileAndCheck, type CompileDeps } from "../lib/wallet/trade-send";
import { guardVault, type VaultGuardInput } from "../lib/wallet/vault-guard";
import { vaultPhoneCheck } from "../lib/wallet/vault-phone";
import { vaultEnabled, vaultHigherEnabled, vaultPartEnabled } from "../server/services/trade-config";
import { instructionsFromKtx, vaultDepositPrepare, vaultWithdrawPrepare, type VaultDeps } from "../server/services/vault";
import { clearVaultInstantCache, clearVaultRatesCache, readVaultInstant, vaultPosition, vaultRates } from "../server/services/vault-liquidity";
import { instantNow, liveInstantNow, signKind, trackTotals } from "../shared/plan";
import type { SerializedInstruction } from "../shared/portfolio";
import { DEFAULT_TRADE_MAX_USD, JITOSOL_MINT, USDC_MINT, VAULT_TOTAL_CEILING_USD } from "../shared/trade";
import {
  HIGHER_VAULT,
  KAMINO_VAULTS,
  KVAULT_DEPOSIT_DISCRIMINATOR,
  KVAULT_PROGRAM_ID,
  KVAULT_WITHDRAW_DISCRIMINATOR,
  QUEUE_ACK_MISSING,
  STEADY_VAULT,
  VAULT_HIGHER_OFF_REASON,
  VAULT_OFF_REASON,
  VAULT_PARTS,
  depositsBanner,
  isVaultOff,
  queueWarningLine,
  sharesForUsdc,
  usdcForShares,
  vaultDepositAsk,
  vaultRefusalLine,
  vaultWithdrawAsk,
  type VaultDepositPreparation,
  type VaultInstant,
  type VaultRequest,
} from "../shared/vault";
import { ata, serialize } from "./helpers/trade-builders";
import { ATA_RENT, FEE, Ledger, tokenAccount, wallet, WALLET_LAMPORTS } from "./helpers/trade-ledger";
import { fakeKamino, fakeVaultConnection, fixture, HIGHER_SHARES, HIGHER_TOKENS_PER_SHARE, higherLut, KTX_OWNER, OWNER, steadyLut, USDC, USDC_ATA } from "./helpers/vault-fixtures";

/**
 * The higher-yield vault (RWA USDC) on the same guarded path as the steady one, on Kamino
 * responses recorded on 9 Dec 2026 (tests/fixtures/kamino/higher-*.json). One refusal per rule:
 * wrong vault, wrong lookup table, extra instruction, oversize, amount mismatch, switch off,
 * missing acknowledgement. Nothing here signs or reaches the network.
 */

const STRANGER = new PublicKey(new Uint8Array(32).fill(7)).toBase58();
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const SHARES_10 = sharesForUsdc(10_000_000n, HIGHER_TOKENS_PER_SHARE);
const HIGHER_SHARE_ATA = ata(OWNER, HIGHER_SHARES);
const ON = { KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on" };
/** Measured on 9 Dec 2026: about $942 free of $22.6M. */
const INSTANT_HIGHER: VaultInstant = {
  ok: true,
  part: "higher",
  vault: HIGHER_VAULT.address,
  instantUsd: 942,
  instantPct: 942 / 22_600_000,
  tvlUsd: 22_600_000,
  idleUsd: 0,
  queuedUsd: 0,
  asOf: "2026-12-09T17:13:49.442Z",
  readAt: "2026-12-09T17:15:00.000Z",
  stale: false,
  source: "Kamino API",
};

function depositLedger(atomic: bigint, minted: bigint = SHARES_10): Ledger {
  const ledger = new Ledger();
  ledger.set(ata(OWNER, NATIVE_MINT), null);
  ledger.set(ata(OWNER, new PublicKey(JITOSOL_MINT)), null);
  ledger.set(USDC_ATA, tokenAccount(USDC, OWNER, 100_000_000n), tokenAccount(USDC, OWNER, 100_000_000n - atomic));
  ledger.set(HIGHER_SHARE_ATA, null, tokenAccount(HIGHER_SHARES, OWNER, minted));
  ledger.set(OWNER, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - FEE - ATA_RENT));
  return ledger;
}

function withdrawLedger(balance: bigint, burnt: bigint, credited: bigint): Ledger {
  const ledger = new Ledger();
  ledger.set(ata(OWNER, NATIVE_MINT), null);
  ledger.set(ata(OWNER, new PublicKey(JITOSOL_MINT)), null);
  ledger.set(USDC_ATA, tokenAccount(USDC, OWNER, 1_000_000n), tokenAccount(USDC, OWNER, 1_000_000n + credited));
  ledger.set(HIGHER_SHARE_ATA, tokenAccount(HIGHER_SHARES, OWNER, balance), tokenAccount(HIGHER_SHARES, OWNER, balance - burnt));
  ledger.set(OWNER, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - FEE));
  return ledger;
}

function deps(ledger: Ledger, options: { env?: Record<string, string>; instant?: VaultInstant; units?: number } = {}) {
  const kamino = fakeKamino();
  const node = fakeVaultConnection(ledger, { units: options.units ?? 247_000 });
  const value: VaultDeps = {
    fetch: kamino.fetch,
    connection: node.connection as unknown as Connection,
    env: options.env ?? ON,
    now: () => Date.parse("2026-12-09T17:15:00Z"),
    instant: async () => options.instant ?? INSTANT_HIGHER,
  };
  return { deps: value, kamino, node };
}

async function recorded(name: string, rewrite: bigint | null): Promise<SerializedInstruction[]> {
  const node = fakeVaultConnection(depositLedger(1n));
  return instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>(name).transaction, HIGHER_VAULT, KTX_OWNER, rewrite);
}

const depositIxs = () => recorded("higher-ktx-deposit-10.json", null);
const withdrawIxs = () => recorded("higher-ktx-withdraw-shares.json", SHARES_10);

function input(action: "deposit" | "withdraw", group: SerializedInstruction[], patch: Partial<VaultGuardInput> = {}): VaultGuardInput {
  return {
    action,
    owner: KTX_OWNER,
    vault: HIGHER_VAULT.address,
    amount: action === "deposit" ? "10000000" : SHARES_10.toString(),
    groups: [group],
    transactionBytes: [action === "deposit" ? 1_144 : 1_177],
    lookupTables: [[]],
    ...patch,
  };
}

const kvaultIndex = (group: SerializedInstruction[]) => group.findIndex((ix) => ix.programId === KVAULT_PROGRAM_ID);

function withKey(ix: SerializedInstruction, index: number, pubkey: string): SerializedInstruction {
  return { ...ix, keys: ix.keys.map((key, at) => (at === index ? { ...key, pubkey } : key)) };
}

function withAmount(ix: SerializedInstruction, amount: bigint): SerializedInstruction {
  const data = Buffer.from(ix.data, "base64");
  data.writeBigUInt64LE(amount, 8);
  return { ...ix, data: data.toString("base64") };
}

function replaceAt(group: SerializedInstruction[], index: number, ix: SerializedInstruction): SerializedInstruction[] {
  return group.map((entry, at) => (at === index ? ix : entry));
}

async function expectRefused(promise: Promise<{ ok: boolean; reason?: string }>, pattern: RegExp) {
  const result = await promise;
  expect(result.ok).toBe(false);
  expect((result as { reason: string }).reason).toMatch(pattern);
}

beforeEach(() => {
  clearVaultInstantCache();
  clearVaultRatesCache();
});

describe("the higher-yield vault is pinned", () => {
  it("is the RWA USDC vault with its own share mint and lookup table, and both parts are in the phone's policy", () => {
    expect(VAULT_PARTS).toEqual(["steady", "higher"]);
    expect(KAMINO_VAULTS.higher).toBe(HIGHER_VAULT);
    expect(HIGHER_VAULT.address).toBe("DWSXb18xZApz29vnQpgR2m6MynCT7PznaXt7Ut7M7KaP");
    expect(HIGHER_VAULT.sharesMint).toBe("DgHN3q3dSYAchNX7V3D4aYiTWMx8RHTgHbfPiwiqBkE9");
    expect(HIGHER_VAULT.lookupTable).toBe("GzavHphVhGp9PERAfT3NcQwFesevQD386puHtVtsbq6m");
    expect(HIGHER_VAULT.tokenMint).toBe(USDC_MINT);
    expect(HIGHER_VAULT.maxBytes).toBe(1_200);
    expect(HIGHER_VAULT.queueWarning).toBe(true);
    expect(STEADY_VAULT.queueWarning).toBeUndefined();
    expect(PHONE_VAULT_POLICY.vaults).toEqual([STEADY_VAULT.address, HIGHER_VAULT.address]);
    // One vault deposit is held to the compiled ceiling on the phone (the server holds the total);
    // swaps and positions keep their $50.
    expect(PHONE_VAULT_POLICY.capUsd).toBe(VAULT_TOTAL_CEILING_USD);
    expect(PHONE_TRADE_POLICY.capUsd).toBe(DEFAULT_TRADE_MAX_USD);
    expect(DEFAULT_TRADE_MAX_USD).toBe(50);
    expect(Object.isFrozen(HIGHER_VAULT)).toBe(true);
    expect(signKind("higher")).toBe("vault-deposit");
  });

  it("recorded deposit: Kamino names only the pinned table; ATA for the share mint, one kvault deposit, owner the only signer", async () => {
    const raw = VersionedTransaction.deserialize(Buffer.from(fixture<{ transaction: string }>("higher-ktx-deposit-10.json").transaction, "base64"));
    expect(raw.message.addressTableLookups.map((lookup) => lookup.accountKey.toBase58())).toEqual([HIGHER_VAULT.lookupTable]);
    const group = await depositIxs();
    expect(group.map((ix) => ix.programId)).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID, KVAULT_PROGRAM_ID]);
    expect(group[0].keys[3].pubkey).toBe(HIGHER_VAULT.sharesMint);
    const data = Buffer.from(group[1].data, "base64");
    expect([...data.subarray(0, 8)]).toEqual([...KVAULT_DEPOSIT_DISCRIMINATOR]);
    expect(data.readBigUInt64LE(8)).toBe(10_000_000n);
    expect(group[1].keys[0]).toMatchObject({ pubkey: KTX_OWNER, isSigner: true });
    expect(group[1].keys[1].pubkey).toBe(HIGHER_VAULT.address);
    expect(group[1].keys[2].pubkey).toBe(HIGHER_VAULT.tokenVault);
    expect(group[1].keys[4].pubkey).toBe(HIGHER_VAULT.baseVaultAuthority);
    expect(group.flatMap((ix) => ix.keys).filter((key) => key.isSigner).every((key) => key.pubkey === KTX_OWNER)).toBe(true);
    expect(await guardVault(input("deposit", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("recorded withdraw: ATA for USDC, one kvault withdraw rewritten to the exact share count", async () => {
    const group = await withdrawIxs();
    expect(group.map((ix) => ix.programId)).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID, KVAULT_PROGRAM_ID]);
    expect(group[0].keys[3].pubkey).toBe(USDC_MINT);
    const data = Buffer.from(group[1].data, "base64");
    expect([...data.subarray(0, 8)]).toEqual([...KVAULT_WITHDRAW_DISCRIMINATOR]);
    expect(data.readBigUInt64LE(8)).toBe(SHARES_10);
    expect(await guardVault(input("withdraw", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("accepts the compute limit this vault needs (about 296k) and the vault's own table", async () => {
    const group = [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 297_400 })), ...(await depositIxs())];
    expect(await guardVault(input("deposit", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
    expect(await guardVault(input("deposit", group, { lookupTables: [[HIGHER_VAULT.lookupTable]] }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });
});

describe("guardVault refuses, for the higher-yield vault", () => {
  it("the wrong vault: the steady vault's address on these instructions, or another vault in the instruction", async () => {
    const group = await depositIxs();
    // The first thing that disagrees is the share account being opened: it is for the RWA vault's share mint.
    await expectRefused(guardVault(input("deposit", group, { vault: STEADY_VAULT.address }), PHONE_VAULT_POLICY), /token this action doesn't use/);
    await expectRefused(guardVault(input("deposit", [group[kvaultIndex(group)]], { vault: STEADY_VAULT.address }), PHONE_VAULT_POLICY), /different vault than the one you chose/);
    await expectRefused(guardVault(input("deposit", group, { vault: STRANGER }), PHONE_VAULT_POLICY), /not one Plunko saves in/);
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 1, STEADY_VAULT.address))), PHONE_VAULT_POLICY), /different vault/);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 2, STEADY_VAULT.tokenVault))), PHONE_VAULT_POLICY), /token vault/);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 5, STEADY_VAULT.sharesMint))), PHONE_VAULT_POLICY), /share mint/);
    // A policy that only lists the steady vault refuses the higher one outright.
    await expectRefused(guardVault(input("deposit", group), { capUsd: 50, vaults: [STEADY_VAULT.address] }), /not one Plunko saves in/);
  });

  it("the wrong lookup table: the steady vault's, a stranger's, or two", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [[STEADY_VAULT.lookupTable]] }), PHONE_VAULT_POLICY), /lookup table that isn't the vault's own/);
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [[STRANGER]] }), PHONE_VAULT_POLICY), /lookup table that isn't the vault's own/);
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [[HIGHER_VAULT.lookupTable, HIGHER_VAULT.lookupTable]] }), PHONE_VAULT_POLICY), /lookup table/);
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [] }), PHONE_VAULT_POLICY), /lookup tables/);
  });

  it("a Kamino response that names another lookup table is refused before any instruction is read", async () => {
    const raw = VersionedTransaction.deserialize(Buffer.from(fixture<{ transaction: string }>("higher-ktx-deposit-10.json").transaction, "base64"));
    const message = TransactionMessage.decompile(raw.message, { addressLookupTableAccounts: [higherLut()] });
    // The same instructions compiled against the Steakhouse table instead of the RWA vault's own.
    const swapped = new VersionedTransaction(message.compileToV0Message([steadyLut()]));
    expect(swapped.message.addressTableLookups.map((lookup) => lookup.accountKey.toBase58())).toEqual([STEADY_VAULT.lookupTable]);
    const node = fakeVaultConnection(depositLedger(1n));
    await expect(
      instructionsFromKtx(node.connection as unknown as Connection, Buffer.from(swapped.serialize()).toString("base64"), HIGHER_VAULT, KTX_OWNER, null),
    ).rejects.toThrow(/lookup table that isn't the vault's own/);
  });

  it("an extra instruction: a memo, a token transfer, a farm stake, a second vault instruction", async () => {
    const group = await depositIxs();
    const memo: SerializedInstruction = { programId: MEMO, keys: [], data: Buffer.from("hi").toString("base64") };
    await expectRefused(guardVault(input("deposit", [...group, memo]), PHONE_VAULT_POLICY), /program Plunko doesn't expect/);
    const token: SerializedInstruction = { programId: TOKEN_PROGRAM_ID, keys: [], data: Buffer.from([3]).toString("base64") };
    await expectRefused(guardVault(input("deposit", [...group, token]), PHONE_VAULT_POLICY), /token instruction/);
    const farm: SerializedInstruction = { programId: "FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr", keys: [], data: "" };
    await expectRefused(guardVault(input("deposit", [...group, farm]), PHONE_VAULT_POLICY), /Kamino farm/);
    await expectRefused(guardVault(input("deposit", [...group, group[kvaultIndex(group)]]), PHONE_VAULT_POLICY), /more than one vault instruction/);
    await expectRefused(guardVault(input("deposit", [...group, group[0]]), PHONE_VAULT_POLICY), /more than one token account/);
  });

  it("an oversize transaction: above this vault's 1,200 bytes, though Solana would take 1,232", async () => {
    const group = await depositIxs();
    expect(await guardVault(input("deposit", group, { transactionBytes: [1_200] }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
    await expectRefused(guardVault(input("deposit", group, { transactionBytes: [1_201] }), PHONE_VAULT_POLICY), /larger than Plunko expects for this vault \(1201 bytes; at most 1200\)/);
    await expectRefused(guardVault(input("deposit", group, { transactionBytes: [1_233] }), PHONE_VAULT_POLICY), /1232/);
    // The steady vault keeps Solana's own ceiling.
    expect(STEADY_VAULT.maxBytes).toBeUndefined();
  });

  it("an amount mismatch: a deposit for another sum, a withdraw burning other shares, zero, or 'everything'", async () => {
    const deposit = await depositIxs();
    const at = kvaultIndex(deposit);
    await expectRefused(guardVault(input("deposit", replaceAt(deposit, at, withAmount(deposit[at], 10_000_001n))), PHONE_VAULT_POLICY), /not the amount you asked for/);
    await expectRefused(guardVault(input("deposit", deposit, { amount: "9999999" }), PHONE_VAULT_POLICY), /not the amount you asked for/);
    await expectRefused(guardVault(input("deposit", deposit, { amount: "0" }), PHONE_VAULT_POLICY), /above zero/);
    const withdraw = await withdrawIxs();
    const wat = kvaultIndex(withdraw);
    await expectRefused(guardVault(input("withdraw", replaceAt(withdraw, wat, withAmount(withdraw[wat], SHARES_10 + 1n))), PHONE_VAULT_POLICY), /different number of shares/);
    // What Kamino itself returned for a wallet with no shares: u64::MAX. Never signed.
    const everything = await recorded("higher-ktx-withdraw-shares.json", null);
    await expectRefused(guardVault(input("withdraw", everything), PHONE_VAULT_POLICY), /'everything'/);
    // A deposit sent as a withdraw, and the other way round.
    await expectRefused(guardVault(input("withdraw", deposit, { amount: "10000000" }), PHONE_VAULT_POLICY), /not a withdrawal|token this action doesn't use/);
  });

  it("a deposit above the compiled ceiling", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    const big = replaceAt(group, at, withAmount(group[at], 10_000_010_000n));
    await expectRefused(guardVault(input("deposit", big, { amount: "10000010000" }), PHONE_VAULT_POLICY), /at most \$10000\.00 at once/);
    // A wider policy cannot lift it: the guard holds the ceiling itself.
    await expectRefused(guardVault(input("deposit", big, { amount: "10000010000" }), { capUsd: 50_000, vaults: PHONE_VAULT_POLICY.vaults }), /at most \$10000\.00 at once/);
    // Above the old $50 is not refused any more.
    const fifty = replaceAt(group, at, withAmount(group[at], 50_010_000n));
    expect(await guardVault(input("deposit", fifty, { amount: "50010000" }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("a wallet that isn't the owner, in the vault instruction or the token account", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", group, { owner: STRANGER }), PHONE_VAULT_POLICY), /wallet|signed/);
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 7, STRANGER))), PHONE_VAULT_POLICY), /share account that isn't your wallet's own/);
  });
});

describe("the higher-yield kill switch", () => {
  it("is off unless it reads exactly on, and needs the main vault switch too", () => {
    expect(vaultHigherEnabled({})).toBe(false);
    expect(vaultHigherEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(vaultHigherEnabled({ KOBBY_VAULT_ENABLED: "on" })).toBe(false);
    expect(vaultHigherEnabled({ KOBBY_VAULT_HIGHER_ENABLED: "on" })).toBe(false);
    expect(vaultHigherEnabled({ KOBBY_VAULT_ENABLED: "off", KOBBY_VAULT_HIGHER_ENABLED: "on" })).toBe(false);
    for (const unreadable of ["true", "1", "yes", "enabled", "maybe", "", "off"]) {
      expect(vaultHigherEnabled({ KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: unreadable }), unreadable).toBe(false);
    }
    expect(vaultHigherEnabled({ KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on" })).toBe(true);
    expect(vaultHigherEnabled({ KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: " ON " })).toBe(true);
    // The steady switch is untouched by it.
    expect(vaultEnabled({ KOBBY_VAULT_ENABLED: "on" })).toBe(true);
    expect(vaultPartEnabled("steady", { KOBBY_VAULT_ENABLED: "on" })).toBe(true);
    expect(vaultPartEnabled("higher", { KOBBY_VAULT_ENABLED: "on" })).toBe(false);
    expect(vaultPartEnabled("higher", ON)).toBe(true);
  });

  it("refuses deposit and withdraw before Kamino is asked, and says which switch", async () => {
    const onlyMain = deps(depositLedger(10_000_000n), { env: { KOBBY_VAULT_ENABLED: "on" } });
    const deposit = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, onlyMain.deps);
    const withdraw = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher" }, onlyMain.deps);
    expect(deposit).toMatchObject({ ok: false, reason: VAULT_HIGHER_OFF_REASON, vault: HIGHER_VAULT.address, groups: [] });
    expect(withdraw).toMatchObject({ ok: false, reason: VAULT_HIGHER_OFF_REASON, groups: [] });
    expect(onlyMain.kamino.calls).toHaveLength(0);
    expect(onlyMain.node.sims).toHaveLength(0);

    const mainOff = deps(depositLedger(10_000_000n), { env: { KOBBY_VAULT_ENABLED: "off", KOBBY_VAULT_HIGHER_ENABLED: "on" } });
    const refused = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, mainOff.deps);
    expect(refused.reason).toBe(VAULT_OFF_REASON);
    expect(mainOff.kamino.calls).toHaveLength(0);
  });

  it("leaves the steady vault on while the higher one is off", async () => {
    const kamino = fakeKamino();
    const steadyLedger = new Ledger();
    const node = fakeVaultConnection(steadyLedger);
    const d: VaultDeps = { fetch: kamino.fetch, connection: node.connection as unknown as Connection, env: { KOBBY_VAULT_ENABLED: "on" }, now: Date.now };
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "steady" }, d);
    // It got past the switch (and failed later, on the empty ledger): Kamino was asked.
    expect(prepared.reason).not.toMatch(/switched off/);
    expect(kamino.calls.length).toBeGreaterThan(0);
  });

  it("the app reads both refusals as 'off' and words the higher one plainly, ending Nothing was sent", () => {
    expect(isVaultOff(VAULT_HIGHER_OFF_REASON)).toBe(true);
    expect(vaultRefusalLine("deposit", VAULT_HIGHER_OFF_REASON)).toBe("Higher-yield vault deposits are switched off right now. Nothing was sent.");
    expect(vaultRefusalLine("withdraw", VAULT_HIGHER_OFF_REASON)).toBe("Higher-yield vault withdrawals are switched off right now. Nothing was sent.");
    expect(depositsBanner("off", "higher").title).toBe("Higher-yield vault deposits are switched off right now");
    expect(depositsBanner("off", "higher").body).toMatch(/Keep the higher-yield part as USDC/);
    expect(depositsBanner("off", "steady").body).toMatch(/Keep the steady part as USDC/);
    expect(depositsBanner("unknown", "higher").title).toMatch(/can't confirm higher-yield vault deposits are on/);
  });
});

describe("the queue acknowledgement", () => {
  it("the device never builds a higher-yield deposit without the tick", () => {
    expect(vaultDepositAsk(KTX_OWNER, 10, "higher")).toBeNull();
    expect(vaultDepositAsk(KTX_OWNER, 10, "higher", 50, { queueAcknowledged: false })).toBeNull();
    const built = vaultDepositAsk(KTX_OWNER, 10, "higher", 50, { queueAcknowledged: true });
    expect(built?.request).toEqual({ action: "deposit", owner: KTX_OWNER, vault: HIGHER_VAULT.address, atomic: "10000000", queueAcknowledged: true });
    expect(built?.input).toEqual({ owner: KTX_OWNER, part: "higher", amountUsdc: 10, queueAcknowledged: true });
    // Over the cap is still refused, ticked or not.
    expect(vaultDepositAsk(KTX_OWNER, 50.01, "higher", 50, { queueAcknowledged: true })).toBeNull();
    // The steady vault needs no tick and its request is unchanged.
    expect(vaultDepositAsk(KTX_OWNER, 10)?.request).toEqual({ action: "deposit", owner: KTX_OWNER, vault: STEADY_VAULT.address, atomic: "10000000" });
    // A withdraw needs none: money coming out is the user's own.
    expect(vaultWithdrawAsk(KTX_OWNER, { amountUsd: 5 }, "higher")?.request.vault).toBe(HIGHER_VAULT.address);
  });

  it("the server refuses a higher-yield deposit without it, before Kamino is asked", async () => {
    for (const queueAcknowledged of [undefined, false]) {
      const { deps: d, kamino, node } = deps(depositLedger(10_000_000n));
      const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged }, d);
      expect(prepared).toMatchObject({ ok: false, reason: QUEUE_ACK_MISSING, groups: [] });
      expect(prepared.reason).toMatch(/Nothing was sent\.$/);
      expect(kamino.calls).toHaveLength(0);
      expect(node.sims).toHaveLength(0);
    }
  });

  it("the warning says, with the live figure, that almost nothing can come out instantly", () => {
    const line = queueWarningLine({ instantUsd: 942, tvlUsd: 22_600_000 });
    expect(line).toBe(
      "Right now about $942 of this vault's $22.6M can come out instantly. Almost nothing can come out instantly, so a withdrawal waits until borrowers repay or new deposits arrive. Kamino gives no usual wait time.",
    );
    expect(queueWarningLine(null)).toMatch(/^Almost all of this vault is lent out\. Almost nothing can come out instantly/);
    expect(queueWarningLine({ instantUsd: Number.NaN, tvlUsd: 0 })).toMatch(/^Almost all of this vault is lent out/);
    // More free than that (recorded later the same day): the warning still says it can fall to almost nothing.
    expect(queueWarningLine({ instantUsd: 1_210_463, tvlUsd: 21_392_452 })).toBe(
      "Right now about $1.2M of this vault's $21.4M can come out instantly. That can fall to almost nothing (about $942 of $22.6M on 9 Dec 2026), and then a withdrawal waits until borrowers repay or new deposits arrive. Kamino gives no usual wait time.",
    );
  });
});

describe("vaultDepositPrepare and vaultWithdrawPrepare, part higher", () => {
  it("prepares the recorded deposit under 1,200 bytes with no lookup table and a limit near 296k", async () => {
    const { deps: d, kamino, node } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.vault).toBe(HIGHER_VAULT.address);
    expect(prepared.atomic).toBe("10000000");
    const group = prepared.groups[0];
    expect(group.addressLookupTableAddresses).toEqual([]);
    expect(group.sizeBytes).toBeGreaterThan(1_000);
    expect(group.sizeBytes).toBeLessThanOrEqual(1_200);
    expect(group.instructions.map((ix) => ix.programId)).toEqual([COMPUTE_BUDGET_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, KVAULT_PROGRAM_ID]);
    expect(node.sims.at(-1)?.computeLimit).toBe(Math.ceil(247_000 * 1.2) + 1_000);
    const post = kamino.calls.find((call) => call.method === "POST");
    expect(post?.body).toEqual({ wallet: KTX_OWNER, kvault: HIGHER_VAULT.address, amount: "10.000000", skipFarm: true });
  });

  it("relay (sign-in wallet): the higher-yield deposit does not fit once Kora pays (1,228 bytes over this vault's 1,200), so it is refused plainly", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare(
      { owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true, relay: true },
      { ...d, relayFeePayer: async () => PublicKey.unique().toBase58() },
    );
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/larger than Plunko expects for this vault/);
  });

  it("relay without a fee payer to ask is refused before anything is simulated", async () => {
    const { deps: d, node } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true, relay: true }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/can't pay the network fee/);
    expect(node.sims).toHaveLength(0);
  });

  it("refuses above the savings total before Kamino is asked", async () => {
    const { deps: d, kamino } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 500.01, part: "higher", queueAcknowledged: true }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe("You can add up to $500.00 more while Plunko is new: savings are limited to $500.00 in total. Nothing was prepared.");
    expect(kamino.calls).toHaveLength(0);
  });

  it("refuses a deposit whose simulation takes more USDC than asked", async () => {
    const { deps: d } = deps(depositLedger(12_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/took more USDC than you asked/);
    expect(prepared.reason).toMatch(/Nothing was sent\.$/);
  });

  it("prepares a withdraw in SHARES at the vault's own share price, never u64::MAX", async () => {
    const balance = 40_000_000n;
    const credited = usdcForShares(SHARES_10, HIGHER_TOKENS_PER_SHARE);
    const { deps: d, kamino } = deps(withdrawLedger(balance, SHARES_10, credited));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher" }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.shares).toBe(SHARES_10.toString());
    expect(prepared.tokensPerShare).toBe(HIGHER_TOKENS_PER_SHARE);
    expect(prepared.all).toBe(false);
    const kvault = prepared.groups[0].instructions.find((ix) => ix.programId === KVAULT_PROGRAM_ID)!;
    expect(Buffer.from(kvault.data, "base64").readBigUInt64LE(8)).toBe(SHARES_10);
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_200);
    const post = kamino.calls.find((call) => call.method === "POST");
    expect(post?.url).toBe("https://api.kamino.finance/ktx/kvault/withdraw");
    expect(post?.body?.kvault).toBe(HIGHER_VAULT.address);
  });

  it("refuses a withdraw above what can come out now, and says it would wait in a queue", async () => {
    const balance = 4_000_000_000n;
    const { deps: d, kamino } = deps(withdrawLedger(balance, 1n, 1n));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 2_000, part: "higher" }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/About \$942\.00 can come out of this vault right now/);
    expect(prepared.reason).toMatch(/waits in a queue until borrowers repay or new deposits arrive/);
    expect(prepared.reason).toMatch(/Nothing was prepared\.$/);
    expect(kamino.calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("refuses a withdraw that burns the shares but returns less than asked (part paid, part queued)", async () => {
    const { deps: d } = deps(withdrawLedger(40_000_000n, SHARES_10, 4_000_000n));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher" }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/only about \$4\.00 would come out now/);
  });
});

// ------------------------------------------------------------------------------ phone check

const BLOCKHASH = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n, slot: 1n };

function compileDeps(): CompileDeps {
  return { feePayer: createNoopSigner(address(KTX_OWNER)), getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => ({}) };
}

function tokenState(mint: string, amount: bigint): AccountState {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(address(mint)), 0);
  data.set(getAddressEncoder().encode(address(KTX_OWNER)), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM_ID, data };
}

function simulator(moves: { usdc: bigint; shares: bigint; sharesPre?: bigint }): PhoneSimulator {
  return async (_wire, watch) => {
    const usdcAta = await ownerAta(KTX_OWNER, USDC_MINT);
    const shareAta = await ownerAta(KTX_OWNER, HIGHER_VAULT.sharesMint);
    const system = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });
    const sharesPre = moves.sharesPre ?? 0n;
    const created = sharesPre === 0n && moves.shares > 0n;
    return {
      ok: true,
      error: null,
      watched: watch.map((entry) => {
        if (entry === KTX_OWNER) return { address: entry, pre: system(1_000_000_000n), post: system(1_000_000_000n - 5_000n - (created ? 2_039_280n : 0n)) };
        if (entry === usdcAta) return { address: entry, pre: tokenState(USDC_MINT, 100_000_000n), post: tokenState(USDC_MINT, 100_000_000n + moves.usdc) };
        if (entry === shareAta) {
          return { address: entry, pre: sharesPre ? tokenState(HIGHER_VAULT.sharesMint, sharesPre) : null, post: tokenState(HIGHER_VAULT.sharesMint, sharesPre + moves.shares) };
        }
        return { address: entry, pre: null, post: null };
      }),
    };
  };
}

async function serverDeposit(): Promise<VaultDepositPreparation> {
  const { deps: d } = deps(depositLedger(10_000_000n));
  const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, d);
  expect(prepared.ok).toBe(true);
  return prepared;
}

function phoneRun(request: VaultRequest, prepared: VaultDepositPreparation, simulate?: PhoneSimulator) {
  return compileAndCheck(
    prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses })),
    { ...compileDeps(), check: vaultPhoneCheck(request, prepared, { simulate }) },
  );
}

const ACKED: VaultRequest = { action: "deposit", owner: KTX_OWNER, vault: HIGHER_VAULT.address, atomic: "10000000", queueAcknowledged: true };
const honest = () => simulator({ usdc: -10_000_000n, shares: SHARES_10 });

describe("vaultPhoneCheck on the phone's own compile, part higher", () => {
  it("passes the server's own preparation: every key static, the phone's bytes under 1,200", async () => {
    const compiled = await phoneRun(ACKED, await serverDeposit(), honest());
    expect(compiled[0].loaded).toEqual({ writable: [], readonly: [] });
    expect(compiled[0].sizeBytes).toBeGreaterThan(1_000);
    expect(compiled[0].sizeBytes).toBeLessThanOrEqual(1_200);
  });

  it("refuses when the acknowledgement is missing, even with an honest server and an honest simulation", async () => {
    const prepared = await serverDeposit();
    const { queueAcknowledged: _dropped, ...unticked } = ACKED as VaultRequest & { action: "deposit" };
    await expect(phoneRun(unticked, prepared, honest())).rejects.toThrow(/haven't confirmed the withdrawal-queue warning/);
    await expect(phoneRun({ ...ACKED, queueAcknowledged: false }, prepared, honest())).rejects.toThrow(/Nothing was sent/);
  });

  it("refuses a preparation for the steady vault when the user asked for the higher one, and the other way round", async () => {
    const prepared = await serverDeposit();
    await expect(phoneRun({ ...ACKED, vault: STEADY_VAULT.address }, prepared, honest())).rejects.toThrow(/different vault action/);
    await expect(phoneRun(ACKED, { ...prepared, vault: STEADY_VAULT.address }, honest())).rejects.toThrow(/different vault action/);
  });

  it("refuses an amount that isn't what the user typed", async () => {
    await expect(phoneRun({ ...ACKED, atomic: "5000000" }, await serverDeposit(), honest())).rejects.toThrow(/different vault action/);
  });

  it("refuses a server preparation that names a lookup table other than the vault's own", async () => {
    const prepared = await serverDeposit();
    prepared.groups[0].addressLookupTableAddresses = [STEADY_VAULT.lookupTable];
    await expect(
      compileAndCheck([{ instructions: prepared.groups[0].instructions, addressLookupTableAddresses: [] }], {
        ...compileDeps(),
        check: vaultPhoneCheck(ACKED, prepared, { simulate: honest() }),
      }),
    ).rejects.toThrow(/lookup table that isn't the vault's own/);
  });

  it("refuses an extra instruction slipped into the prepared group", async () => {
    const prepared = await serverDeposit();
    const memo: SerializedInstruction = { programId: MEMO, keys: [], data: Buffer.from("x").toString("base64") };
    prepared.groups[0] = { ...prepared.groups[0], instructions: [...prepared.groups[0].instructions, memo] };
    await expect(phoneRun(ACKED, prepared, honest())).rejects.toThrow(/program Plunko doesn't expect/);
  });

  it("refuses when this phone's simulation takes more USDC than asked, or there is no simulation", async () => {
    const prepared = await serverDeposit();
    await expect(phoneRun(ACKED, prepared, simulator({ usdc: -12_000_000n, shares: SHARES_10 }))).rejects.toThrow(/took more USDC/);
    await expect(phoneRun(ACKED, prepared, undefined)).rejects.toThrow();
  });
});

describe("instant now, position and rates for the higher-yield vault", () => {
  it("reads a tiny instant figure against the vault's size from the recorded Kamino responses", async () => {
    const kamino = fakeKamino();
    const reading = await readVaultInstant({ fetch: kamino.fetch, now: () => Date.parse("2026-12-09T17:15:00Z") }, "higher");
    expect(reading.part).toBe("higher");
    expect(reading.vault).toBe(HIGHER_VAULT.address);
    expect(reading.tvlUsd).toBeGreaterThan(20_000_000);
    // Recorded at 17:13 UTC on 9 Dec: nothing idle, about $1.21M unlent in one reserve (5.7% of
    // the vault). Hours earlier the same sum was about $942: the figure moves fast.
    expect(reading.idleUsd).toBeLessThan(1);
    expect(reading.instantUsd).toBeCloseTo(1_210_463.84, 1);
    expect(reading.instantPct).toBeGreaterThan(0.05);
    expect(reading.instantPct).toBeLessThan(0.06);
    expect(kamino.calls.every((call) => call.url.startsWith("https://api.kamino.finance/"))).toBe(true);
    expect(kamino.calls.some((call) => call.url.includes(`/kvaults/vaults/${HIGHER_VAULT.address}/allocations`))).toBe(true);
  });

  it("Check's live line says plainly that almost nothing can come out instantly", () => {
    const line = liveInstantNow("higher", 15, INSTANT_HIGHER);
    expect(line.live).toBe(true);
    expect(line.line).toBe(
      "About $942.00 of this vault's $22.6M can come out instantly now. Almost nothing can come out instantly, so a withdrawal waits until borrowers repay or new deposits arrive.",
    );
    expect(line.yours).toBe("Your $15.00: it could come out now, but every saver shares that same small amount.");
    expect(line.source?.url).toContain(HIGHER_VAULT.address);
    expect(liveInstantNow("higher", 2_000, INSTANT_HIGHER).yours).toMatch(/about \$942\.00 could come out now; the rest would wait in line/);
    // The steady vault's reading is never shown for the higher one, and a failed read falls back to the dated line.
    expect(liveInstantNow("higher", 15, { ...INSTANT_HIGHER, part: "steady" }).live).toBe(false);
    expect(liveInstantNow("higher", 15, { ok: false, reason: "x" }).line).toBe(instantNow("higher", 15).line);
    // With more free (as recorded later the same day) it still says the figure can fall to almost nothing.
    const roomy = liveInstantNow("higher", 15, { ...INSTANT_HIGHER, instantUsd: 1_210_463, instantPct: 0.0566, tvlUsd: 21_392_452 });
    expect(roomy.line).toBe(
      "About $1.2M can come out instantly now (6% of the vault). That can fall to almost nothing (about $942 of $22.6M on 9 Dec 2026), and then a withdrawal waits until borrowers repay or new deposits arrive.",
    );
    expect(roomy.yours).toBe("Your $15.00: it could come out now. Plan for it to wait.");
    // The steady vault keeps its own wording.
    expect(liveInstantNow("steady", 15, { ...INSTANT_HIGHER, part: "steady", instantUsd: 9_200_000, instantPct: 0.69 }).line).toMatch(/Other savers share this cash/);
  });

  it("reads the wallet's position from its own share account at the vault's share price", async () => {
    const kamino = fakeKamino();
    const ledger = new Ledger();
    ledger.set(HIGHER_SHARE_ATA, tokenAccount(HIGHER_SHARES, OWNER, 20_000_000n));
    const node = fakeVaultConnection(ledger);
    const position = await vaultPosition(KTX_OWNER, "higher", { fetch: kamino.fetch, now: Date.now, connection: node.connection as unknown as Connection });
    expect(position).toMatchObject({ ok: true, part: "higher", vault: HIGHER_VAULT.address, shares: "20000000", tokensPerShare: HIGHER_TOKENS_PER_SHARE });
    if (position.ok) expect(position.valueUsd).toBeCloseTo(20 * Number(HIGHER_TOKENS_PER_SHARE), 5);
    const none = await vaultPosition(KTX_OWNER, "higher", { fetch: kamino.fetch, now: Date.now, connection: fakeVaultConnection(new Ledger()).connection as unknown as Connection });
    expect(none).toMatchObject({ ok: true, shares: "0", valueUsd: 0 });
  });

  it("Track counts the higher-yield vault toward a dollar goal", () => {
    const totals = trackTotals({ currency: "USD", usdc: 5, vaultUsd: 10, higherUsd: 7.5, jitoAtomic: null, jitoPriceUsd: null });
    expect(totals.saved).toBe(22.5);
    expect(totals.counted).toEqual(["the USDC in your wallet", "your Steakhouse vault savings", "your higher-yield vault savings"]);
    expect(trackTotals({ currency: "USD", usdc: 5, vaultUsd: 10, jitoAtomic: null, jitoPriceUsd: null }).saved).toBe(15);
    expect(trackTotals({ currency: "BRL", usdc: 5, vaultUsd: 10, higherUsd: 7.5, jitoAtomic: null, jitoPriceUsd: null }).saved).toBe(0);
  });

  it("reads today's and the 90-day rate for both vaults from Kamino's metrics, as percents", async () => {
    const kamino = fakeKamino();
    const now = Date.parse("2026-12-09T17:15:00Z");
    const rates = await vaultRates({ fetch: kamino.fetch, now: () => now });
    expect(rates).toEqual({
      ok: true,
      parts: { steady: { todayPct: 2.79, last90dPct: 4.38 }, higher: { todayPct: 7.55, last90dPct: 6.06 } },
      readAt: "2026-12-09T17:15:00.000Z",
      stale: false,
      source: "Kamino API",
    });
    // Cached for 10 minutes; then a failed read serves the last good answer marked stale, then nothing.
    const calls = kamino.calls.length;
    await vaultRates({ fetch: kamino.fetch, now: () => now + 60_000 });
    expect(kamino.calls.length).toBe(calls);
    kamino.state.down = true;
    expect(await vaultRates({ fetch: kamino.fetch, now: () => now + 11 * 60_000 })).toMatchObject({ ok: true, stale: true });
    expect(await vaultRates({ fetch: kamino.fetch, now: () => now + 2 * 60 * 60_000 })).toMatchObject({ ok: false });
  });

  it("refuses a rate that is not a plausible percent", async () => {
    const kamino = fakeKamino({ metrics: { ...fixture<Record<string, unknown>>("metrics.json"), apy90d: "7.5" } });
    expect(await vaultRates({ fetch: kamino.fetch, now: Date.now })).toMatchObject({ ok: false });
  });
});
