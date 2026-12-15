import { createTransferCheckedInstruction, getAssociatedTokenAddressSync, NATIVE_MINT } from "@solana/spl-token";
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { koraFundedShare } from "../server/services/relay";
import { vaultWithdrawPrepare, type VaultDeps } from "../server/services/vault";
import { TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { vaultViewProblem } from "../lib/wallet/vault-balances";
import { guardVault } from "../lib/wallet/vault-guard";
import { vaultEffectFor } from "../lib/wallet/vault-phone";
import { PHONE_VAULT_POLICY } from "../lib/wallet/phone-policy";
import { deserializeInstruction, serializeInstruction } from "../server/services/trade-simulate";
import type { VaultPnl } from "../shared/earnings";
import { vaultReviewRows, withdrawFeeLine } from "../shared/buy";
import { copyFor } from "../shared/i18n/catalog";
import { formatAmount } from "../shared/i18n/format";
import { earningsFeeLine, feeExampleLine } from "../shared/trust-copy";
import { earningsFee, earningsFeeExample, maxEarningsFeeAtomic, PLUNKO_EARNINGS_FEE_PCT, positionGainAtomic, profitCappedFeeAtomic } from "../shared/earnings-fee";
import type { SerializedInstruction } from "../shared/portfolio";
import { HIGHER_VAULT, KVAULT_PROGRAM_ID, sharesForUsdc, STEADY_VAULT, usdcForShares, type VaultInstant, type VaultPreparation, type VaultRequest, type VaultWithdrawPreparation } from "../shared/vault";
import { JITOSOL_MINT } from "../shared/trade";
import { ata } from "./helpers/trade-builders";
import { Ledger, tokenAccount, wallet, WALLET_LAMPORTS } from "./helpers/trade-ledger";
import { fakeKamino, fakeVaultConnection, fixture, HIGHER_SHARES, HIGHER_TOKENS_PER_SHARE, KTX_OWNER, OWNER, TOKENS_PER_SHARE, USDC, USDC_ATA, withdrawLedger } from "./helpers/vault-fixtures";

/**
 * Plunko's 10% fee on earnings, taken when the saver withdraws (founder ruling, 13 Dec 2026):
 * the math (fail safe, never principal, rounded down), the one transfer the vault guard admits,
 * and the prepared withdrawal carrying exactly one fee transfer to the treasury's USDC account,
 * or none. Nothing here signs or reaches the network.
 */

const record = (pnlUsd: number, costBasisUsd: number, queuedUsd = 0) => ({ pnlUsd, costBasisUsd, queuedUsd });

describe("the earnings fee math", () => {
  it("is 10%, in one place", () => {
    expect(PLUNKO_EARNINGS_FEE_PCT).toBe(10);
  });

  it("charges 10% of the gain attributable to the part withdrawn", () => {
    // $1,046 worth, $1,000 put in, $46 earned; taking out everything: Plunko keeps $4.60.
    expect(earningsFee({ withdrawnAtomic: 1_046_000_000n, positionAtomic: 1_046_000_000n, record: record(46, 1_000) })).toEqual({ feeAtomic: 4_600_000n, gainAtomic: 46_000_000n });
    // Half of it: half the gain, half the fee.
    expect(earningsFee({ withdrawnAtomic: 523_000_000n, positionAtomic: 1_046_000_000n, record: record(46, 1_000) }).feeAtomic).toBe(2_300_000n);
  });

  it("rounds down to USDC base units", () => {
    // 10 × 1 / 3 × 10% = 0.3333… cents of a dollar: 333,333 base units, never 333,334.
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 30_000_000n, record: record(10, 20) }).feeAtomic).toBe(333_333n);
    expect(earningsFee({ withdrawnAtomic: 1n, positionAtomic: 30_000_000n, record: record(10, 20) }).feeAtomic).toBe(0n);
  });

  it("is 0 on a loss or no gain", () => {
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 95_000_000n, record: record(-5, 100) })).toEqual({ feeAtomic: 0n, gainAtomic: -5_000_000n });
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 100_000_000n, record: record(0, 100) }).feeAtomic).toBe(0n);
  });

  it("is 0 when the earnings cannot be told", () => {
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 100_000_000n, record: null })).toEqual({ feeAtomic: 0n, gainAtomic: null });
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 100_000_000n, record: record(Number.NaN, 90) }).feeAtomic).toBe(0n);
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 100_000_000n, record: record(10, Number.POSITIVE_INFINITY) }).feeAtomic).toBe(0n);
    expect(earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 0n, record: record(10, 90) }).feeAtomic).toBe(0n);
    // A withdrawal larger than the position read: the reads disagree, so nothing is charged.
    expect(earningsFee({ withdrawnAtomic: 200_000_000n, positionAtomic: 100_000_000n, record: record(10, 90) }).feeAtomic).toBe(0n);
  });

  it("never charges more gain than the position holds above what was put in, nor principal", () => {
    // Kamino says $30 earned, but the position is only $5 above what was put in: the gain is $5.
    expect(positionGainAtomic(105_000_000n, record(30, 100))).toBe(5_000_000n);
    // The gain can never be the whole position (that would be principal).
    const fee = earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 10_000_000n, record: record(50, 0) }).feeAtomic;
    expect(fee).toBe(1_000_000n);
    expect(fee).toBeLessThanOrEqual(maxEarningsFeeAtomic(10_000_000n));
  });

  it("counts money waiting in the queue in the position, so the share of gain is never overstated", () => {
    const withQueue = earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 50_000_000n, record: record(10, 90, 50) }).feeAtomic;
    const without = earningsFee({ withdrawnAtomic: 10_000_000n, positionAtomic: 50_000_000n, record: record(10, 40) }).feeAtomic;
    expect(withQueue).toBeLessThan(without);
  });

  it("works the example the app shows", () => {
    expect(earningsFeeExample(46)).toEqual({ keepsUsd: 4.6, youKeepUsd: 41.4 });
  });
});

