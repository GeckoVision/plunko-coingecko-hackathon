import { ComputeBudgetProgram, Keypair, PublicKey, type Connection, type TransactionInstruction, type VersionedTransaction } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { describe, expect, it } from "vitest";

import { derivePositionPda } from "../lib/wallet/position-pda";
import { amountsForSide, preparePositionClose, preparePositionOpen, type LiquidityDeps, type OpenInput } from "../server/services/liquidity";
import type { TradeEnv } from "../server/services/trade-config";
import { computeLimitFrom } from "../server/services/trade-simulate";
import { JITOSOL_MINT, PROGRAM_STRATEGY_TYPE, USDC_MINT, WSOL_MINT } from "../shared/trade";
import type { TradePrices } from "../server/services/trade-price";
import { Ledger, tokenAccount, wallet, WALLET_LAMPORTS, FEE } from "./helpers/trade-ledger";
import {
  ata,
  lbPairData,
  addLiquidityByStrategy2,
  BN,
  claimFee2,
  closePositionIfEmpty,
  computeLimit,
  DLMM,
  dlmmSdk,
  initializePositionKeypair,
  initializePositionPda,
  POOL,
  removeLiquidityByRange2,
  unwrapSol,
  USDC,
} from "./helpers/trade-builders";

const ACTIVE = -2790;
const SDK_TO_PROGRAM = [PROGRAM_STRATEGY_TYPE.Spot, PROGRAM_STRATEGY_TYPE.Curve, PROGRAM_STRATEGY_TYPE.BidAsk];
const PRICES: TradePrices = { usd: { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 }, source: "test", fetchedAt: "" };
const POSITION_RENT = 57_406_080;
const CLOSE_RENT = 41_899_840;

/** Honest open effect: USDC (and SOL) into the position, rent for the position, the fee. */
function openLedger(owner: PublicKey, patch: { usdcDebit?: bigint; solSpent?: number } = {}) {
  const ledger = new Ledger();
  ledger.set(owner, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS - POSITION_RENT - FEE - (patch.solSpent ?? 0)));
  ledger.set(ata(owner, NATIVE_MINT), null);
  ledger.set(ata(owner, USDC), tokenAccount(USDC, owner, 30_000_000n), tokenAccount(USDC, owner, 30_000_000n - (patch.usdcDebit ?? 20_000_000n)));
  return ledger;
}

/** Honest close effect: USDC back, position rent back, the fee. */
function closeLedger(owner: PublicKey, patch: { solLost?: number } = {}) {
  const ledger = new Ledger();
  ledger.set(owner, wallet(WALLET_LAMPORTS), wallet(WALLET_LAMPORTS + CLOSE_RENT - FEE - (patch.solLost ?? 0)));
  ledger.set(ata(owner, NATIVE_MINT), null);
  ledger.set(ata(owner, USDC), tokenAccount(USDC, owner, 0n), tokenAccount(USDC, owner, 7_030_000n));
  return ledger;
}

type ChainOptions = { units?: number; ledger?: () => Ledger | null; chainActiveId?: () => number; existingPosition?: boolean };

function fakeConnection(options: ChainOptions = {}) {
  const units = options.units ?? 245_488;
  const sims: Array<number | null> = [];
  const connection = {
    async getMultipleAccountsInfo(keys: PublicKey[]) {
      return options.ledger?.()?.getMultiple(keys) ?? keys.map(() => null);
    },
    async getLatestBlockhash() {
      return { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 };
    },
    async simulateTransaction(transaction: VersionedTransaction, config?: { accounts?: { addresses: string[] } }) {
      const { staticAccountKeys: keys, compiledInstructions } = transaction.message;
      const limit = compiledInstructions
        .filter((ix) => keys[ix.programIdIndex].equals(ComputeBudgetProgram.programId) && ix.data[0] === 2)
        .map((ix) => Buffer.from(ix.data).readUInt32LE(1))[0];
      sims.push(limit ?? null);
      const accounts = options.ledger?.()?.simulated(config?.accounts?.addresses);
      return { context: { slot: 1 }, value: { err: null, logs: [], unitsConsumed: units, accounts } };
    },
    async getFeeForMessage() {
      return { context: { slot: 1 }, value: 5_000 };
    },
    async getAccountInfo(key: PublicKey) {
      if (key.equals(POOL)) return { lamports: 7_182_720, owner: DLMM, data: lbPairData(options.chainActiveId?.() ?? ACTIVE), executable: false };
      if (options.existingPosition === false) return null;
      return { lamports: CLOSE_RENT, owner: DLMM, data: Buffer.alloc(8), executable: false };
    },
  } as unknown as Connection;
  return { connection, sims };
}

