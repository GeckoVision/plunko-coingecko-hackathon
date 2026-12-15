import { NATIVE_MINT } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, VersionedTransaction, type Connection } from "@solana/web3.js";
import { address, createNoopSigner, getAddressEncoder, type Address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { PHONE_VAULT_POLICY } from "../lib/wallet/phone-policy";
import type { AccountState } from "../lib/wallet/trade-balances";
import { ownerAta, requiredStaticAccounts } from "../lib/wallet/trade-guard";
import type { PhoneSimulator } from "../lib/wallet/trade-phone";
import { compileAndCheck, compileWithTables, type CompileDeps } from "../lib/wallet/trade-send";
import { guardVault, type VaultGuardInput } from "../lib/wallet/vault-guard";
import { vaultPhoneCheck } from "../lib/wallet/vault-phone";
import { instructionsFromKtx, vaultWithdrawPrepare, type VaultDeps } from "../server/services/vault";
import { relaySign, type RelayDeps } from "../server/services/relay";
import { guardView, sponsorShareRent } from "../lib/wallet/relay-send";
import type { SerializedInstruction } from "../shared/portfolio";
import { JITOSOL_MINT, USDC_MINT } from "../shared/trade";
import {
  HIGHER_VAULT,
  KVAULT_PROGRAM_ID,
  KVAULT_WITHDRAW_DISCRIMINATOR,
  KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR,
  KVAULT_WITHDRAW_RESERVE_LAYOUT,
  STEADY_VAULT,
  sharesForUsdc,
  usdcForShares,
  type VaultInstant,
  type VaultRequest,
  type VaultWithdrawPreparation,
} from "../shared/vault";
import { ata, serialize } from "./helpers/trade-builders";
import { FEE, Ledger, tokenAccount, wallet, WALLET_LAMPORTS } from "./helpers/trade-ledger";
import { fakeKamino, fakeVaultConnection, fixture, HIGHER_SHARES, HIGHER_TOKENS_PER_SHARE, USDC } from "./helpers/vault-fixtures";

/**
 * The withdraw Kamino really builds for the RWA vault when it holds no idle cash (its usual
 * state): kvault `withdraw`, which pulls from a lending reserve. Recorded on 9 Dec 2026 for a
 * public wallet that holds shares (tests/fixtures/kamino/higher-ktx-withdraw-reserve.json):
 * 43 accounts, 1,296 bytes with every key static, so it only fits with the vault's own lookup
 * table. The guard reads the same positions as before; the reserve accounts may load from the
 * pinned table and nothing else may.
 */

const HOLDER = "4m2nmx89E5bzkS6Fdy35uLLSxdr9PDCTeMQwg9PXER8A";
const HOLDER_KEY = new PublicKey(HOLDER);
const STRANGER = new PublicKey(new Uint8Array(32).fill(7)).toBase58();
const SHARES_1 = sharesForUsdc(1_000_000n, HIGHER_TOKENS_PER_SHARE);
const LUT = fixture<{ address: string; addresses: string[] }>("higher-lut.json");

async function recorded(rewrite: bigint | null = SHARES_1): Promise<SerializedInstruction[]> {
  const node = fakeVaultConnection(new Ledger());
  return instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>("higher-ktx-withdraw-reserve.json").transaction, HIGHER_VAULT, HOLDER, rewrite);
}

function input(group: SerializedInstruction[], patch: Partial<VaultGuardInput> = {}): VaultGuardInput {
  return { action: "withdraw", owner: HOLDER, vault: HIGHER_VAULT.address, amount: SHARES_1.toString(), groups: [group], transactionBytes: [960], lookupTables: [[HIGHER_VAULT.lookupTable]], ...patch };
}

const kvaultOf = (group: SerializedInstruction[]) => group.find((ix) => ix.programId === KVAULT_PROGRAM_ID)!;

function replaceKvault(group: SerializedInstruction[], change: (ix: SerializedInstruction) => SerializedInstruction): SerializedInstruction[] {
  return group.map((ix) => (ix.programId === KVAULT_PROGRAM_ID ? change(ix) : ix));
}