// ------------------------------------------------------------------------------- the guard

const TREASURY = Keypair.generate().publicKey;
const TREASURY_ATA = getAssociatedTokenAddressSync(USDC, TREASURY, true);
const SHARES_10 = sharesForUsdc(10_000_000n, TOKENS_PER_SHARE);

function feeTransfer(amount: bigint, opts: { destination?: PublicKey; source?: PublicKey; authority?: PublicKey } = {}): SerializedInstruction {
  return serializeInstruction(createTransferCheckedInstruction(opts.source ?? USDC_ATA, USDC, opts.destination ?? TREASURY_ATA, opts.authority ?? OWNER, amount, 6));
}

/** A recorded, prepared withdraw (no fee) as the base the guard cases change. */
async function plainWithdraw(): Promise<SerializedInstruction[]> {
  const kamino = fakeKamino();
  const node = fakeVaultConnection(withdrawLedger(40_000_000n, SHARES_10, usdcForShares(SHARES_10, TOKENS_PER_SHARE)));
  const prepared = await vaultWithdrawPrepare(
    { owner: KTX_OWNER, amountUsdc: 10 },
    { fetch: kamino.fetch, connection: node.connection as unknown as Connection, env: { KOBBY_VAULT_ENABLED: "on" }, now: () => 0, instant: async () => INSTANT_OK },
  );
  if (!prepared.ok) throw new Error(prepared.reason ?? "not prepared");
  return prepared.groups[0].instructions;
}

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

function guard(instructions: SerializedInstruction[], fee: { atomic: string; treasury: string } | null) {
  return guardVault(
    { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amount: SHARES_10.toString(), groups: [instructions], transactionBytes: [1_000], lookupTables: [[]], fee },
    PHONE_VAULT_POLICY,
  );
}