type Recorded = { strategyType?: number; loads: number; refetches: number; slippage?: number };

type FakeOptions = {
  env?: TradeEnv;
  positionOwner?: PublicKey;
  totalYAmount?: string;
  /** lbPair.activeId as DLMM.create left it (stale until refetchStates). */
  createdActiveId?: number;
  /** What refetchStates and getActiveBin read. */
  liveActiveId?: number;
  activeBinId?: number;
  /** What the pool account shows when the server re-reads it after building. */
  chainActiveId?: number;
  existingPosition?: boolean;
  ledger?: (owner: PublicKey) => Ledger;
  prices?: () => Promise<TradePrices>;
};

function fakeDeps(options: FakeOptions = {}) {
  const recorded: Recorded = { loads: 0, refetches: 0 };
  let user: PublicKey | null = null;
  const rpc = fakeConnection({
    ledger: () => (user && options.ledger ? options.ledger(user) : null),
    chainActiveId: () => options.chainActiveId ?? options.liveActiveId ?? ACTIVE,
    existingPosition: options.existingPosition ?? false,
  });
  const live = options.liveActiveId ?? ACTIVE;
  const dlmm = {
    pubkey: POOL,
    lbPair: { binStep: 10, activeId: options.createdActiveId ?? live, tokenXMint: NATIVE_MINT, tokenYMint: USDC },
    async refetchStates() {
      recorded.refetches += 1;
      dlmm.lbPair = { ...dlmm.lbPair, activeId: live };
    },
    program: {
      programId: DLMM,
      methods: {
        initializePositionPda(lower: number, width: number) {
          return {
            accountsPartial(accounts: Record<string, PublicKey>) {
              return { instruction: async () => initializePositionPda(accounts.owner, accounts.position, lower, width) };
            },
          };
        },
      },
    },
    async getActiveBin() {
      return { binId: options.activeBinId ?? live, xAmount: new BN(0), yAmount: new BN(0) };
    },
    // Mirrors the SDK: keypair init_position + add_liquidity_by_strategy2 with the mapped byte,
    // active_id from this.lbPair, and max_active_bin_slippage = ceil(slippage / (binStep/100)) or 3.
    async initializePositionAndAddLiquidityByStrategy(args: {
      positionPubKey: PublicKey;
      totalXAmount: { toString(): string };
      totalYAmount: { toString(): string };
      strategy: { minBinId: number; maxBinId: number; strategyType: number };
      user: PublicKey;
      slippage?: number;
    }) {
      recorded.strategyType = args.strategy.strategyType;
      recorded.slippage = args.slippage;
      user = args.user;
      const maxActiveBinSlippage = args.slippage ? Math.ceil(args.slippage / (dlmm.lbPair.binStep / 100)) : 3;
      const width = args.strategy.maxBinId - args.strategy.minBinId + 1;
      const instructions: TransactionInstruction[] = [
        computeLimit(1_400_000),
        initializePositionKeypair(args.user, args.positionPubKey, args.strategy.minBinId, width),
        addLiquidityByStrategy2({
          owner: args.user,
          position: args.positionPubKey,
          amountX: BigInt(args.totalXAmount.toString()),
          amountY: BigInt(args.totalYAmount.toString()),
          activeId: dlmm.lbPair.activeId,
          minBinId: args.strategy.minBinId,
          maxBinId: args.strategy.maxBinId,
          strategyByte: SDK_TO_PROGRAM[args.strategy.strategyType],
          maxActiveBinSlippage,
        }),
        unwrapSol(args.user),
      ];
      return { instructions };
    },
    async quoteCreatePosition() {
      return { positionCost: 0.05740608, binArrayCost: 0, binArraysCount: 0 };
    },
    async getPosition(position: PublicKey) {
      return {
        publicKey: position,
        positionData: {
          lowerBinId: -2798,
          upperBinId: -2774,
          totalXAmount: "0",
          totalYAmount: options.totalYAmount ?? "7030000",
          owner: options.positionOwner ?? PublicKey.default,
        },
      };
    },
    async removeLiquidity(args: { user: PublicKey; position: PublicKey; fromBinId: number; toBinId: number }) {
      user = args.user;
      return [
        {
          instructions: [
            computeLimit(1_400_000),
            removeLiquidityByRange2(args.user, args.position, args.fromBinId, args.toBinId, 10_000),
            claimFee2(args.user, args.position, args.fromBinId, args.toBinId),
            closePositionIfEmpty(args.user, args.position),
            unwrapSol(args.user),
          ],
        },
      ];
    },
  };
  const deps: LiquidityDeps = {
    connection: rpc.connection,
    env: options.env ?? {},
    prices: options.prices ?? (async () => PRICES),
    async loadDlmm() {
      recorded.loads += 1;
      return dlmm as unknown as Awaited<ReturnType<LiquidityDeps["loadDlmm"]>>;
    },
    async sdk() {
      return {
        BN: BN as never,
        derivePosition: dlmmSdk.derivePosition as never,
        autoFillYByStrategy: dlmmSdk.autoFillYByStrategy as never,
      };
    },
  };
  return { deps, recorded, sims: rpc.sims };
}

