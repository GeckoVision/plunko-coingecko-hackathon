import { vaultFundingNeeds } from "../shared/buy";
import { createCloseAccountInstruction } from "@solana/spl-token";
import { PublicKey, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { beforeEach, describe, expect, it } from "vitest";

import { kaminoGet, KaminoApiError } from "../server/services/kamino-api";
import { vaultEnabled } from "../server/services/trade-config";
import { formatAtomic, instructionsFromKtx, vaultDepositPrepare, vaultWithdrawPrepare, type VaultDeps } from "../server/services/vault";
import {
  clearVaultInstantCache,
  INSTANT_STALE_MS,
  INSTANT_TTL_MS,
  readVaultInstant,
  vaultInstant,
  vaultPosition,
} from "../server/services/vault-liquidity";
import { COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { KVAULT_PROGRAM_ID, sharesForUsdc, STEADY_VAULT, U64_MAX, usdcForShares, type VaultInstant } from "../shared/vault";
import { tokenAccount, type Ledger } from "./helpers/trade-ledger";
import {
  depositLedger,
  fakeKamino,
  fakeVaultConnection,
  fixture,
  KTX_OWNER,
  OWNER,
  SHARE_ATA,
  SHARES,
  steadyLut,
  TOKENS_PER_SHARE,
  USDC,
  USDC_ATA,
  withdrawLedger,
  type KaminoResponses,
} from "./helpers/vault-fixtures";

const ENV = { KOBBY_VAULT_ENABLED: "on" };
const INSTANT_OK: VaultInstant = {
  ok: true,
  part: "steady",
  vault: STEADY_VAULT.address,
  instantUsd: 9_200_000,
  instantPct: 0.69,
  tvlUsd: 13_400_000,
  idleUsd: 100_000,
  queuedUsd: 0,
  asOf: "2026-12-09T04:55:46.176Z",
  readAt: "2026-12-09T05:00:00.000Z",
  stale: false,
  source: "Kamino API",
};

function deps(ledger: Ledger, options: { kamino?: KaminoResponses; env?: Record<string, string>; instant?: VaultInstant; err?: unknown } = {}) {
  const kamino = fakeKamino(options.kamino);
  const node = fakeVaultConnection(ledger, { err: options.err });
  const value: VaultDeps = {
    fetch: kamino.fetch,
    connection: node.connection as unknown as Connection,
    env: options.env ?? ENV,
    now: () => Date.parse("2026-12-09T05:00:00Z"),
    instant: async () => options.instant ?? INSTANT_OK,
  };
  return { deps: value, kamino, node };
}

function kvaultAmount(prepared: { groups: Array<{ instructions: Array<{ programId: string; data: string }> }> }): bigint {
  const ix = prepared.groups[0].instructions.find((entry) => entry.programId === KVAULT_PROGRAM_ID);
  if (!ix) throw new Error("no kvault instruction");
  return Buffer.from(ix.data, "base64").readBigUInt64LE(8);
}

/** A KTX response re-encoded with an extra instruction appended (what KTX does on withdraw-all). */
function ktxWithAppended(name: string, extra: Parameters<typeof createCloseAccountInstruction>): { transaction: string } {
  const recorded = VersionedTransaction.deserialize(Buffer.from(fixture<{ transaction: string }>(name).transaction, "base64"));
  const lut = steadyLut();
  const message = TransactionMessage.decompile(recorded.message, { addressLookupTableAccounts: [lut] });
  message.instructions.push(createCloseAccountInstruction(...extra));
  const rebuilt = new VersionedTransaction(message.compileToV0Message([lut]));
  return { transaction: Buffer.from(rebuilt.serialize()).toString("base64") };
}

describe("shares conversion", () => {
  it("converts dollars to shares rounding down, and back", () => {
    expect(sharesForUsdc(10_000_000n, TOKENS_PER_SHARE)).toBe(9_350_249n);
    expect(usdcForShares(9_350_249n, TOKENS_PER_SHARE)).toBeLessThanOrEqual(10_000_000n);
    expect(usdcForShares(9_350_241n, TOKENS_PER_SHARE)).toBe(9_999_991n);
    expect(formatAtomic(9_350_249n)).toBe("9.350249");
    expect(formatAtomic(5n)).toBe("0.000005");
  });

  it("refuses an unreadable share price", () => {
    expect(() => sharesForUsdc(1n, "abc")).toThrow();
    expect(() => sharesForUsdc(1n, "0")).toThrow();
  });
});

describe("kill switch", () => {
  it("is off by default and on in the test runner", () => {
    expect(vaultEnabled({})).toBe(false);
    expect(vaultEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(vaultEnabled({ NODE_ENV: "test" })).toBe(true);
    expect(vaultEnabled({ NODE_ENV: "test", KOBBY_VAULT_ENABLED: "off" })).toBe(false);
    expect(vaultEnabled({ NODE_ENV: "production", KOBBY_VAULT_ENABLED: "on" })).toBe(true);
    expect(vaultEnabled({ KOBBY_VAULT_ENABLED: "maybe" })).toBe(false);
  });

  it("refuses deposit and withdraw before anything is asked", async () => {
    const { deps: off, kamino } = deps(depositLedger(10_000_000n), { env: { KOBBY_VAULT_ENABLED: "off" } });
    const deposit = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, off);
    const withdraw = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, off);
    expect(deposit.ok).toBe(false);
    expect(deposit.reason).toMatch(/switched off/);
    expect(withdraw.ok).toBe(false);
    expect(withdraw.reason).toMatch(/switched off/);
    expect(kamino.calls).toHaveLength(0);
  });
});

describe("vaultDepositPrepare", () => {
  it("prepares the recorded KTX deposit: no lookup table, no KTX compute budget, a sized limit, simulated", async () => {
    const { deps: d, kamino, node } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.atomic).toBe("10000000");
    expect(prepared.rentLamports).toBe(2_039_280);
    const group = prepared.groups[0];
    expect(group.addressLookupTableAddresses).toEqual([]);
    expect(group.sizeBytes).toBeLessThanOrEqual(1_000);
    expect(group.instructions[0].programId).toBe(COMPUTE_BUDGET_PROGRAM_ID);
    expect(group.instructions.filter((ix) => ix.programId === COMPUTE_BUDGET_PROGRAM_ID)).toHaveLength(1);
    expect(kvaultAmount(prepared)).toBe(10_000_000n);
    const post = kamino.calls.find((call) => call.method === "POST");
    expect(post?.url).toBe("https://api.kamino.finance/ktx/kvault/deposit");
    expect(post?.body).toEqual({ wallet: KTX_OWNER, kvault: STEADY_VAULT.address, amount: "10.000000", skipFarm: true });
    expect(node.sims.at(-1)?.computeLimit).toBe(Math.ceil(165_000 * 1.2) + 1_000);
  });

  it("relay (sign-in wallet): simulates with Kora paying, returns the saver as payer, fits, and asks the saver for no SOL", async () => {
    const kora = PublicKey.unique().toBase58();
    const { deps: d, node } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...d, relayFeePayer: async () => kora });
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(node.sims.at(-1)?.keys[0]).toBe(kora);
    const group = prepared.groups[0];
    expect(group.sizeBytes).toBeLessThanOrEqual(1_100);
    const create = group.instructions.find((ix) => ix.programId === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
    expect(create?.keys[0].pubkey).toBe(KTX_OWNER);
    expect(prepared.action === "deposit" && prepared.relayPaid).toBe(true);
    expect(vaultFundingNeeds(prepared)).toEqual({ lamports: 0n, usdcAtomic: 10_000_000n });
  });

  it("relay, repeat deposit: the share account exists, so the CreateIdempotent is dropped and Kora is asked for no rent", async () => {
    const kora = PublicKey.unique().toBase58();
    const ledger = depositLedger(10_000_000n);
    ledger.set(SHARE_ATA, tokenAccount(SHARES, OWNER, 5_000_000n), tokenAccount(SHARES, OWNER, 5_000_000n + 9_350_241n));
    // Kora pays the fee and no account is opened: the saver's SOL does not move.
    ledger.post.set(OWNER.toBase58(), ledger.pre.get(OWNER.toBase58()) ?? null);
    const { deps: d } = deps(ledger);
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...d, relayFeePayer: async () => kora });
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.groups[0].instructions.some((ix) => ix.programId === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")).toBe(false);
    expect(prepared.rentLamports).toBe(0);
  });

  it("relay, first deposit: the share account is missing, so the create stays", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...d, relayFeePayer: async () => PublicKey.unique().toBase58() });
    expect(prepared.groups[0].instructions.some((ix) => ix.programId === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")).toBe(true);
  });

  it("refuses above the savings total (default $500) before Kamino is asked", async () => {
    const { deps: d, kamino } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 500.01 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe("You can add up to $500.00 more while Plunko is new: savings are limited to $500.00 in total. Nothing was prepared.");
    expect(prepared.totalCapUsd).toBe(500);
    expect(prepared.roomUsd).toBe(500);
    expect(kamino.calls).toHaveLength(0);
  });

  it("KOBBY_TRADE_MAX_USD no longer limits a vault deposit; KOBBY_VAULT_TOTAL_MAX_USD does", async () => {
    const { deps: legacy } = deps(depositLedger(10_000_000n), { env: { ...ENV, KOBBY_TRADE_MAX_USD: "5" } });
    expect((await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, legacy)).ok).toBe(true);
    const { deps: d, kamino } = deps(depositLedger(30_000_000n), { env: { ...ENV, KOBBY_VAULT_TOTAL_MAX_USD: "20" } });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 30 }, d);
    expect(prepared.reason).toBe("You can add up to $20.00 more while Plunko is new: savings are limited to $20.00 in total. Nothing was prepared.");
    expect(kamino.calls).toHaveLength(0);
  });

  it("refuses when KTX's amount differs from the one asked", async () => {
    // The recorded deposit carries 10 USDC; the user asked for 12.
    const { deps: d } = deps(depositLedger(12_000_000n));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 12 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/not the amount you asked for/);
  });

  it("refuses a simulation that takes more USDC than asked", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n, { usdcDebit: 11_000_000n }));
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/more USDC than you asked/);
  });

  it("refuses a KTX transaction built for another wallet or naming a foreign lookup table", async () => {
    const other = new PublicKey(new Uint8Array(32).fill(9)).toBase58();
    const { deps: d } = deps(depositLedger(10_000_000n));
    const prepared = await vaultDepositPrepare({ owner: other, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/different wallet/);

    const recorded = fixture<{ transaction: string }>("ktx-deposit-10.json").transaction;
    const lut = steadyLut();
    const foreign = new PublicKey(new Uint8Array(32).fill(4));
    const tx = VersionedTransaction.deserialize(Buffer.from(recorded, "base64"));
    const message = TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: [lut] });
    const moved = new (lut.constructor as typeof import("@solana/web3.js").AddressLookupTableAccount)({ key: foreign, state: lut.state });
    const rebuilt = Buffer.from(new VersionedTransaction(message.compileToV0Message([moved])).serialize()).toString("base64");
    const node = fakeVaultConnection(depositLedger(10_000_000n), { tables: [lut, moved] });
    await expect(instructionsFromKtx(node.connection as unknown as Connection, rebuilt, STEADY_VAULT, KTX_OWNER, null)).rejects.toThrow(/lookup table/);
  });

  it("refuses KTX's farm-staking deposit", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n), { kamino: { deposit: fixture("ktx-deposit-10-farm.json") } });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/farm/);
  });

  it("reports a Kamino outage without upstream detail", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n), { kamino: { down: true } });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/couldn't prepare this deposit/);
    expect(prepared.reason).not.toMatch(/https?:/);
  });
});