describe("the vault guard and the fee transfer", () => {
  const fee = { atomic: "65000", treasury: TREASURY.toBase58() };

  it("admits exactly one fee transfer of the shown amount to the treasury's USDC account, after the withdraw", async () => {
    const base = await plainWithdraw();
    expect(await guard([...base, feeTransfer(65_000n)], fee)).toEqual({ ok: true });
  });

  it("refuses a token transfer when no fee was shown (the rule before the fee)", async () => {
    const base = await plainWithdraw();
    const result = await guard([...base, feeTransfer(65_000n)], null);
    expect(result.ok).toBe(false);
  });

  it("refuses a fee that differs from the one shown, a second fee, a fee before the withdraw, and a missing fee", async () => {
    const base = await plainWithdraw();
    expect(await guard([...base, feeTransfer(65_001n)], fee)).toMatchObject({ ok: false, reason: expect.stringMatching(/not the fee you were shown/) });
    expect(await guard([...base, feeTransfer(65_000n), feeTransfer(65_000n)], fee)).toMatchObject({ ok: false, reason: expect.stringMatching(/more than once/) });
    const kvaultAt = base.findIndex((ix) => ix.programId === KVAULT_PROGRAM_ID);
    const early = [...base.slice(0, kvaultAt), feeTransfer(65_000n), ...base.slice(kvaultAt)];
    expect(await guard(early, fee)).toMatchObject({ ok: false, reason: expect.stringMatching(/before the vault withdraw/) });
    expect(await guard(base, fee)).toMatchObject({ ok: false, reason: expect.stringMatching(/missing the Plunko fee/) });
  });

  it("refuses a fee to anyone but the treasury, from anyone but the wallet", async () => {
    const base = await plainWithdraw();
    const stranger = Keypair.generate().publicKey;
    expect(await guard([...base, feeTransfer(65_000n, { destination: getAssociatedTokenAddressSync(USDC, stranger, true) })], fee)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/isn't Plunko's/),
    });
    expect(await guard([...base, feeTransfer(65_000n, { source: getAssociatedTokenAddressSync(USDC, stranger, true) })], fee)).toMatchObject({ ok: false });
    expect((await guardVault({ action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amount: SHARES_10.toString(), groups: [[...base, feeTransfer(65_000n)]], transactionBytes: [1_000], fee: { ...fee, treasury: KTX_OWNER } }, PHONE_VAULT_POLICY)).ok).toBe(false);
  });

  it("never admits a fee on a deposit", async () => {
    const result = await guardVault(
      { action: "deposit", owner: KTX_OWNER, vault: STEADY_VAULT.address, amount: "10000000", groups: [[feeTransfer(1n)]], transactionBytes: [500], fee },
      PHONE_VAULT_POLICY,
    );
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/only when you take money out/) });
  });
});

describe("what a withdraw with the fee may move", () => {
  const view = (usdcChange: bigint, sharesBurnt: bigint) => ({
    solPre: 1_000_000_000n,
    solPost: 1_000_000_000n - 5_000n,
    createdRent: 0n,
    tokens: {
      [USDC.toBase58()]: { pre: 1_000_000n, post: 1_000_000n + usdcChange },
      [STEADY_VAULT.sharesMint]: { pre: 40_000_000n, post: 40_000_000n - sharesBurnt },
    },
  });
  const effect = (feeAtomic: bigint) => ({ action: "withdraw" as const, vault: STEADY_VAULT, shares: SHARES_10, requestedAtomic: 10_000_000n, all: false, feeAtomic });

  it("holds what came out (USDC kept plus the fee) to the dollars asked", () => {
    expect(vaultViewProblem(view(10_000_000n - 65_000n, SHARES_10), effect(65_000n))).toBeNull();
    // Without the fee counted, the same simulation still reads as in the band (0.65% short).
    expect(vaultViewProblem(view(9_000_000n, SHARES_10), effect(1_000_000n))).toBeNull();
  });

  it("refuses a fee above 10% of what came out", () => {
    expect(vaultViewProblem(view(8_900_000n, SHARES_10), effect(1_100_000n))).toMatch(/more than 10% of what came out/);
  });
});

