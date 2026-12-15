import { createCloseAccountInstruction } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { address, createNoopSigner, getAddressEncoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { ASSOCIATED_TOKEN_PROGRAM_ID, COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { PHONE_VAULT_POLICY } from "../lib/wallet/phone-policy";
import type { AccountState } from "../lib/wallet/trade-balances";
import { ownerAta } from "../lib/wallet/trade-guard";
import type { PhoneSimulator } from "../lib/wallet/trade-phone";
import { compileAndCheck, compileWithTables, TradeRefusal, type CompileDeps } from "../lib/wallet/trade-send";
import { guardVault, type VaultGuardInput } from "../lib/wallet/vault-guard";
import { vaultPhoneCheck } from "../lib/wallet/vault-phone";
import { instructionsFromKtx } from "../server/services/vault";
import type { SerializedInstruction } from "../shared/portfolio";
import { JITOSOL_MINT, USDC_MINT, VAULT_TOTAL_CEILING_USD, WSOL_MINT } from "../shared/trade";
import {
  FARMS_PROGRAM_ID,
  KLEND_PROGRAM_ID,
  KVAULT_DEPOSIT_DISCRIMINATOR,
  KVAULT_PROGRAM_ID,
  KVAULT_WITHDRAW_DISCRIMINATOR,
  STEADY_VAULT,
  U64_MAX,
  type VaultDepositPreparation,
  type VaultRequest,
  type VaultWithdrawPreparation,
} from "../shared/vault";
import { serialize } from "./helpers/trade-builders";
import { depositLedger, fakeVaultConnection, fixture, KTX_OWNER, OWNER } from "./helpers/vault-fixtures";

/**
 * The vault guard's allow-list, one refusal per rule, on the instructions of the recorded KTX
 * responses (tests/fixtures/kamino/). Then the phone check end to end: the phone's own compile,
 * the guard on its decompiled message, and the phone simulation's balance rule. Nothing signs.
 */

const SHARES_10 = 9_350_249n;
const STRANGER = new PublicKey(new Uint8Array(32).fill(7)).toBase58();
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

async function recorded(name: string, rewrite: bigint | null): Promise<SerializedInstruction[]> {
  const node = fakeVaultConnection(depositLedger(1n));
  return instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>(name).transaction, STEADY_VAULT, KTX_OWNER, rewrite);
}

const depositIxs = () => recorded("ktx-deposit-10.json", null);
const withdrawIxs = () => recorded("ktx-withdraw-shares.json", SHARES_10);

function input(action: "deposit" | "withdraw", group: SerializedInstruction[], patch: Partial<VaultGuardInput> = {}): VaultGuardInput {
  return {
    action,
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    amount: action === "deposit" ? "10000000" : SHARES_10.toString(),
    groups: [group],
    transactionBytes: [910],
    lookupTables: [[]],
    ...patch,
  };
}

const kvaultIndex = (group: SerializedInstruction[]) => group.findIndex((ix) => ix.programId === KVAULT_PROGRAM_ID);

function withData(ix: SerializedInstruction, data: Buffer): SerializedInstruction {
  return { ...ix, data: data.toString("base64") };
}

function withKey(ix: SerializedInstruction, index: number, patch: Partial<SerializedInstruction["keys"][number]>): SerializedInstruction {
  return { ...ix, keys: ix.keys.map((key, at) => (at === index ? { ...key, ...patch } : key)) };
}

function replaceAt(group: SerializedInstruction[], index: number, ix: SerializedInstruction): SerializedInstruction[] {
  return group.map((entry, at) => (at === index ? ix : entry));
}

async function expectRefused(promise: Promise<{ ok: boolean; reason?: string }>, pattern: RegExp) {
  const result = await promise;
  expect(result.ok).toBe(false);
  expect((result as { reason: string }).reason).toMatch(pattern);
}

describe("recorded KTX shape (pins)", () => {
  it("deposit: ATA createIdempotent for the share mint, one kvault deposit, owner the only signer", async () => {
    const group = await depositIxs();
    expect(group.map((ix) => ix.programId)).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID, KVAULT_PROGRAM_ID]);
    expect(group[0].keys[3].pubkey).toBe(STEADY_VAULT.sharesMint);
    const kvault = group[1];
    const data = Buffer.from(kvault.data, "base64");
    expect(data.length).toBe(16);
    expect([...data.subarray(0, 8)]).toEqual([...KVAULT_DEPOSIT_DISCRIMINATOR]);
    expect(data.subarray(0, 8).toString("hex")).toBe("f223c68952e1f2b6");
    expect(kvault.keys[0]).toMatchObject({ pubkey: KTX_OWNER, isSigner: true });
    expect(kvault.keys[1].pubkey).toBe(STEADY_VAULT.address);
    expect(group.flatMap((ix) => ix.keys).filter((key) => key.isSigner).every((key) => key.pubkey === KTX_OWNER)).toBe(true);
    expect(group.some((ix) => ix.programId === KLEND_PROGRAM_ID)).toBe(false);
    expect(await guardVault(input("deposit", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("withdraw: ATA createIdempotent for USDC, one kvault withdraw carrying the exact shares", async () => {
    const group = await withdrawIxs();
    expect(group.map((ix) => ix.programId)).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID, KVAULT_PROGRAM_ID]);
    expect(group[0].keys[3].pubkey).toBe(USDC_MINT);
    const data = Buffer.from(group[1].data, "base64");
    expect(data.subarray(0, 8).toString("hex")).toBe("1383709baadc2239");
    expect([...data.subarray(0, 8)]).toEqual([...KVAULT_WITHDRAW_DISCRIMINATOR]);
    expect(data.readBigUInt64LE(8)).toBe(SHARES_10);
    expect(await guardVault(input("withdraw", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("accepts the server's compute limit and a capped priority price", async () => {
    const group = [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 })), serialize(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 })), ...(await depositIxs())];
    expect(await guardVault(input("deposit", group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });
});

describe("guardVault refuses", () => {
  it("another program at top level (Memo, System, Kamino Lend)", async () => {
    const group = await depositIxs();
    const memo: SerializedInstruction = { programId: MEMO, keys: [], data: Buffer.from("hi").toString("base64") };
    await expectRefused(guardVault(input("deposit", [...group, memo]), PHONE_VAULT_POLICY), /program Plunko doesn't expect/);
    const transfer = serialize(SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: new PublicKey(STRANGER), lamports: 1 }));
    await expectRefused(guardVault(input("deposit", [...group, transfer]), PHONE_VAULT_POLICY), /System/);
    const klend: SerializedInstruction = { programId: KLEND_PROGRAM_ID, keys: [], data: "" };
    await expectRefused(guardVault(input("deposit", [...group, klend]), PHONE_VAULT_POLICY), /Kamino Lend/);
  });

  it("a second kvault instruction", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", [...group, group[kvaultIndex(group)]]), PHONE_VAULT_POLICY), /more than one vault instruction/);
  });

  it("no kvault instruction at all", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", [group[0]]), PHONE_VAULT_POLICY), /no vault deposit instruction/);
  });

  it("a vault that isn't the pinned one", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 1, { pubkey: STRANGER }))), PHONE_VAULT_POLICY), /different vault/);
    await expectRefused(guardVault(input("deposit", group, { vault: STRANGER }), PHONE_VAULT_POLICY), /not one Plunko saves in/);
    await expectRefused(guardVault(input("deposit", group), { capUsd: 50, vaults: [] }), /not one Plunko saves in/);
  });

  it("the wrong discriminator (a withdraw sent as a deposit, and the reverse)", async () => {
    const deposit = await depositIxs();
    const withdraw = await withdrawIxs();
    // Only the kvault instruction, so the token-account rule (share vs USDC mint) doesn't fire first.
    await expectRefused(guardVault(input("withdraw", [deposit[kvaultIndex(deposit)]], { amount: "10000000" }), PHONE_VAULT_POLICY), /not a withdrawal/);
    await expectRefused(guardVault(input("deposit", [withdraw[kvaultIndex(withdraw)]], { amount: SHARES_10.toString() }), PHONE_VAULT_POLICY), /not a deposit/);
    const at = kvaultIndex(deposit);
    const data = Buffer.from(deposit[at].data, "base64");
    data[0] ^= 0xff;
    await expectRefused(guardVault(input("deposit", replaceAt(deposit, at, withData(deposit[at], data))), PHONE_VAULT_POLICY), /not a deposit/);
  });

  it("data that isn't exactly 16 bytes", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    const longer = Buffer.concat([Buffer.from(group[at].data, "base64"), Buffer.from([0])]);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withData(group[at], longer))), PHONE_VAULT_POLICY), /data Plunko doesn't expect/);
  });

  it("an extra signer", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 13, { isSigner: true }))), PHONE_VAULT_POLICY), /signature from a key that isn't your wallet/);
  });

  it("an owner that isn't account 0 or doesn't sign", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 0, { isSigner: false }))), PHONE_VAULT_POLICY), /not signed by your wallet/);
    await expectRefused(guardVault(input("deposit", group, { owner: STRANGER }), PHONE_VAULT_POLICY), /isn't your wallet|not signed by your wallet/);
  });

  it("the wallet named a second time inside the kvault instruction", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 15, { pubkey: KTX_OWNER }))), PHONE_VAULT_POLICY), /second place/);
  });

  it("a USDC or share account that isn't the wallet's own", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 6, { pubkey: STRANGER }))), PHONE_VAULT_POLICY), /USDC account that isn't your wallet's own/);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 7, { pubkey: STRANGER }))), PHONE_VAULT_POLICY), /share account that isn't your wallet's own/);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 2, { pubkey: STRANGER }))), PHONE_VAULT_POLICY), /token vault/);
    await expectRefused(guardVault(input("deposit", replaceAt(group, at, withKey(group[at], 5, { pubkey: STRANGER }))), PHONE_VAULT_POLICY), /share mint/);
  });

  it("Kamino Farms instructions (KTX without skipFarm)", async () => {
    const node = fakeVaultConnection(depositLedger(1n));
    const farm = await instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>("ktx-deposit-10-farm.json").transaction, STEADY_VAULT, KTX_OWNER, null);
    expect(farm.some((ix) => ix.programId === FARMS_PROGRAM_ID)).toBe(true);
    await expectRefused(guardVault(input("deposit", farm), PHONE_VAULT_POLICY), /Kamino farm/);
  });

  it("a Token CloseAccount, even of the wallet's own share account back to the wallet", async () => {
    const group = await withdrawIxs();
    const shareAta = new PublicKey(await ownerAta(KTX_OWNER, STEADY_VAULT.sharesMint));
    const close = serialize(createCloseAccountInstruction(shareAta, OWNER, OWNER));
    expect(close.programId).toBe(TOKEN_PROGRAM_ID);
    await expectRefused(guardVault(input("withdraw", [...group, close]), PHONE_VAULT_POLICY), /token instruction/);
  });

  it("u64::MAX ('withdraw everything') and an amount other than the one asked", async () => {
    const group = await withdrawIxs();
    const at = kvaultIndex(group);
    const max = Buffer.from(group[at].data, "base64");
    max.writeBigUInt64LE(U64_MAX, 8);
    await expectRefused(guardVault(input("withdraw", replaceAt(group, at, withData(group[at], max))), PHONE_VAULT_POLICY), /everything/);
    await expectRefused(guardVault(input("withdraw", group, { amount: U64_MAX.toString() }), PHONE_VAULT_POLICY), /everything|whole number/);
    await expectRefused(guardVault(input("withdraw", group, { amount: (SHARES_10 - 1n).toString() }), PHONE_VAULT_POLICY), /different number of shares/);
    await expectRefused(guardVault(input("withdraw", group, { amount: "0" }), PHONE_VAULT_POLICY), /above zero/);
  });

  it("a deposit above the compiled ceiling, or above a lower policy cap", async () => {
    const group = await depositIxs();
    const at = kvaultIndex(group);
    const withAmount = (atomic: bigint) => {
      const data = Buffer.from(group[at].data, "base64");
      data.writeBigUInt64LE(atomic, 8);
      return replaceAt(group, at, withData(group[at], data));
    };
    expect(VAULT_TOTAL_CEILING_USD).toBe(10_000);
    // The phone's policy is the hard ceiling: $10,000.01 is refused, $10,000 passes.
    await expectRefused(guardVault(input("deposit", withAmount(10_000_010_000n), { amount: "10000010000" }), PHONE_VAULT_POLICY), /at most \$10000\.00 at once/);
    expect(await guardVault(input("deposit", withAmount(10_000_000_000n), { amount: "10000000000" }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
    // A policy cannot raise it above the ceiling.
    await expectRefused(
      guardVault(input("deposit", withAmount(10_000_010_000n), { amount: "10000010000" }), { capUsd: 1_000_000, vaults: PHONE_VAULT_POLICY.vaults }),
      /at most \$10000\.00 at once/,
    );
    // A lower policy (the server's, holding the saver's total cap) still binds.
    await expectRefused(guardVault(input("deposit", withAmount(500_010_000n), { amount: "500010000" }), { capUsd: 500, vaults: PHONE_VAULT_POLICY.vaults }), /at most \$500\.00 at once/);
    // The phone no longer refuses a legitimate deposit above the old $50.
    expect(await guardVault(input("deposit", withAmount(50_010_000n), { amount: "50010000" }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("a withdraw is not capped", async () => {
    const group = await withdrawIxs();
    const at = kvaultIndex(group);
    const big = Buffer.from(group[at].data, "base64");
    big.writeBigUInt64LE(500_000_000n, 8);
    expect(await guardVault(input("withdraw", replaceAt(group, at, withData(group[at], big)), { amount: "500000000" }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("a token account for the wrong mint, for someone else, or a second one", async () => {
    const deposit = await depositIxs();
    const usdcAta = serialize(
      new TransactionInstruction({
        programId: new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID),
        keys: [
          { pubkey: OWNER, isSigner: true, isWritable: true },
          { pubkey: new PublicKey(await ownerAta(KTX_OWNER, USDC_MINT)), isSigner: false, isWritable: true },
          { pubkey: OWNER, isSigner: false, isWritable: false },
          { pubkey: new PublicKey(USDC_MINT), isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          { pubkey: new PublicKey(TOKEN_PROGRAM_ID), isSigner: false, isWritable: false },
        ],
        data: Buffer.from([1]),
      }),
    );
    await expectRefused(guardVault(input("deposit", replaceAt(deposit, 0, usdcAta)), PHONE_VAULT_POLICY), /token this action doesn't use/);
    await expectRefused(guardVault(input("deposit", [deposit[0], ...deposit]), PHONE_VAULT_POLICY), /more than one token account/);
    await expectRefused(guardVault(input("deposit", replaceAt(deposit, 0, withKey(deposit[0], 2, { pubkey: STRANGER, isSigner: false }))), PHONE_VAULT_POLICY), /wallet that isn't yours/);
    await expectRefused(guardVault(input("deposit", replaceAt(deposit, 0, withData(deposit[0], Buffer.from([0])))), PHONE_VAULT_POLICY), /other than create/);
  });

  it("a lookup table that isn't the vault's own", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [[STRANGER]] }), PHONE_VAULT_POLICY), /lookup table that isn't the vault's own/);
    await expectRefused(guardVault(input("deposit", group, { lookupTables: [[STEADY_VAULT.lookupTable, STEADY_VAULT.lookupTable]] }), PHONE_VAULT_POLICY), /lookup table/);
    expect(await guardVault(input("deposit", group, { lookupTables: [[STEADY_VAULT.lookupTable]] }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("more than one transaction, an oversize transaction, or a priority fee above 0.0005 SOL", async () => {
    const group = await depositIxs();
    await expectRefused(guardVault(input("deposit", group, { groups: [group, group], transactionBytes: [910, 910] }), PHONE_VAULT_POLICY), /one transaction/);
    await expectRefused(guardVault(input("deposit", group, { transactionBytes: [1_233] }), PHONE_VAULT_POLICY), /1232/);
    const pricey = [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 })), serialize(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5_000_000 })), ...group];
    await expectRefused(guardVault(input("deposit", pricey), PHONE_VAULT_POLICY), /priority fee/);
    expect(pricey[0].programId).toBe(COMPUTE_BUDGET_PROGRAM_ID);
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

/** The phone RPC's simulation: USDC and shares move by the given deltas; the wallet pays the fee and any created rent. */
function simulator(moves: { usdc: bigint; shares: bigint; sharesPre?: bigint; ok?: boolean }): PhoneSimulator {
  return async (_wire, watch) => {
    const usdcAta = await ownerAta(KTX_OWNER, USDC_MINT);
    const shareAta = await ownerAta(KTX_OWNER, STEADY_VAULT.sharesMint);
    const system = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });
    const sharesPre = moves.sharesPre ?? 0n;
    const created = sharesPre === 0n && moves.shares > 0n;
    return {
      ok: moves.ok ?? true,
      error: null,
      watched: watch.map((entry) => {
        if (entry === KTX_OWNER) return { address: entry, pre: system(1_000_000_000n), post: system(1_000_000_000n - 5_000n - (created ? 2_039_280n : 0n)) };
        if (entry === usdcAta) return { address: entry, pre: tokenState(USDC_MINT, 100_000_000n), post: tokenState(USDC_MINT, 100_000_000n + moves.usdc) };
        if (entry === shareAta) {
          return { address: entry, pre: sharesPre ? tokenState(STEADY_VAULT.sharesMint, sharesPre) : null, post: tokenState(STEADY_VAULT.sharesMint, sharesPre + moves.shares) };
        }
        return { address: entry, pre: null, post: null };
      }),
    };
  };
}

function preparedGroup(instructions: SerializedInstruction[]) {
  return { instructions, addressLookupTableAddresses: [] as string[], simulation: { ok: true, logs: [], error: null, unitsConsumed: 165_000, feeLamports: 5_000 }, sizeBytes: 910 };
}

async function depositPrepared(patch: Partial<VaultDepositPreparation> = {}): Promise<VaultDepositPreparation> {
  const instructions = [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 199_000 })), ...(await depositIxs())];
  return {
    ok: true,
    reason: null,
    action: "deposit",
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    groups: [preparedGroup(instructions)],
    valueUsd: 10,
    capUsd: 50,
    preparedAt: "",
    source: null,
    atomic: "10000000",
    rentLamports: 2_039_280,
    ...patch,
  };
}

async function withdrawPrepared(patch: Partial<VaultWithdrawPreparation> = {}): Promise<VaultWithdrawPreparation> {
  const instructions = [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 189_000 })), ...(await withdrawIxs())];
  return {
    ok: true,
    reason: null,
    action: "withdraw",
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    groups: [preparedGroup(instructions)],
    valueUsd: 10,
    capUsd: 50,
    preparedAt: "",
    source: null,
    shares: SHARES_10.toString(),
    expectedAtomic: "9999999",
    tokensPerShare: "1.0694901891821284539",
    all: false,
    rentLamports: 0,
    ...patch,
  };
}

const DEPOSIT_REQUEST: VaultRequest = { action: "deposit", owner: KTX_OWNER, vault: STEADY_VAULT.address, atomic: "10000000" };
const WITHDRAW_REQUEST: VaultRequest = { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 10, all: false };

async function phoneRun(request: VaultRequest, prepared: VaultDepositPreparation | VaultWithdrawPreparation, simulate?: PhoneSimulator) {
  return compileAndCheck(
    prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses })),
    { ...compileDeps(), check: vaultPhoneCheck(request, prepared, { simulate }) },
  );
}

describe("vaultPhoneCheck on the phone's own compile", () => {
  it("passes an honest deposit; the compiled message is under 1,000 bytes with every key static", async () => {
    const prepared = await depositPrepared();
    const compiled = await phoneRun(DEPOSIT_REQUEST, prepared, simulator({ usdc: -10_000_000n, shares: 9_350_241n }));
    expect(compiled[0].sizeBytes).toBeLessThanOrEqual(1_000);
    expect(compiled[0].loaded).toEqual({ writable: [], readonly: [] });
  });

  it("passes an honest withdraw", async () => {
    const compiled = await phoneRun(WITHDRAW_REQUEST, await withdrawPrepared(), simulator({ usdc: 9_999_999n, shares: -SHARES_10, sharesPre: 40_000_000n }));
    expect(compiled[0].sizeBytes).toBeLessThanOrEqual(1_000);
  });

  it("refuses a deposit amount that isn't what the user typed", async () => {
    const request: VaultRequest = { ...DEPOSIT_REQUEST, atomic: "5000000" };
    await expect(phoneRun(request, await depositPrepared(), simulator({ usdc: -5_000_000n, shares: 1n }))).rejects.toThrow(/different vault action/);
  });

  it("refuses a preparation for another wallet or vault", async () => {
    await expect(phoneRun({ ...DEPOSIT_REQUEST, owner: STRANGER }, await depositPrepared(), simulator({ usdc: -10_000_000n, shares: 1n }))).rejects.toThrow(TradeRefusal);
    await expect(phoneRun({ ...DEPOSIT_REQUEST, vault: STRANGER }, await depositPrepared({ vault: STRANGER }), simulator({ usdc: -10_000_000n, shares: 1n }))).rejects.toThrow(/not one Plunko saves in/);
  });

  it("refuses a server preparation that names a lookup table", async () => {
    const prepared = await depositPrepared();
    prepared.groups[0].addressLookupTableAddresses = [STRANGER];
    await expect(
      compileAndCheck([{ instructions: prepared.groups[0].instructions, addressLookupTableAddresses: [] }], {
        ...compileDeps(),
        check: vaultPhoneCheck(DEPOSIT_REQUEST, prepared, { simulate: simulator({ usdc: -10_000_000n, shares: 1n }) }),
      }),
    ).rejects.toThrow(/lookup table/);
  });

  it("refuses when the phone simulation takes more USDC than typed, mints no shares, or fails", async () => {
    const prepared = await depositPrepared();
    await expect(phoneRun(DEPOSIT_REQUEST, prepared, simulator({ usdc: -10_000_001n, shares: 9_350_241n }))).rejects.toThrow(/more USDC than you asked/);
    await expect(phoneRun(DEPOSIT_REQUEST, prepared, simulator({ usdc: -10_000_000n, shares: 0n }))).rejects.toThrow(/no vault shares/);
    await expect(phoneRun(DEPOSIT_REQUEST, prepared, simulator({ usdc: -10_000_000n, shares: 1n, ok: false }))).rejects.toThrow(/failed when this phone simulated/);
    await expect(phoneRun(DEPOSIT_REQUEST, prepared)).rejects.toThrow(/couldn't simulate/);
  });

  it("refuses a withdraw that would only partly come out now", async () => {
    await expect(phoneRun(WITHDRAW_REQUEST, await withdrawPrepared(), simulator({ usdc: 4_000_000n, shares: -SHARES_10, sharesPre: 40_000_000n }))).rejects.toThrow(
      /only about \$4\.00 would come out now/,
    );
  });

  it("refuses a withdraw that pays out far more than the dollars typed (shares from a lying server)", async () => {
    const big = 30_000_000n;
    const prepared = await withdrawPrepared({ shares: big.toString() });
    const at = kvaultIndex(prepared.groups[0].instructions);
    const data = Buffer.from(prepared.groups[0].instructions[at].data, "base64");
    data.writeBigUInt64LE(big, 8);
    prepared.groups[0].instructions[at] = withData(prepared.groups[0].instructions[at], data);
    await expect(phoneRun(WITHDRAW_REQUEST, prepared, simulator({ usdc: 32_000_000n, shares: -big, sharesPre: 40_000_000n }))).rejects.toThrow(/more than the \$10\.00/);
  });

  it("refuses a withdraw that burns other than the prepared shares", async () => {
    await expect(phoneRun(WITHDRAW_REQUEST, await withdrawPrepared(), simulator({ usdc: 10_000_000n, shares: -(SHARES_10 + 5n), sharesPre: 40_000_000n }))).rejects.toThrow(
      /different number of shares/,
    );
  });

  it("refuses 'withdraw everything' that leaves shares behind, and a server that turned a dollar request into everything only with all set", async () => {
    const allRequest: VaultRequest = { ...WITHDRAW_REQUEST, amountUsd: null, all: true };
    await expect(phoneRun(allRequest, await withdrawPrepared(), simulator({ usdc: 10_000_000n, shares: -SHARES_10, sharesPre: 40_000_000n }))).rejects.toThrow(/different vault action/);
    await expect(phoneRun(allRequest, await withdrawPrepared({ all: true }), simulator({ usdc: 10_000_000n, shares: -SHARES_10, sharesPre: 40_000_000n }))).rejects.toThrow(/left shares behind/);
    await phoneRun(allRequest, await withdrawPrepared({ all: true }), simulator({ usdc: 10_000_000n, shares: -SHARES_10, sharesPre: SHARES_10 }));
  });

  it("refuses when the simulation touches a token the action doesn't use", async () => {
    const base = simulator({ usdc: -10_000_000n, shares: 9_350_241n });
    const jito = await ownerAta(KTX_OWNER, JITOSOL_MINT);
    const sim: PhoneSimulator = async (wire, watch) => {
      const run = await base(wire, watch);
      return { ...run, watched: run.watched?.map((entry) => (entry.address === jito ? { address: entry.address, pre: tokenState(JITOSOL_MINT, 5n), post: tokenState(JITOSOL_MINT, 0n) } : entry)) ?? null };
    };
    await expect(phoneRun(DEPOSIT_REQUEST, await depositPrepared(), sim)).rejects.toThrow(/token from your wallet that this action doesn't use/);
    expect(WSOL_MINT).toBeTruthy();
  });

  it("compileWithTables keeps the size the spike measured (deposit 910, withdraw 943, +/- a few bytes)", async () => {
    const deposit = await compileWithTables([{ instructions: [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 199_000 })), serialize(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 })), ...(await depositIxs())], addressLookupTableAddresses: [] }], compileDeps());
    const withdraw = await compileWithTables([{ instructions: [serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 189_000 })), serialize(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 })), ...(await withdrawIxs())], addressLookupTableAddresses: [] }], compileDeps());
    expect(deposit[0].sizeBytes).toBe(910);
    expect(withdraw[0].sizeBytes).toBe(943);
  });
});