describe("vaultWithdrawPrepare", () => {
  const BALANCE = 40_000_000n;

  it("converts $10 to shares, never u64::MAX, and pins the exact count in the instruction", async () => {
    const shares = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);
    const { deps: d, kamino } = deps(withdrawLedger(BALANCE, shares, usdcForShares(shares, TOKENS_PER_SHARE)));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.shares).toBe(shares.toString());
    expect(prepared.all).toBe(false);
    // The recorded KTX withdraw carries u64::MAX; the server rewrites it.
    expect(kvaultAmount(prepared)).toBe(shares);
    expect(kvaultAmount(prepared)).not.toBe(U64_MAX);
    expect(prepared.groups[0].addressLookupTableAddresses).toEqual([]);
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_000);
    const post = kamino.calls.find((call) => call.method === "POST");
    expect(post?.url).toBe("https://api.kamino.finance/ktx/kvault/withdraw");
    expect(post?.body).toEqual({ wallet: KTX_OWNER, kvault: STEADY_VAULT.address, amount: formatAtomic(shares) });
  });

  it("relay (sign-in wallet): withdraws with Kora paying the fee only, marks relayPaid, and fits", async () => {
    const kora = PublicKey.unique().toBase58();
    const shares = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);
    const { deps: d, node } = deps(withdrawLedger(BALANCE, shares, usdcForShares(shares, TOKENS_PER_SHARE)));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...d, relayFeePayer: async () => kora });
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(node.sims.at(-1)?.keys[0]).toBe(kora);
    expect(prepared.action === "withdraw" && prepared.relayPaid).toBe(true);
    expect(vaultFundingNeeds(prepared).lamports).toBe(0n);
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_100);
  });

  it("relay: refuses a withdraw that would open the saver's USDC account, before Kamino is asked", async () => {
    const shares = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);
    const ledger = withdrawLedger(BALANCE, shares, usdcForShares(shares, TOKENS_PER_SHARE));
    ledger.set(USDC_ATA, null, tokenAccount(USDC, OWNER, usdcForShares(shares, TOKENS_PER_SHARE)));
    const { deps: d, kamino } = deps(ledger);
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...d, relayFeePayer: async () => PublicKey.unique().toBase58() });
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/no USDC account yet/);
    expect(kamino.calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("caps at the share balance read on chain", async () => {
    const balance = 5_000_000n;
    const { deps: d } = deps(withdrawLedger(balance, balance, usdcForShares(balance, TOKENS_PER_SHARE)));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(true);
    expect(prepared.shares).toBe(balance.toString());
    expect(prepared.all).toBe(true);
    expect(kvaultAmount(prepared)).toBe(balance);
  });

  it("withdraws everything as the exact balance and drops KTX's CloseAccount", async () => {
    const closing = ktxWithAppended("ktx-withdraw-shares.json", [SHARE_ATA, OWNER, OWNER]);
    const { deps: d } = deps(withdrawLedger(BALANCE, BALANCE, usdcForShares(BALANCE, TOKENS_PER_SHARE)), { kamino: { withdraw: closing } });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, all: true }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.shares).toBe(BALANCE.toString());
    expect(kvaultAmount(prepared)).toBe(BALANCE);
    expect(prepared.groups[0].instructions.some((ix) => ix.programId === TOKEN_PROGRAM_ID)).toBe(false);
  });

  it("refuses a KTX CloseAccount that sends the rent elsewhere", async () => {
    const elsewhere = new PublicKey(new Uint8Array(32).fill(3));
    const closing = ktxWithAppended("ktx-withdraw-shares.json", [SHARE_ATA, elsewhere, OWNER]);
    const { deps: d } = deps(withdrawLedger(BALANCE, BALANCE, usdcForShares(BALANCE, TOKENS_PER_SHARE)), { kamino: { withdraw: closing } });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, all: true }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/token instruction/);
  });

  it("refuses more than can come out instantly, before KTX is asked", async () => {
    const instant = { ...INSTANT_OK, instantUsd: 5.5 } as VaultInstant;
    const { deps: d, kamino } = deps(withdrawLedger(BALANCE, 0n, 0n), { instant });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe(
      "About $5.50 can come out of the vault right now; anything above waits in line. Try $5.50 or less. Nothing was prepared.",
    );
    expect(kamino.calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("refuses when the instant figure can't be read", async () => {
    const { deps: d } = deps(withdrawLedger(BALANCE, 0n, 0n), { instant: { ok: false, reason: "down" } });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/how much can come out/);
  });

  it("refuses a simulation where part of the money would be queued", async () => {
    const shares = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);
    const { deps: d } = deps(withdrawLedger(BALANCE, shares, 6_000_000n));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/only about \$6\.00 would come out now.*Try \$6\.00 or less/);
  });

  it("refuses a simulation that burns more shares than prepared", async () => {
    const shares = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);
    const { deps: d } = deps(withdrawLedger(BALANCE, shares + 1n, 10_000_000n));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/different number of shares/);
  });

  it("refuses a wallet with no shares", async () => {
    const { deps: d } = deps(depositLedger(1n));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toMatch(/no savings/);
  });

  it("is not capped at $50", async () => {
    const balance = 200_000_000n;
    const shares = sharesForUsdc(150_000_000n, TOKENS_PER_SHARE);
    const { deps: d } = deps(withdrawLedger(balance, shares, usdcForShares(shares, TOKENS_PER_SHARE)));
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 150 }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
  });
});