function openInput(patch: Partial<OpenInput> = {}): OpenInput {
  return { owner: Keypair.generate().publicKey.toBase58(), pool: POOL.toBase58(), shape: "BidAsk", side: "usdcOnly", amountUsd: 20, width: 69, ...patch };
}

describe("preparePositionOpen", () => {
  it("prepares a $20 BidAsk USDC-only PDA position below the active bin", async () => {
    const { deps, recorded, sims } = fakeDeps({ ledger: (owner) => openLedger(owner) });
    const input = openInput();
    const result = await preparePositionOpen(input, deps);
    expect(result.reason).toBeNull();
    expect(recorded.strategyType).toBe(2); // SDK numbering in, program byte 8 out (guard checks it)
    expect(result.positionKind).toBe("pda");
    expect(result.position).toBe(await derivePositionPda(POOL.toBase58(), input.owner, ACTIVE - 69, 69));
    expect(result.range).toMatchObject({ minBinId: ACTIVE - 69, maxBinId: ACTIVE - 1, width: 69 });
    expect(result.amountX).toBe("0");
    expect(result.amountY).toBe("20000000");
    expect(sims).toEqual([1_400_000, computeLimitFrom(245_488)]);
    expect(result.groups[0].sizeBytes).toBeLessThanOrEqual(1232);
    expect(result.rent[0]).toMatchObject({ refundable: true });
  });

  it("refuses $50.01 before the pool is read", async () => {
    const { deps, recorded } = fakeDeps();
    const result = await preparePositionOpen(openInput({ amountUsd: 50.01 }), deps);
    expect(result.reason).toMatch(/at most \$50.00/);
    expect(recorded.loads).toBe(0);
  });

  it("holds the cap at $50 even when the setting asks for more", async () => {
    const { deps } = fakeDeps({ env: { KOBBY_TRADE_MAX_USD: "500" } });
    expect((await preparePositionOpen(openInput({ amountUsd: 60 }), deps)).reason).toMatch(/at most \$50.00/);
  });

  it("refuses a pool Plunko doesn't list and a range wider than 70", async () => {
    const { deps } = fakeDeps();
    expect((await preparePositionOpen(openInput({ pool: Keypair.generate().publicKey.toBase58() }), deps)).reason).toMatch(/pools it lists/);
    expect((await preparePositionOpen(openInput({ width: 71 }), deps)).reason).toMatch(/1 to 70 bins/);
  });

  it("follows KOBBY_TRADE and the per-action override", async () => {
    expect((await preparePositionOpen(openInput(), fakeDeps({ env: { KOBBY_TRADE: "off" } }).deps)).reason).toMatch(/switched off/);
    expect((await preparePositionOpen(openInput(), fakeDeps({ env: { KOBBY_TRADE_OPEN: "false" } }).deps)).reason).toMatch(/switched off/);
    expect(
      (await preparePositionOpen(openInput(), fakeDeps({ env: { KOBBY_TRADE: "off", KOBBY_TRADE_OPEN: "on" }, ledger: (owner) => openLedger(owner) }).deps)).ok,
    ).toBe(true);
  });
});