function withKey(ix: SerializedInstruction, index: number, pubkey: string): SerializedInstruction {
  return { ...ix, keys: ix.keys.map((key, at) => (at === index ? { ...key, pubkey } : key)) };
}

async function expectRefused(promise: Promise<{ ok: boolean; reason?: string }>, pattern: RegExp) {
  const result = await promise;
  expect(result.ok).toBe(false);
  expect((result as { reason: string }).reason).toMatch(pattern);
}

describe("the recorded withdraw with a reserve leg", () => {
  it("is kvault `withdraw`: 43 accounts, the anchor discriminator, the user accounts where withdraw_from_available has them", async () => {
    const raw = VersionedTransaction.deserialize(Buffer.from(fixture<{ transaction: string }>("higher-ktx-withdraw-reserve.json").transaction, "base64"));
    expect(raw.message.addressTableLookups.map((lookup) => lookup.accountKey.toBase58())).toEqual([HIGHER_VAULT.lookupTable]);
    const kvault = kvaultOf(await recorded());
    const data = Buffer.from(kvault.data, "base64");
    expect(data.subarray(0, 8).toString("hex")).toBe("b712469c946da122");
    expect([...data.subarray(0, 8)]).toEqual([...KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR]);
    expect([...data.subarray(0, 8)]).not.toEqual([...KVAULT_WITHDRAW_DISCRIMINATOR]);
    expect(data.length).toBe(16);
    expect(data.readBigUInt64LE(8)).toBe(SHARES_1);
    expect(kvault.keys).toHaveLength(43);
    expect(kvault.keys[0]).toMatchObject({ pubkey: HOLDER, isSigner: true });
    expect(kvault.keys[1].pubkey).toBe(HIGHER_VAULT.address);
    expect(kvault.keys[3].pubkey).toBe(HIGHER_VAULT.tokenVault);
    expect(kvault.keys[5].pubkey).toBe(await ownerAta(HOLDER, USDC_MINT));
    expect(kvault.keys[7].pubkey).toBe(await ownerAta(HOLDER, HIGHER_VAULT.sharesMint));
    expect(kvault.keys[KVAULT_WITHDRAW_RESERVE_LAYOUT.reserveLegVault].pubkey).toBe(HIGHER_VAULT.address);
    expect(kvault.keys.filter((key) => key.isSigner).map((key) => key.pubkey)).toEqual([HOLDER]);
    expect(kvault.keys.filter((key) => key.pubkey === HOLDER)).toHaveLength(1);
  });

  it("passes the guard for the higher-yield vault, with the vault's own table or none named", async () => {
    const group = await recorded();
    expect(await guardVault(input(group), PHONE_VAULT_POLICY)).toEqual({ ok: true });
    expect(await guardVault(input(group, { lookupTables: [[]] }), PHONE_VAULT_POLICY)).toEqual({ ok: true });
  });

  it("is refused with any other table, above 1,200 bytes, with other shares, or as 'everything'", async () => {
    const group = await recorded();
    await expectRefused(guardVault(input(group, { lookupTables: [[STEADY_VAULT.lookupTable]] }), PHONE_VAULT_POLICY), /lookup table that isn't the vault's own/);
    await expectRefused(guardVault(input(group, { lookupTables: [[STRANGER]] }), PHONE_VAULT_POLICY), /lookup table that isn't the vault's own/);
    await expectRefused(guardVault(input(group, { lookupTables: [[HIGHER_VAULT.lookupTable, STRANGER]] }), PHONE_VAULT_POLICY), /lookup table/);
    // Every key static: what the phone would compile without the table.
    await expectRefused(guardVault(input(group, { transactionBytes: [1_296] }), PHONE_VAULT_POLICY), /1296/);
    await expectRefused(guardVault(input(group, { transactionBytes: [1_201] }), PHONE_VAULT_POLICY), /at most 1200/);
    await expectRefused(guardVault(input(group, { amount: (SHARES_1 + 1n).toString() }), PHONE_VAULT_POLICY), /different number of shares/);
    await expectRefused(guardVault(input(await recorded(18_446_744_073_709_551_615n), { amount: "18446744073709551615" }), PHONE_VAULT_POLICY), /'everything'/);
  });

  it("is refused when its reserve step names another vault, or a user account is not the wallet's own", async () => {
    const group = await recorded();
    const at = KVAULT_WITHDRAW_RESERVE_LAYOUT.reserveLegVault;
    await expectRefused(guardVault(input(replaceKvault(group, (ix) => withKey(ix, at, STEADY_VAULT.address))), PHONE_VAULT_POLICY), /reserve step names a different vault/);
    await expectRefused(guardVault(input(replaceKvault(group, (ix) => withKey(ix, 1, STEADY_VAULT.address))), PHONE_VAULT_POLICY), /different vault than the one you chose/);
    await expectRefused(guardVault(input(replaceKvault(group, (ix) => withKey(ix, 5, STRANGER))), PHONE_VAULT_POLICY), /USDC account that isn't your wallet's own/);
    // The wallet may not appear among the reserve accounts, where it could be handed to a CPI.
    await expectRefused(guardVault(input(replaceKvault(group, (ix) => withKey(ix, 30, HOLDER))), PHONE_VAULT_POLICY), /names your wallet in a second place/);
    // Nor may a reserve account be a second signer.
    const signer = replaceKvault(group, (ix) => ({ ...ix, keys: ix.keys.map((key, index) => (index === 30 ? { ...key, isSigner: true } : key)) }));
    await expectRefused(guardVault(input(signer), PHONE_VAULT_POLICY), /sign/i);
    // Cut short, it is not this instruction.
    await expectRefused(guardVault(input(replaceKvault(group, (ix) => ({ ...ix, keys: ix.keys.slice(0, 20) }))), PHONE_VAULT_POLICY), /missing an account/);
  });

  it("is refused for the steady vault, which only signs withdraw_from_available", async () => {
    const node = fakeVaultConnection(new Ledger());
    const steady = await instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>("ktx-withdraw-shares.json").transaction, STEADY_VAULT, "HmqV2A79UYPKJhdMpFHdRLwzCqM1E5cggaNScGUeyokh", 9_350_249n);
    const forged = replaceKvault(steady, (ix) => {
      const data = Buffer.from(ix.data, "base64");
      Buffer.from(KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR).copy(data, 0);
      return { ...ix, data: data.toString("base64") };
    });
    await expectRefused(
      guardVault({ action: "withdraw", owner: "HmqV2A79UYPKJhdMpFHdRLwzCqM1E5cggaNScGUeyokh", vault: STEADY_VAULT.address, amount: "9350249", groups: [forged], transactionBytes: [943], lookupTables: [[]] }, PHONE_VAULT_POLICY),
      /withdraws through a lending reserve, which Plunko doesn't sign for this vault/,
    );
    // And it is never a deposit.
    await expectRefused(guardVault(input(await recorded(), { action: "deposit", amount: "1000000" }), PHONE_VAULT_POLICY), /token this action doesn't use|not a deposit/);
  });
});