describe("vaultInstant", () => {
  beforeEach(() => clearVaultInstantCache());

  function clock(start: number) {
    const state = { now: start };
    return { now: () => state.now, advance: (ms: number) => (state.now += ms) };
  }

  it("computes instant = idle + Σ min(vault supply, reserve unlent) from the recorded responses", async () => {
    const kamino = fakeKamino();
    const result = await readVaultInstant({ fetch: kamino.fetch, now: () => 0 }, "steady");
    expect(result.instantUsd).toBeCloseTo(13_055_534.38, 0);
    expect(result.tvlUsd).toBeCloseTo(13_401_126.12, 0);
    expect(result.instantPct).toBeCloseTo(0.9742, 3);
    expect(result.queuedUsd).toBe(0);
    expect(result.asOf).toBe("2026-12-09T04:55:46.176Z");
    expect(result.stale).toBe(false);
    // One read per market, not per allocation.
    expect(kamino.calls.filter((call) => call.url.includes("/kamino-market/")).length).toBe(4);
  });

  it("caches 60 s, then serves the last good figure up to 15 min marked stale, then fails", async () => {
    const kamino = fakeKamino();
    const time = clock(1_000_000);
    const d = { fetch: kamino.fetch, now: time.now };
    const first = await vaultInstant("steady", d);
    expect(first.ok).toBe(true);
    const calls = kamino.calls.length;
    time.advance(INSTANT_TTL_MS - 1);
    await vaultInstant("steady", d);
    expect(kamino.calls.length).toBe(calls);

    time.advance(2);
    kamino.state.down = true;
    const stale = await vaultInstant("steady", d);
    expect(stale.ok && stale.stale).toBe(true);
    expect(stale.ok && stale.instantUsd).toBe(first.ok && first.instantUsd);

    time.advance(INSTANT_STALE_MS);
    const gone = await vaultInstant("steady", d);
    expect(gone.ok).toBe(false);

    kamino.state.down = false;
    const back = await vaultInstant("steady", d);
    expect(back.ok && !back.stale).toBe(true);
  });

  it("fails closed on an implausible share price", async () => {
    const kamino = fakeKamino({ metrics: { ...fixture<Record<string, unknown>>("metrics.json"), tokensPerShare: "1000" } });
    const result = await vaultInstant("steady", { fetch: kamino.fetch, now: () => 0 });
    expect(result.ok).toBe(false);
  });
});