describe("round-1 findings, end to end through preparePositionOpen / Close", () => {
  const honest = (owner: PublicKey) => openLedger(owner);

  it("refreshes the pool before building: a stale create-time active bin does not reach the instruction", async () => {
    const { deps, recorded } = fakeDeps({ createdActiveId: ACTIVE - 1, liveActiveId: ACTIVE, ledger: honest });
    const result = await preparePositionOpen(openInput(), deps);
    expect(result.reason).toBeNull();
    expect(recorded.refetches).toBeGreaterThan(0);
    expect(result.activeBinId).toBe(ACTIVE);
    expect(result.range).toMatchObject({ maxBinId: ACTIVE - 1 });
  });

  it("refuses when the active bin moved between two reads while preparing", async () => {
    const { deps } = fakeDeps({ liveActiveId: ACTIVE, activeBinId: ACTIVE + 1, ledger: honest });
    expect((await preparePositionOpen(openInput(), deps)).reason).toMatch(/price moved while Plunko prepared/);
  });

  it("refuses when the pool account read from chain shows a different active bin than the instruction", async () => {
    const { deps } = fakeDeps({ chainActiveId: ACTIVE + 2, ledger: honest });
    expect((await preparePositionOpen(openInput(), deps)).reason).toMatch(/price moved while Plunko prepared|different current price/);
  });

  it("builds with at most 3 bins of active-bin slippage (the SDK default, not 0.5% = 5 bins)", async () => {
    const { deps, recorded } = fakeDeps({ ledger: honest });
    const result = await preparePositionOpen(openInput(), deps);
    expect(result.reason).toBeNull();
    expect(recorded.slippage).toBeUndefined();
    const add = Buffer.from(result.groups[0].instructions.find((ix) => ix.programId === DLMM.toBase58() && ix.keys.length === 14)!.data, "base64");
    expect(add.readInt32LE(28)).toBeLessThanOrEqual(3);
  });

  it("refuses a range whose position already exists at the derived address, before simulating", async () => {
    const { deps, sims } = fakeDeps({ existingPosition: true, ledger: honest });
    const result = await preparePositionOpen(openInput(), deps);
    expect(result.reason).toMatch(/already have a position over this exact range/);
    expect(sims).toHaveLength(0);
  });

  it("refuses an open whose simulation takes more USDC than declared", async () => {
    const { deps } = fakeDeps({ ledger: (owner) => openLedger(owner, { usdcDebit: 25_000_000n }) });
    expect((await preparePositionOpen(openInput(), deps)).reason).toMatch(/took more USDC than it declared/);
  });

  it("refuses an open whose simulation takes SOL beyond rent and fees", async () => {
    const { deps } = fakeDeps({ ledger: (owner) => openLedger(owner, { solSpent: 100_000_000 }) });
    expect((await preparePositionOpen(openInput(), deps)).reason).toMatch(/took more SOL than it declared/);
  });

  it("refuses without an independent price, and when the pool price is 2% away from it", async () => {
    const none = fakeDeps({
      ledger: honest,
      prices: async () => {
        throw new Error("down");
      },
    });
    expect((await preparePositionOpen(openInput(), none.deps)).reason).toMatch(/independent market price/);
    const far = fakeDeps({ ledger: honest, prices: async () => ({ ...PRICES, usd: { ...PRICES.usd, [WSOL_MINT]: 70 } }) });
    expect((await preparePositionOpen(openInput(), far.deps)).reason).toMatch(/2%/);
  });

  it("caps a SOL-only open with the independent price", async () => {
    const lamports = Math.floor((50 / 61) * 1e9);
    const { deps } = fakeDeps({
      ledger: (owner) => openLedger(owner, { usdcDebit: 0n, solSpent: lamports }),
      prices: async () => ({ ...PRICES, usd: { ...PRICES.usd, [WSOL_MINT]: 61.0 } }),
    });
    const result = await preparePositionOpen(openInput({ side: "solOnly", amountUsd: 50 }), deps);
    // $50 of SOL at the independent price ($61) stays within the cap; the pool's $61.50 is not the yardstick.
    expect(result.reason).toBeNull();
    expect(result.amountX).toBe(String(lamports));
    expect(result.valueUsd).toBeCloseTo(50, 2);
  });

  it("refuses a close whose simulation takes SOL from the wallet beyond fees", async () => {
    const owner = Keypair.generate().publicKey;
    const { deps } = fakeDeps({ positionOwner: owner, existingPosition: true, ledger: (user) => closeLedger(user, { solLost: 100_000_000 }) });
    const result = await preparePositionClose({ owner: owner.toBase58(), pool: POOL.toBase58(), position: Keypair.generate().publicKey.toBase58() }, deps);
    expect(result.reason).toMatch(/took SOL from your wallet beyond network fees/);
  });
});