describe("which accounts the wallet's signature must fix", () => {
  it("every account the guard reads (the first 15) and each program; only the reserve accounts after them may load from the table", async () => {
    const group = await recorded();
    const kvault = kvaultOf(group);
    const required = requiredStaticAccounts(group);
    for (const key of kvault.keys.slice(0, KVAULT_WITHDRAW_RESERVE_LAYOUT.tableFrom)) expect(required.has(key.pubkey), key.pubkey).toBe(true);
    for (const pinned of [HOLDER, HIGHER_VAULT.address, HIGHER_VAULT.tokenVault, HIGHER_VAULT.sharesMint, USDC_MINT, KVAULT_PROGRAM_ID]) expect(required.has(pinned)).toBe(true);
    const free = kvault.keys.slice(KVAULT_WITHDRAW_RESERVE_LAYOUT.tableFrom).filter((key) => !required.has(key.pubkey));
    expect(free.length).toBeGreaterThan(10);
    // withdraw_from_available and deposit keep every key static, as before.
    const node = fakeVaultConnection(new Ledger());
    const plain = await instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>("higher-ktx-withdraw-shares.json").transaction, HIGHER_VAULT, "HmqV2A79UYPKJhdMpFHdRLwzCqM1E5cggaNScGUeyokh", 5n);
    const all = requiredStaticAccounts(plain);
    for (const ix of plain) for (const key of ix.keys) expect(all.has(key.pubkey)).toBe(true);
  });
});