describe("vaultPosition", () => {
  it("reads the share balance on chain and values it at tokens per share", async () => {
    const node = fakeVaultConnection(withdrawLedger(9_350_241n, 0n, 0n));
    const kamino = fakeKamino();
    const result = await vaultPosition(KTX_OWNER, "steady", { fetch: kamino.fetch, now: () => 0, connection: node.connection as unknown as Connection });
    expect(result).toMatchObject({ ok: true, shares: "9350241", usdcAtomic: "9999991", tokensPerShare: TOKENS_PER_SHARE });
  });

  it("is zero for a wallet with no share account", async () => {
    const node = fakeVaultConnection(depositLedger(1n));
    const result = await vaultPosition(KTX_OWNER, "steady", { fetch: fakeKamino().fetch, now: () => 0, connection: node.connection as unknown as Connection });
    expect(result).toMatchObject({ ok: true, shares: "0", usdcAtomic: "0" });
  });
});

describe("kamino api", () => {
  it("only ever reaches the fixed host", async () => {
    const kamino = fakeKamino();
    await expect(kaminoGet(kamino.fetch, "https://evil.example/x", "test")).rejects.toBeInstanceOf(KaminoApiError);
    await expect(kaminoGet(kamino.fetch, "//evil.example/x", "test")).rejects.toBeInstanceOf(KaminoApiError);
    expect(kamino.calls).toHaveLength(0);
  });
});