// ----------------------------------------------------------------------- the prepared withdraw

const BALANCE = 40_000_000n;
const POSITION = usdcForShares(BALANCE, TOKENS_PER_SHARE);
const EXPECTED = usdcForShares(SHARES_10, TOKENS_PER_SHARE);
const EARNED: VaultPnl = { ok: true, part: "steady", costBasisUsd: 40, pnlUsd: 2.5, queuedUsd: 0, readAt: "2026-12-13T00:00:00Z", source: "Kamino API" };
const FEE = earningsFee({ withdrawnAtomic: EXPECTED, positionAtomic: POSITION, record: EARNED }).feeAtomic;

function withdrawWorld(options: { treasury?: string | null; treasuryAta?: boolean; pnl?: VaultPnl | "throws"; credited?: bigint } = {}) {
  const ledger = withdrawLedger(BALANCE, SHARES_10, options.credited ?? EXPECTED - FEE);
  if (options.treasuryAta !== false) ledger.set(TREASURY_ATA, tokenAccount(USDC, TREASURY, 0n), tokenAccount(USDC, TREASURY, FEE));
  const kamino = fakeKamino();
  const node = fakeVaultConnection(ledger);
  const treasury = options.treasury === undefined ? TREASURY.toBase58() : options.treasury;
  const deps: VaultDeps = {
    fetch: kamino.fetch,
    connection: node.connection as unknown as Connection,
    env: { KOBBY_VAULT_ENABLED: "on", ...(treasury ? { KOBBY_TREASURY_WALLET: treasury } : {}) },
    now: () => Date.parse("2026-12-13T00:00:00Z"),
    instant: async () => INSTANT_OK,
    pnl: async () => {
      if (options.pnl === "throws") throw new Error("down");
      return options.pnl ?? EARNED;
    },
  };
  return { deps, node };
}

function feeTransfers(prepared: VaultWithdrawPreparation) {
  return prepared.groups.flatMap((group) => group.instructions).filter((ix) => ix.programId === TOKEN_PROGRAM_ID);
}