// ------------------------------------------------------------------------------ server + phone

const INSTANT: VaultInstant = {
  ok: true,
  part: "higher",
  vault: HIGHER_VAULT.address,
  instantUsd: 1_210_463,
  instantPct: 0.0566,
  tvlUsd: 21_392_452,
  idleUsd: 0,
  queuedUsd: 0,
  asOf: "2026-12-09T17:13:49.442Z",
  readAt: "2026-12-09T17:15:00.000Z",
  stale: false,
  source: "Kamino API",
};

function holderLedger(balance: bigint, burnt: bigint, credited: bigint): Ledger {
  const ledger = new Ledger();
  ledger.set(ata(HOLDER_KEY, NATIVE_MINT), null);
  ledger.set(ata(HOLDER_KEY, new PublicKey(JITOSOL_MINT)), null);
  ledger.set(ata(HOLDER_KEY, USDC), tokenAccount(USDC, HOLDER_KEY, 1_000_000n), tokenAccount(USDC, HOLDER_KEY, 1_000_000n + credited));
  ledger.set(ata(HOLDER_KEY, HIGHER_SHARES), tokenAccount(HIGHER_SHARES, HOLDER_KEY, balance), tokenAccount(HIGHER_SHARES, HOLDER_KEY, balance - burnt));
  ledger.set(HOLDER_KEY, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - FEE));
  return ledger;
}

async function serverWithdraw(kora: string | null = null): Promise<VaultWithdrawPreparation> {
  const kamino = fakeKamino({ withdraw: fixture("higher-ktx-withdraw-reserve.json") });
  const node = fakeVaultConnection(holderLedger(2_888_347n, SHARES_1, usdcForShares(SHARES_1, HIGHER_TOKENS_PER_SHARE)), { units: 260_000 });
  const deps: VaultDeps = {
    fetch: kamino.fetch,
    connection: node.connection as unknown as Connection,
    env: { KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on" },
    now: () => Date.parse("2026-12-09T17:15:00Z"),
    instant: async () => INSTANT,
  };
  if (kora) return vaultWithdrawPrepare({ owner: HOLDER, amountUsdc: 1, part: "higher", relay: true }, { ...deps, relayFeePayer: async () => kora });
  return vaultWithdrawPrepare({ owner: HOLDER, amountUsdc: 1, part: "higher" }, deps);
}

const BLOCKHASH = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n, slot: 1n };

function compileDeps(tables = true): CompileDeps {
  return {
    feePayer: createNoopSigner(address(HOLDER)),
    getLatestBlockhash: async () => BLOCKHASH,
    fetchTables: async () => (tables ? { [LUT.address as Address]: LUT.addresses.map((entry) => address(entry)) } : {}),
  };
}

function tokenState(mint: string, amount: bigint): AccountState {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(address(mint)), 0);
  data.set(getAddressEncoder().encode(address(HOLDER)), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM_ID, data };
}