describe("preparePositionClose", () => {
  it("closes a position worth more than the cap: money coming back is not capped", async () => {
    const owner = Keypair.generate().publicKey;
    const { deps, sims } = fakeDeps({ positionOwner: owner, totalYAmount: "500000000", existingPosition: true, ledger: (user) => closeLedger(user) });
    const result = await preparePositionClose({ owner: owner.toBase58(), pool: POOL.toBase58(), position: Keypair.generate().publicKey.toBase58() }, deps);
    expect(result.reason).toBeNull();
    expect(result.valueUsd).toBe(500);
    expect(result.rent).toEqual([{ lamports: 41_899_840, refundable: true, label: "Position account rent, returned to your wallet" }]);
    expect(sims).toHaveLength(2);
  });

  it("refuses a position that belongs to another wallet", async () => {
    const { deps } = fakeDeps({ positionOwner: Keypair.generate().publicKey });
    const result = await preparePositionClose(
      { owner: Keypair.generate().publicKey.toBase58(), pool: POOL.toBase58(), position: Keypair.generate().publicKey.toBase58() },
      deps,
    );
    expect(result.reason).toMatch(/belongs to a different wallet/);
  });

  it("follows KOBBY_TRADE_CLOSE", async () => {
    const owner = Keypair.generate().publicKey;
    const { deps } = fakeDeps({ positionOwner: owner, env: { KOBBY_TRADE_CLOSE: "off" } });
    const result = await preparePositionClose({ owner: owner.toBase58(), pool: POOL.toBase58(), position: owner.toBase58() }, deps);
    expect(result.reason).toMatch(/switched off/);
  });
});

describe("amountsForSide", () => {
  it("puts the whole amount on one token for one-sided positions", () => {
    expect(amountsForSide({ side: "usdcOnly", amountUsd: 20, priceUsdPerSol: 60 })).toEqual({ x: 0n, y: 20_000_000n });
    expect(amountsForSide({ side: "solOnly", amountUsd: 30, priceUsdPerSol: 60 })).toEqual({ x: 500_000_000n, y: 0n });
  });

  it("scales a two-token pair to the dollar total", () => {
    // A balance rule that asks for 1 USDC per 0.01 SOL: half the value in each token at $100/SOL.
    const fillY = (lamports: bigint) => lamports / 10_000n;
    const { x, y } = amountsForSide({ side: "both", amountUsd: 20, priceUsdPerSol: 100, fillY });
    const value = (Number(x) / 1e9) * 100 + Number(y) / 1e6;
    expect(value).toBeCloseTo(20, 4);
    expect(() => amountsForSide({ side: "both", amountUsd: 20, priceUsdPerSol: 100 })).toThrow();
  });
});