describe("vaultWithdrawPrepare with the earnings fee", () => {
  it("adds exactly one fee transfer, of the shown amount, to the treasury's USDC account, after the withdraw", async () => {
    expect(FEE).toBeGreaterThan(0n);
    const { deps } = withdrawWorld();
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, deps);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.plunkoFee).toEqual({ atomic: FEE.toString(), pct: 10, treasury: TREASURY.toBase58(), treasuryAta: TREASURY_ATA.toBase58(), gainAtomic: "2500000" });
    const transfers = feeTransfers(prepared);
    expect(transfers).toHaveLength(1);
    const data = Buffer.from(transfers[0].data, "base64");
    expect(data[0]).toBe(12);
    expect(data.readBigUInt64LE(1)).toBe(FEE);
    expect(transfers[0].keys.map((key) => key.pubkey)).toEqual([USDC_ATA.toBase58(), USDC.toBase58(), TREASURY_ATA.toBase58(), KTX_OWNER]);
    const instructions = prepared.groups[0].instructions;
    expect(instructions.indexOf(transfers[0])).toBeGreaterThan(instructions.findIndex((ix) => ix.programId === KVAULT_PROGRAM_ID));
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_100);
  });

  it("carries no fee transfer when the savings earned nothing or lost", async () => {
    for (const pnl of [{ ...EARNED, pnlUsd: 0 }, { ...EARNED, pnlUsd: -1 }]) {
      const { deps } = withdrawWorld({ pnl, credited: EXPECTED });
      const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, deps);
      expect(prepared.ok).toBe(true);
      expect(prepared.plunkoFee ?? null).toBeNull();
      expect(feeTransfers(prepared)).toHaveLength(0);
    }
  });

  it("carries no fee when less comes out than was put in, even if the record shows a gain (founder, 15 Dec 2026)", async () => {
    // Almost all of the position is what was put in; the vault pays out a little under its value.
    const pnl = { ...EARNED, costBasisUsd: Number(POSITION) / 1e6 - 0.01, pnlUsd: 0.01 };
    expect(earningsFee({ withdrawnAtomic: EXPECTED, positionAtomic: POSITION, record: pnl }).feeAtomic).toBeGreaterThan(0n);
    const { deps } = withdrawWorld({ pnl, credited: EXPECTED - 5_000n });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, deps);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.plunkoFee ?? null).toBeNull();
    expect(feeTransfers(prepared)).toHaveLength(0);
  });

  it("fails open when the earnings cannot be read", async () => {
    for (const pnl of [{ ok: false as const, reason: "down" }, "throws" as const]) {
      const { deps } = withdrawWorld({ pnl, credited: EXPECTED });
      const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, deps);
      expect(prepared.ok).toBe(true);
      expect(feeTransfers(prepared)).toHaveLength(0);
    }
  });

  it("fails open when the treasury is unset, not an address, or has no USDC account", async () => {
    for (const world of [withdrawWorld({ treasury: null, credited: EXPECTED }), withdrawWorld({ treasury: "not-an-address", credited: EXPECTED }), withdrawWorld({ treasuryAta: false, credited: EXPECTED })]) {
      const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, world.deps);
      expect(prepared.reason).toBeNull();
      expect(prepared.ok).toBe(true);
      expect(prepared.plunkoFee ?? null).toBeNull();
      expect(feeTransfers(prepared)).toHaveLength(0);
    }
  });

  it("never blocks a withdrawal: when the transaction with the fee does not pass, it is prepared without one", async () => {
    // A node whose USDC credit sits at the top of the 1% band: with the fee added back, what came
    // out reads as more than asked, so the run with the fee is refused; the plain run passes.
    const { deps, node } = withdrawWorld({ credited: 10_100_000n });
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, deps);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.plunkoFee ?? null).toBeNull();
    expect(feeTransfers(prepared)).toHaveLength(0);
    // Two runs (with the fee, then without), each sized then simulated.
    expect(node.sims).toHaveLength(4);
  });

  it("relay (sign-in wallet): the fee transfer rides along with Kora paying the fee only, and the relay's own check admits it", async () => {
    const kora = Keypair.generate().publicKey;
    const { deps, node } = withdrawWorld();
    const prepared = await vaultWithdrawPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, { ...deps, relayFeePayer: async () => kora.toBase58() });
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.relayPaid).toBe(true);
    expect(node.sims.at(-1)?.keys[0]).toBe(kora.toBase58());
    expect(feeTransfers(prepared)).toHaveLength(1);
    // The relay refuses any instruction that names Kora (key 0) beyond a share-account create;
    // the fee transfer names only the saver, its USDC account, the mint and the treasury's account.
    const message = new TransactionMessage({
      payerKey: kora,
      recentBlockhash: PublicKey.default.toBase58(),
      instructions: prepared.groups[0].instructions.map(deserializeInstruction),
    }).compileToV0Message();
    expect(await koraFundedShare(new VersionedTransaction(message), KTX_OWNER)).toBeNull();
  });
});