function simulator(usdc: bigint, shares: bigint): PhoneSimulator {
  return async (_wire, watch) => {
    const usdcAta = await ownerAta(HOLDER, USDC_MINT);
    const shareAta = await ownerAta(HOLDER, HIGHER_VAULT.sharesMint);
    const system = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });
    return {
      ok: true,
      error: null,
      watched: watch.map((entry) => {
        if (entry === HOLDER) return { address: entry, pre: system(1_000_000_000n), post: system(1_000_000_000n - 5_000n) };
        if (entry === usdcAta) return { address: entry, pre: tokenState(USDC_MINT, 1_000_000n), post: tokenState(USDC_MINT, 1_000_000n + usdc) };
        if (entry === shareAta) return { address: entry, pre: tokenState(HIGHER_VAULT.sharesMint, 2_888_347n), post: tokenState(HIGHER_VAULT.sharesMint, 2_888_347n + shares) };
        return { address: entry, pre: null, post: null };
      }),
    };
  };
}

const REQUEST: VaultRequest = { action: "withdraw", owner: HOLDER, vault: HIGHER_VAULT.address, amountUsd: 1, all: false };

describe("vaultWithdrawPrepare for a vault with no idle cash", () => {
  it("returns the reserve withdraw naming only the vault's own table, with the exact shares and a sized limit", async () => {
    const prepared = await serverWithdraw();
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.shares).toBe(SHARES_1.toString());
    const group = prepared.groups[0];
    expect(group.addressLookupTableAddresses).toEqual([HIGHER_VAULT.lookupTable]);
    expect(group.sizeBytes).toBeLessThanOrEqual(1_200);
    expect(group.instructions[0].programId).toBe(COMPUTE_BUDGET_PROGRAM_ID);
    const kvault = kvaultOf(group.instructions);
    expect(kvault.keys).toHaveLength(43);
    expect(Buffer.from(kvault.data, "base64").readBigUInt64LE(8)).toBe(SHARES_1);
  });
});

describe("the phone's own compile of the reserve withdraw", () => {
  it("fits under 1,200 bytes with the table, keeps every guarded account static, and passes the check", async () => {
    const prepared = await serverWithdraw();
    const credited = usdcForShares(SHARES_1, HIGHER_TOKENS_PER_SHARE);
    const compiled = await compileAndCheck(
      prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses })),
      { ...compileDeps(), check: vaultPhoneCheck(REQUEST, prepared, { simulate: simulator(credited, -SHARES_1) }) },
    );
    expect(compiled[0].sizeBytes).toBeLessThanOrEqual(1_200);
    expect(compiled[0].sizeBytes).toBeGreaterThan(700);
    const loaded = [...compiled[0].loaded.writable, ...compiled[0].loaded.readonly];
    expect(loaded.length).toBeGreaterThan(10);
    // Nothing the guard reads, and none of the wallet's own accounts, came from the table.
    const guarded = [HOLDER, HIGHER_VAULT.address, HIGHER_VAULT.tokenVault, HIGHER_VAULT.baseVaultAuthority, HIGHER_VAULT.sharesMint, USDC_MINT, KVAULT_PROGRAM_ID, await ownerAta(HOLDER, USDC_MINT), await ownerAta(HOLDER, HIGHER_VAULT.sharesMint)];
    for (const account of guarded) {
      expect(loaded.includes(account), account).toBe(false);
      expect(compiled[0].staticAccounts.includes(account), account).toBe(true);
    }
    // Every loaded account is an entry of the pinned table.
    for (const account of loaded) expect(LUT.addresses.includes(account), account).toBe(true);
  });

  it("does not fit without the table: 1,232 bytes is passed, so nothing is sent", async () => {
    const prepared = await serverWithdraw();
    const groups = prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: [] as string[] }));
    const measured = await compileWithTables(groups, compileDeps(false), { requireTables: false });
    expect(measured[0].sizeBytes).toBeGreaterThan(1_232);
    await expect(compileAndCheck(groups, { ...compileDeps(false), check: vaultPhoneCheck(REQUEST, prepared, { simulate: simulator(1_000_000n, -SHARES_1) }) })).rejects.toThrow();
  });

  it("refuses when the server names a second table, or the simulation pays out less than asked", async () => {
    const prepared = await serverWithdraw();
    const twoTables = { ...prepared, groups: [{ ...prepared.groups[0], addressLookupTableAddresses: [HIGHER_VAULT.lookupTable, STEADY_VAULT.lookupTable] }] };
    await expect(
      compileAndCheck([{ instructions: prepared.groups[0].instructions, addressLookupTableAddresses: [HIGHER_VAULT.lookupTable] }], {
        ...compileDeps(),
        check: vaultPhoneCheck(REQUEST, twoTables, { simulate: simulator(1_000_000n, -SHARES_1) }),
      }),
    ).rejects.toThrow(/lookup table/);
    const groups = prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses }));
    // The shares are burnt but only 40 cents arrive: part paid, part queued. Never signed.
    await expect(compileAndCheck(groups, { ...compileDeps(), check: vaultPhoneCheck(REQUEST, prepared, { simulate: simulator(400_000n, -SHARES_1) }) })).rejects.toThrow(/only about \$0\.40 would come out now/);
  });

  it("an added instruction is still refused with the table named", async () => {
    const prepared = await serverWithdraw();
    const extra = serialize(ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }));
    const groups = [{ instructions: [...prepared.groups[0].instructions, extra], addressLookupTableAddresses: [HIGHER_VAULT.lookupTable] }];
    await expect(compileAndCheck(groups, { ...compileDeps(), check: vaultPhoneCheck(REQUEST, prepared, { simulate: simulator(1_000_000n, -SHARES_1) }) })).rejects.toThrow(/compute limit more than once/);
  });
});

describe("the reserve-leg withdraw from a sign-in wallet (Kora pays the fee)", () => {
  it("is measured with Kora as payer against this vault's ceiling and Solana's 1,232 bytes", async () => {
    const kora = PublicKey.unique().toBase58();
    const prepared = await serverWithdraw(kora);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok && prepared.relayPaid).toBe(true);
    // Measured 2026-12-11: 753 bytes with Kora as payer, before Kora's Lighthouse assertion.
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_000);
  });
});

describe("the reserve-leg withdraw through Kora: the phone's compile, its check, and the relay's rule", () => {
  it("compiles with Kora in the fee slot only, passes the vault check, and Kora signs it with no rent ledger", async () => {
    const kora = PublicKey.unique().toBase58();
    const prepared = await serverWithdraw(kora);
    const credited = usdcForShares(SHARES_1, HIGHER_TOKENS_PER_SHARE);
    // No share mint on a withdraw: Kora may appear nowhere but the fee slot.
    const groups = sponsorShareRent(
      prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses })),
      HOLDER,
      kora,
      undefined,
    );
    const check = vaultPhoneCheck(REQUEST, prepared, { simulate: simulator(credited, -SHARES_1) });
    const compiled = await compileAndCheck(groups, {
      ...compileDeps(),
      feePayer: createNoopSigner(address(kora)),
      coSigner: address(HOLDER),
      check: (input) => check({ ...input, groups: guardView(input.groups, HOLDER, kora, undefined) }),
    });
    expect(compiled[0].staticAccounts[0]).toBe(kora);
    // Kora's Lighthouse assertion adds bytes after this; Solana's limit is 1,232.
    expect(compiled[0].sizeBytes).toBeLessThanOrEqual(1_100);

    const asked: string[] = [];
    const deps: RelayDeps = {
      env: { KORA_RPC_URL: "https://kora.example", KORA_API_KEY: "k", CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "s" },
      validateAccessToken: async () => ({ solanaAccounts: [HOLDER] }),
      kora: async (method, params) => {
        asked.push(method);
        if (method === "getPayerSigner") return { signer_address: kora };
        return { signed_transaction: String(params.transaction) };
      },
    };
    // No rentLedger: the relay pays no rent at all, and a withdraw needs none.
    await expect(relaySign({ transaction: compiled[0].wireBase64, accessToken: "t" }, deps)).resolves.toMatchObject({ feePayer: kora });
    expect(asked).toContain("signTransaction");
  });
});