describe("the higher-yield vault (RWA USDC) and the fee", () => {
  const HIGHER_ON = { KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on", KOBBY_TREASURY_WALLET: TREASURY.toBase58() };
  const INSTANT_HIGHER: VaultInstant = { ...INSTANT_OK, part: "higher", vault: HIGHER_VAULT.address, instantUsd: 942 };
  const shares = sharesForUsdc(10_000_000n, HIGHER_TOKENS_PER_SHARE);
  const balance = 40_000_000n;
  const expected = usdcForShares(shares, HIGHER_TOKENS_PER_SHARE);
  const earned: VaultPnl = { ...EARNED, part: "higher", costBasisUsd: 40, pnlUsd: 1.8 };
  const fee = earningsFee({ withdrawnAtomic: expected, positionAtomic: usdcForShares(balance, HIGHER_TOKENS_PER_SHARE), record: earned }).feeAtomic;

  function higherWorld(ktx: string | undefined, owner: string = KTX_OWNER, kora: string | null = null) {
    const OWNER = new PublicKey(owner);
    const USDC_ATA = ata(OWNER, USDC);
    const ledger = new Ledger();
    ledger.set(ata(OWNER, NATIVE_MINT), null);
    ledger.set(ata(OWNER, new PublicKey(JITOSOL_MINT)), null);
    ledger.set(USDC_ATA, tokenAccount(USDC, OWNER, 1_000_000n), tokenAccount(USDC, OWNER, 1_000_000n + expected - fee));
    ledger.set(ata(OWNER, HIGHER_SHARES), tokenAccount(HIGHER_SHARES, OWNER, balance), tokenAccount(HIGHER_SHARES, OWNER, balance - shares));
    ledger.set(OWNER, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - 5_000));
    ledger.set(TREASURY_ATA, tokenAccount(USDC, TREASURY, 0n), tokenAccount(USDC, TREASURY, fee));
    const kamino = fakeKamino(ktx ? { withdraw: fixture(ktx) } : {});
    const node = fakeVaultConnection(ledger, { units: 260_000 });
    // The withdrawal alone is simulated first (the fee is charged only on a profit that really
    // comes out): without the fee transfer, all of it stays in the saver's account.
    const withFeePost = tokenAccount(USDC, OWNER, 1_000_000n + expected - fee);
    const plainPost = tokenAccount(USDC, OWNER, 1_000_000n + expected);
    const simulate = node.connection.simulateTransaction.bind(node.connection);
    node.connection.simulateTransaction = async (transaction, config) => {
      const paysTreasury = transaction.message.staticAccountKeys.some((key) => key.equals(TREASURY_ATA));
      ledger.post.set(USDC_ATA.toBase58(), paysTreasury ? withFeePost : plainPost);
      return simulate(transaction, config);
    };
    const deps: VaultDeps = {
      fetch: kamino.fetch,
      connection: node.connection as unknown as Connection,
      env: HIGHER_ON,
      now: () => 0,
      instant: async () => INSTANT_HIGHER,
      pnl: async () => earned,
      ...(kora ? { relayFeePayer: async () => kora } : {}),
    };
    return vaultWithdrawPrepare({ owner, amountUsdc: 10, part: "higher", ...(kora ? { relay: true as const } : {}) }, deps);
  }

  it("the reserve withdraw (the vault's usual state, compiled with its own lookup table) carries the fee and fits", async () => {
    // The reserve recording was built for this holder (tests/higher-withdraw-reserve.test.ts).
    const prepared = await higherWorld("higher-ktx-withdraw-reserve.json", "4m2nmx89E5bzkS6Fdy35uLLSxdr9PDCTeMQwg9PXER8A");
    expect(prepared.reason).toBeNull();
    expect(prepared.plunkoFee?.atomic).toBe(fee.toString());
    expect(feeTransfers(prepared)).toHaveLength(1);
    expect(prepared.groups[0].sizeBytes).toBeLessThanOrEqual(1_200);
  });

  it("the all-static withdraw from idle cash does not fit the vault's 1,200-byte ceiling with the fee, so it goes out without one", async () => {
    const prepared = await higherWorld(undefined);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.plunkoFee ?? null).toBeNull();
    expect(feeTransfers(prepared)).toHaveLength(0);
  });
});

describe("the fee in words, before the wallet signs", () => {
  const pt = { copy: copyFor("pt-BR"), locale: "pt-BR" as const };
  const es = { copy: copyFor("es"), locale: "es" as const };
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const request: VaultRequest = { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 10, all: false };
  const prepared = (fee: string | null): VaultWithdrawPreparation => ({
    ok: true,
    reason: null,
    action: "withdraw",
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    groups: [],
    valueUsd: 10,
    capUsd: 50,
    preparedAt: "",
    source: null,
    shares: "9350249",
    expectedAtomic: "10000000",
    tokensPerShare: TOKENS_PER_SHARE,
    all: false,
    rentLamports: 0,
    plunkoFee: fee ? { atomic: fee, pct: 10, treasury: TREASURY.toBase58(), treasuryAta: TREASURY_ATA.toBase58(), gainAtomic: "4600000" } : null,
  });

  it("says the fee as 10% of what it earned, with its amount, in every language", () => {
    expect(earningsFeeLine("$0.46")).toBe("Plunko fee: 10% of what it earned = $0.46");
    expect(withdrawFeeLine(prepared("460000"), pt)).toBe("Tarifa do Plunko: 10% do que rendeu = US$ 0,46");
    expect(withdrawFeeLine(prepared("460000"), es)).toBe("Comisión de Plunko: 10% de lo que ganó = US$ 0,46");
    expect(withdrawFeeLine(prepared("460000"))).toBe("Plunko fee: 10% of what it earned = $0.46");
  });

  it("shows the fee and what the saver receives as review rows; a withdrawal without one says $0", () => {
    expect(vaultReviewRows(request, prepared("460000"), null, pt).slice(-2)).toEqual([
      { label: "Tarifa do Plunko", value: "10% do que rendeu = US$ 0,46" },
      { label: "Você recebe", value: "cerca de US$ 9,54" },
    ]);
    expect(vaultReviewRows(request, prepared(null), null, pt).slice(-2)).toEqual([
      { label: "Tarifa do Plunko", value: "US$ 0" },
      { label: "Você recebe", value: "cerca de US$ 10,00" },
    ]);
    expect(withdrawFeeLine(prepared(null), pt)).toBe("Tarifa do Plunko: US$ 0");
    // A fee under a cent keeps its digits rather than reading as $0.00.
    expect(withdrawFeeLine(prepared("6500"))).toBe("Plunko fee: 10% of what it earned = $0.0065");
  });

  it("leaves a deposit on the compiled $0 line", () => {
    const deposit = { ...prepared(null), action: "deposit" as const, atomic: "10000000" } as unknown as VaultPreparation;
    expect(withdrawFeeLine(deposit)).toBeUndefined();
  });

  it("explains the fee with a worked example in the badge's longer text", () => {
    const money = (locale: "en" | "pt-BR" | "es") => (usd: number) => formatAmount(usd, "USD", locale);
    expect(feeExampleLine(money("en"))).toBe(
      "Putting money in from your own wallet is free. When you take money out, Plunko keeps 10% of what it earned, never any of what you put in. Example: you saved $1,000 and it earned $46: Plunko keeps $4.60, you keep $41.40.",
    );
    expect(feeExampleLine(money("pt-BR"), pt)).toContain("Exemplo: você guardou US$ 1.000 e rendeu US$ 46: o Plunko fica com US$ 4,60, você fica com US$ 41,40.");
    expect(feeExampleLine(money("es"), es)).toContain("Ejemplo: guardaste US$ 1.000 y ganó US$ 46: Plunko se queda con US$ 4,60, tú te quedas con US$ 41,40.");
  });

  it("is drawn on the withdraw review and the trust badge, from the one constant", () => {
    expect(read("components/kobby/vault-review.tsx")).toMatch(/<SignerLine feeBps=\{PLUNKO_FEE_BPS\} feeLine=\{withdrawFeeLine\(prepared, t\)\} \/>/);
    expect(read("components/kobby/trust.tsx")).toMatch(/feeExampleLine\(\(usd\) => formatAmount\(usd, "USD", t\.locale\), t\)/);
    // Copy modules print the percentage from PLUNKO_EARNINGS_FEE_PCT, never a typed "10%".
    for (const file of ["shared/trust-copy.ts", "shared/take-out.ts", "shared/goal-home.ts", "shared/who-does-what.ts", "shared/ask.ts", "shared/buy.ts"]) {
      const code = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/\b10\s?%/);
    }
  });
});

describe("the phone's own hold on the fee", () => {
  it("counts the fee the bytes carry in what the simulation and the landed check must show", () => {
    const request: VaultRequest = { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 10, all: false };
    const base: VaultWithdrawPreparation = { ok: true, reason: null, action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, groups: [], valueUsd: 10, capUsd: 50, preparedAt: "", source: null, shares: SHARES_10.toString(), expectedAtomic: "10000000", tokensPerShare: TOKENS_PER_SHARE, all: false, rentLamports: 0 };
    const fee = { atomic: "65000", pct: PLUNKO_EARNINGS_FEE_PCT, treasury: TREASURY.toBase58(), treasuryAta: TREASURY_ATA.toBase58(), gainAtomic: "1" };
    expect(vaultEffectFor(request, { ...base, plunkoFee: fee }, STEADY_VAULT)).toMatchObject({ feeAtomic: 65_000n });
    expect(vaultEffectFor(request, { ...base }, STEADY_VAULT)).toMatchObject({ feeAtomic: 0n });
  });
});

describe("the fee only after a profit (founder, 15 Dec 2026)", () => {
  const record = (pnlUsd: number, costBasisUsd: number, queuedUsd = 0) => ({ pnlUsd, costBasisUsd, queuedUsd });

  it("mainnet, 15 Dec 2026: $0.999999 put in, $0.999116 came out, so no fee although the record showed $0.00012 earned", () => {
    const input = { withdrawnAtomic: 1_000_119n, positionAtomic: 1_000_119n, record: record(0.00012, 0.999999) };
    const onRecord = earningsFee(input).feeAtomic;
    expect(onRecord).toBe(12n);
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: onRecord, grossOutAtomic: 999_116n })).toBe(0n);
  });

  it("a real profit pays the record's fee, and the saver keeps more than they put in", () => {
    const input = { withdrawnAtomic: 1_046_000_000n, positionAtomic: 1_046_000_000n, record: record(46, 1_000) };
    const fee = profitCappedFeeAtomic({ ...input, feeAtomic: earningsFee(input).feeAtomic, grossOutAtomic: 1_045_999_000n });
    expect(fee).toBe(4_599_900n);
    expect(1_045_999_000n - fee).toBeGreaterThan(1_000_000_000n);
  });

  it("is never more than the record's fee, and never more than 10% of the profit that comes out", () => {
    const input = { withdrawnAtomic: 523_000_000n, positionAtomic: 1_046_000_000n, record: record(46, 1_000) };
    const onRecord = earningsFee(input).feeAtomic;
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: onRecord, grossOutAtomic: 530_000_000n })).toBe(onRecord);
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: onRecord, grossOutAtomic: 510_000_000n })).toBe(1_000_000n);
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: onRecord, grossOutAtomic: 500_000_000n })).toBe(0n);
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: onRecord, grossOutAtomic: 499_000_000n })).toBe(0n);
  });

  it("anything unreadable is no fee", () => {
    const input = { withdrawnAtomic: 10_000_000n, positionAtomic: 100_000_000n, record: record(10, 90) };
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: 100_000n, grossOutAtomic: null })).toBe(0n);
    expect(profitCappedFeeAtomic({ ...input, record: null, feeAtomic: 100_000n, grossOutAtomic: 10_000_000n })).toBe(0n);
    expect(profitCappedFeeAtomic({ ...input, record: record(10, Number.NaN), feeAtomic: 100_000n, grossOutAtomic: 10_000_000n })).toBe(0n);
    expect(profitCappedFeeAtomic({ ...input, feeAtomic: 0n, grossOutAtomic: 10_000_000n })).toBe(0n);
  });
});
