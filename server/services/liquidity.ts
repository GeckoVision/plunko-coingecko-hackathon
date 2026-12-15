import { PublicKey, SYSVAR_RENT_PUBKEY, type Connection, type TransactionInstruction } from "@solana/web3.js";

import {
  binPrice,
  checkRangeForSide,
  MAX_PRICE_DEVIATION_BPS,
  rangeForSide,
  strategyParameters,
  tradePool,
  TradeRangeError,
  WSOL_MINT,
  type BinRange,
  type LiquidityShape,
  type LiquiditySide,
  type PositionClosePreparation,
  type PositionOpenPreparation,
  type RentLine,
  type TradeGroup,
} from "../../shared/trade";
import { lbPairActiveId } from "../../lib/wallet/position-pda";
import { guardTrade, ownerAta } from "../../lib/wallet/trade-guard";
import { publicErrorMessage, UserFacingError } from "../_core/errors";
import { assertPublicKey, getConnection } from "./solana";
import { closeBalanceProblem, openBalanceProblem, watchList, type OwnerAccounts } from "../../lib/wallet/trade-balances";
import { overCap, overCapReason, serverTradePolicy, TRADE_OFF_REASON, tradeEnabled, tradeMaxUsd, type TradeEnv } from "./trade-config";
import { fetchTradePrices, PRICE_UNAVAILABLE, type FetchLike, type TradePrices } from "./trade-price";
import { isSetComputeUnitLimit, serializeInstruction, simulationFailureReason, sizeAndSimulate } from "./trade-simulate";

/**
 * Meteora DLMM open and close, prepared as UNSIGNED instructions and simulated. The phone's
 * wallet signs; the server never holds a key.
 *
 * Open uses a PDA position (`initialize_position_pda`, base = owner) so the wallet is the
 * only signer. The keypair-position fallback is gone: the phone's wallet signs only as fee
 * payer, so a second position key could never sign. A PDA is fixed by (pool, owner, lower
 * bin, width), so a second open of the same range is refused up front with a plain reason.
 *
 * The pool state is refreshed before building (DLMM.create's lbPair is a snapshot and the SDK
 * writes its activeId into the instruction), the instruction asks for at most 3 bins of
 * active-bin slippage (the SDK default), and the active bin is read again from the LbPair
 * account after simulating; the guard requires the instruction to match it. SOL is valued at
 * an independent price (trade-price.ts), and the pool's price must sit within 2% of it.
 *
 * The dollar cap applies to money going IN (open). A close only returns the owner's own
 * funds to the owner's own accounts, so it is not capped; the guard still checks every
 * destination and the rent receiver.
 */

const INITIALIZE_POSITION = [219, 192, 234, 71, 190, 191, 102, 80];
const LAMPORTS_PER_SOL = 1_000_000_000;
const SIMULATION_FAILED =
  "The transaction did not simulate cleanly, so Plunko won't ask your wallet to sign it. Nothing was sent.";
const OPEN_RENT_NOTE = "Opening a position also holds about 0.057 SOL as rent, returned when you close.";
const PRICE_MOVED = "The pool's price moved while Plunko prepared this position. Try again. Nothing was sent.";
const EXISTING_POSITION =
  "You already have a position over this exact range in this pool. Close it first, or choose a different width. Nothing was prepared.";
const POOL_PRICE_FAR = `The pool's price is more than ${MAX_PRICE_DEVIATION_BPS / 100}% away from the market price Plunko checked. Nothing was prepared.`;

// Narrow structural view of the SDK's DLMM class: only what this file calls.
type BN = { toString(): string; isZero(): boolean };
type BNCtor = new (value: number | string) => BN;
type DlmmLike = {
  pubkey: PublicKey;
  lbPair: { binStep: number; activeId: number; tokenXMint: PublicKey; tokenYMint: PublicKey };
  program: {
    programId: PublicKey;
    methods: {
      initializePositionPda(lower: number, width: number): {
        accountsPartial(accounts: Record<string, PublicKey>): { instruction(): Promise<TransactionInstruction> };
      };
    };
  };
  refetchStates(): Promise<void>;
  getActiveBin(): Promise<{ binId: number; xAmount: BN; yAmount: BN }>;
  initializePositionAndAddLiquidityByStrategy(args: {
    positionPubKey: PublicKey;
    totalXAmount: BN;
    totalYAmount: BN;
    strategy: { minBinId: number; maxBinId: number; strategyType: number };
    user: PublicKey;
  }): Promise<{ instructions: TransactionInstruction[] }>;
  quoteCreatePosition(args: { strategy: { minBinId: number; maxBinId: number; strategyType: number } }): Promise<{
    positionCost: number;
    binArrayCost: number;
    binArraysCount: number;
  }>;
  getPosition(position: PublicKey): Promise<{
    publicKey: PublicKey;
    positionData: { lowerBinId: number; upperBinId: number; totalXAmount: string; totalYAmount: string; owner: PublicKey };
  }>;
  removeLiquidity(args: {
    user: PublicKey;
    position: PublicKey;
    fromBinId: number;
    toBinId: number;
    bps: BN;
    shouldClaimAndClose?: boolean;
  }): Promise<Array<{ instructions: TransactionInstruction[] }>>;
};

type SdkHelpers = {
  BN: BNCtor;
  derivePosition(lbPair: PublicKey, base: PublicKey, lower: BN, width: BN, programId: PublicKey): [PublicKey, number];
  autoFillYByStrategy(
    activeId: number,
    binStep: number,
    amountX: BN,
    amountXInActiveBin: BN,
    amountYInActiveBin: BN,
    minBinId: number,
    maxBinId: number,
    strategyType: number,
  ): BN;
};

export type LiquidityDeps = {
  connection: Connection;
  /** Read for the kill switch and the cap; defaults to process.env. */
  env?: TradeEnv;
  loadDlmm(pool: PublicKey): Promise<DlmmLike>;
  sdk(): Promise<SdkHelpers>;
  /** Independent USD prices; defaults to CoinGecko. */
  prices?: () => Promise<TradePrices>;
};

async function loadSdk(): Promise<{ DLMM: { create(c: Connection, p: PublicKey): Promise<unknown> } } & SdkHelpers> {
  // The DLMM ESM build trips over a directory import in anchor; the CJS build loads fine.
  const { createRequire } = await import("node:module");
  // No import.meta here: Vercel compiles this file to CommonJS, where import.meta is a syntax
  // error that takes the whole API down. Resolve from the project root instead.
  const require = createRequire(`${process.cwd()}/package.json`);
  const sdk = require("@meteora-ag/dlmm");
  // BN from the SDK's own anchor, so the instances it receives are the class it checks against.
  const anchor = createRequire(require.resolve("@meteora-ag/dlmm"))("@coral-xyz/anchor");
  return {
    DLMM: sdk.default ?? sdk.DLMM ?? sdk,
    BN: anchor.BN,
    derivePosition: sdk.derivePosition,
    autoFillYByStrategy: sdk.autoFillYByStrategy,
  };
}

export function defaultLiquidityDeps(): LiquidityDeps {
  const connection = getConnection();
  return {
    connection,
    async loadDlmm(pool) {
      const { DLMM } = await loadSdk();
      return (await DLMM.create(connection, pool)) as DlmmLike;
    },
    sdk: loadSdk,
    prices: () => fetchTradePrices(globalThis.fetch as unknown as FetchLike, process.env),
  };
}

async function readPrices(deps: LiquidityDeps, env: TradeEnv): Promise<TradePrices | null> {
  try {
    return await (deps.prices ?? (() => fetchTradePrices(globalThis.fetch as unknown as FetchLike, env)))();
  } catch {
    return null;
  }
}

async function poolAccounts(owner: string, usdcMint: string): Promise<OwnerAccounts> {
  return { owner, wsolAta: await ownerAta(owner, WSOL_MINT), tokenAtas: { [usdcMint]: await ownerAta(owner, usdcMint) } };
}

function farFrom(implied: number, market: number): boolean {
  return Math.abs(implied / market - 1) * 10_000 > MAX_PRICE_DEVIATION_BPS;
}

function solToLamports(sol: number): number {
  return Math.round(sol * LAMPORTS_PER_SOL);
}

/**
 * Token amounts for a dollar amount on a side. `both` asks the SDK for the USDC that
 * balances a SOL amount under the shape, then scales the pair to the dollar total.
 */
export function amountsForSide(args: {
  side: LiquiditySide;
  amountUsd: number;
  priceUsdPerSol: number;
  fillY?: (lamports: bigint) => bigint;
}): { x: bigint; y: bigint } {
  const { side, amountUsd, priceUsdPerSol } = args;
  if (side === "usdcOnly") return { x: 0n, y: BigInt(Math.floor(amountUsd * 1e6)) };
  if (side === "solOnly") return { x: BigInt(Math.floor((amountUsd / priceUsdPerSol) * 1e9)), y: 0n };
  if (!args.fillY) throw new Error("A two-token position needs the pool's balance rule.");
  const probeX = BigInt(Math.floor((amountUsd / 2 / priceUsdPerSol) * 1e9));
  const probeY = args.fillY(probeX);
  const probeValue = (Number(probeX) / 1e9) * priceUsdPerSol + Number(probeY) / 1e6;
  if (probeValue <= 0) throw new Error("The pool's balance rule returned nothing.");
  const scale = amountUsd / probeValue;
  const x = BigInt(Math.floor(Number(probeX) * scale));
  const y = args.fillY(x);
  return { x, y };
}

export function valueUsd(x: bigint, y: bigint, priceUsdPerSol: number): number {
  return (Number(x) / 1e9) * priceUsdPerSol + Number(y) / 1e6;
}

function openFailure(reason: string, extra: Partial<PositionOpenPreparation> = {}): PositionOpenPreparation {
  return {
    ok: false,
    reason,
    action: "open",
    owner: null,
    groups: [],
    valueUsd: null,
    capUsd: tradeMaxUsd(),
    preparedAt: new Date().toISOString(),
    source: null,
    pool: null,
    position: null,
    positionKind: null,
    shape: null,
    side: null,
    activeBinId: null,
    range: null,
    amountX: null,
    amountY: null,
    rent: [],
    ...extra,
  };
}

export type OpenInput = {
  owner: string;
  pool: string;
  shape: LiquidityShape;
  side: LiquiditySide;
  amountUsd: number;
  width?: number;
  minBinId?: number;
  maxBinId?: number;
};

export async function preparePositionOpen(
  input: OpenInput,
  deps: LiquidityDeps = defaultLiquidityDeps(),
): Promise<PositionOpenPreparation> {
  const env = deps.env ?? process.env;
  const capUsd = tradeMaxUsd(env);
  const base = { shape: input.shape, side: input.side, pool: input.pool, owner: input.owner, capUsd };
  if (!tradeEnabled("open", env)) return openFailure(TRADE_OFF_REASON, base);
  const pool = tradePool(input.pool);
  if (!pool) return openFailure("Plunko opens positions only in the SOL/USDC pools it lists.", base);
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    return openFailure("Enter an amount above zero.", base);
  }
  if (overCap(input.amountUsd, capUsd)) return openFailure(overCapReason(capUsd), base);

  try {
    const owner = assertPublicKey(input.owner, "wallet");
    const poolKey = assertPublicKey(pool.address, "pool");
    const policy = serverTradePolicy(env);
    const prices = await readPrices(deps, env);
    const solPrice = prices?.usd[pool.tokenXMint];
    if (!prices || typeof solPrice !== "number" || !Number.isFinite(solPrice) || solPrice <= 0) return openFailure(PRICE_UNAVAILABLE, base);
    const dlmm = await deps.loadDlmm(poolKey);
    const sdk = await deps.sdk();
    // DLMM.create's lbPair is a snapshot, and the SDK writes this.lbPair.activeId into the
    // instruction: refresh it so the range and the instruction use the same bin.
    await dlmm.refetchStates();
    if (dlmm.lbPair.binStep !== pool.binStep) throw new UserFacingError("poolBinStepChanged");
    if (
      dlmm.lbPair.tokenXMint.toBase58() !== pool.tokenXMint ||
      dlmm.lbPair.tokenYMint.toBase58() !== pool.tokenYMint
    ) {
      throw new UserFacingError("poolNotSolUsdc");
    }
    const activeId = dlmm.lbPair.activeId;
    const active = await dlmm.getActiveBin();
    if (active.binId !== activeId) return openFailure(PRICE_MOVED, { ...base, activeBinId: active.binId });
    if (farFrom(binPrice(activeId, pool.binStep), solPrice)) return openFailure(POOL_PRICE_FAR, { ...base, activeBinId: activeId });
    let range: BinRange;
    try {
      range =
        input.minBinId !== undefined && input.maxBinId !== undefined
          ? checkRangeForSide(activeId, input.side, { minBinId: input.minBinId, maxBinId: input.maxBinId })
          : rangeForSide(activeId, input.side, input.width ?? 0);
    } catch (error) {
      if (error instanceof TradeRangeError) return openFailure(error.message, { ...base, activeBinId: activeId });
      throw error;
    }
    const strategy = strategyParameters(input.shape, range);
    // Amounts and value at the independent price, so the cap holds under it.
    const amounts = amountsForSide({
      side: input.side,
      amountUsd: input.amountUsd,
      priceUsdPerSol: solPrice,
      fillY: (lamports) =>
        BigInt(
          sdk
            .autoFillYByStrategy(
              activeId,
              pool.binStep,
              new sdk.BN(lamports.toString()),
              active.xAmount,
              active.yAmount,
              range.minBinId,
              range.maxBinId,
              strategy.strategyType,
            )
            .toString(),
        ),
    });
    const value = valueUsd(amounts.x, amounts.y, solPrice);
    if (overCap(value, capUsd)) return openFailure(overCapReason(capUsd), { ...base, valueUsd: value });

    const position = sdk.derivePosition(poolKey, owner, new sdk.BN(range.minBinId), new sdk.BN(range.width), dlmm.program.programId)[0];
    // The PDA is fixed by (pool, owner, lower bin, width): the same range twice is the same account.
    if (await deps.connection.getAccountInfo(position, "confirmed")) {
      return openFailure(EXISTING_POSITION, { ...base, activeBinId: activeId, position: position.toBase58() });
    }

    // No `slippage`: the SDK then asks for MAX_ACTIVE_BIN_SLIPPAGE (3 bins), the guard's ceiling.
    const built = await dlmm.initializePositionAndAddLiquidityByStrategy({
      positionPubKey: position,
      totalXAmount: new sdk.BN(amounts.x.toString()),
      totalYAmount: new sdk.BN(amounts.y.toString()),
      strategy,
      user: owner,
    });
    const pdaInit = await dlmm.program.methods
      .initializePositionPda(range.minBinId, range.width)
      .accountsPartial({ payer: owner, base: owner, position, lbPair: poolKey, owner, rent: SYSVAR_RENT_PUBKEY })
      .instruction();
    let replaced = 0;
    const instructions = built.instructions
      .filter((instruction) => !isSetComputeUnitLimit(instruction))
      .map((instruction) => {
        if (!INITIALIZE_POSITION.every((byte, index) => instruction.data[index] === byte)) return instruction;
        replaced += 1;
        return pdaInit;
      });
    if (replaced !== 1) throw new Error("The SDK did not emit exactly one initialize_position.");

    const quote = await dlmm.quoteCreatePosition({ strategy });
    const rent: RentLine[] = [
      { lamports: solToLamports(quote.positionCost), refundable: true, label: "Position account, returned when you close" },
    ];
    if (quote.binArraysCount > 0) {
      rent.push({
        lamports: solToLamports(quote.binArrayCost),
        refundable: false,
        label: `${quote.binArraysCount} new price-range account${quote.binArraysCount > 1 ? "s" : ""} in the pool, not returned`,
      });
    }
    const accounts = await poolAccounts(owner.toBase58(), pool.tokenYMint);
    const {
      instructions: final,
      simulation,
      sizeBytes,
      watched,
    } = await sizeAndSimulate(
      deps.connection,
      owner,
      instructions,
      [],
      "DLMM open simulation",
      watchList(accounts).map((address) => new PublicKey(address)),
    );
    // The active bin straight from the LbPair account, not through the SDK.
    const poolAccount = await deps.connection.getAccountInfo(poolKey, "confirmed");
    const liveActiveBinId = poolAccount ? lbPairActiveId(new Uint8Array(poolAccount.data)) : null;
    if (liveActiveBinId === null) throw new UserFacingError("poolPriceUnread");

    const serialized = final.map(serializeInstruction);
    const groups: TradeGroup[] = [{ instructions: serialized, addressLookupTableAddresses: [], simulation, sizeBytes }];
    const result: PositionOpenPreparation = {
      ok: true,
      reason: null,
      action: "open",
      owner: owner.toBase58(),
      groups,
      valueUsd: value,
      capUsd,
      preparedAt: new Date().toISOString(),
      source: `Meteora DLMM SDK + Solana RPC simulation; value at ${prices.source}`,
      pool: pool.address,
      position: position.toBase58(),
      positionKind: "pda",
      shape: input.shape,
      side: input.side,
      activeBinId: activeId,
      range: {
        ...range,
        minPrice: binPrice(range.minBinId, pool.binStep),
        maxPrice: binPrice(range.maxBinId, pool.binStep),
      },
      amountX: amounts.x.toString(),
      amountY: amounts.y.toString(),
      rent,
    };
    if (liveActiveBinId !== activeId) return { ...result, ok: false, reason: PRICE_MOVED };
    if (!simulation.ok) {
      return { ...result, ok: false, reason: simulationFailureReason(simulation, SIMULATION_FAILED, OPEN_RENT_NOTE) };
    }
    if (sizeBytes === null) return { ...result, ok: false, reason: "The position is too large to fit one transaction." };
    const guard = await guardTrade(
      {
        action: "open",
        transactionBytes: [sizeBytes],
        owner: result.owner as string,
        pool: pool.address,
        position: result.position as string,
        shape: input.shape,
        side: input.side,
        width: range.width,
        liveActiveBinId,
        pricesUsd: prices.usd,
        groups: groups.map((group) => group.instructions),
      },
      policy,
    );
    if (!guard.ok) return { ...result, ok: false, reason: guard.reason };
    const moved = openBalanceProblem(watched, accounts, {
      usdcMint: pool.tokenYMint,
      amountX: amounts.x,
      amountY: amounts.y,
      rentLamports: rent.reduce((sum, line) => sum + BigInt(line.lamports), 0n),
    });
    if (moved) return { ...result, ok: false, reason: moved };
    return result;
  } catch (error) {
    return openFailure(
      `Plunko couldn't prepare this position: ${publicErrorMessage(error, "live data couldn't be read", "DLMM open prepare")}. Nothing was signed or sent.`,
      base,
    );
  }
}

function closeFailure(reason: string, extra: Partial<PositionClosePreparation> = {}): PositionClosePreparation {
  return {
    ok: false,
    reason,
    action: "close",
    owner: null,
    groups: [],
    valueUsd: null,
    capUsd: tradeMaxUsd(),
    preparedAt: new Date().toISOString(),
    source: null,
    pool: null,
    position: null,
    rent: [],
    ...extra,
  };
}

export type CloseInput = { owner: string; pool: string; position: string };

export async function preparePositionClose(
  input: CloseInput,
  deps: LiquidityDeps = defaultLiquidityDeps(),
): Promise<PositionClosePreparation> {
  const env = deps.env ?? process.env;
  const capUsd = tradeMaxUsd(env);
  const base = { pool: input.pool, position: input.position, owner: input.owner, capUsd };
  if (!tradeEnabled("close", env)) return closeFailure(TRADE_OFF_REASON, base);
  const pool = tradePool(input.pool);
  if (!pool) return closeFailure("Plunko closes positions only in the SOL/USDC pools it lists.", base);
  try {
    const owner = assertPublicKey(input.owner, "wallet");
    const poolKey = assertPublicKey(pool.address, "pool");
    const positionKey = assertPublicKey(input.position, "position");
    const dlmm = await deps.loadDlmm(poolKey);
    const sdk = await deps.sdk();
    const position = await dlmm.getPosition(positionKey);
    if (!position.positionData.owner.equals(owner)) {
      return closeFailure("That position belongs to a different wallet.", base);
    }
    const price = binPrice(dlmm.lbPair.activeId, pool.binStep);
    const value = valueUsd(
      BigInt(Math.floor(Number(position.positionData.totalXAmount))),
      BigInt(Math.floor(Number(position.positionData.totalYAmount))),
      price,
    );
    // Shown to the user only: a close returns the owner's own funds, so it is not capped.
    const shownValue = Number.isFinite(value) ? value : null;

    const transactions = await dlmm.removeLiquidity({
      user: owner,
      position: positionKey,
      fromBinId: position.positionData.lowerBinId,
      toBinId: position.positionData.upperBinId,
      bps: new sdk.BN(10_000),
      shouldClaimAndClose: true,
    });
    if (!transactions.length) return closeFailure("Meteora did not return a close transaction.", base);
    const accountInfo = await deps.connection.getAccountInfo(positionKey, "confirmed");
    const accounts = await poolAccounts(owner.toBase58(), pool.tokenYMint);
    const watch = watchList(accounts).map((address) => new PublicKey(address));
    const groups: TradeGroup[] = [];
    const sizes: number[] = [];
    // Each group is simulated against the chain as it is now; a later group is checked on its own.
    for (const transaction of transactions) {
      const { instructions, simulation, sizeBytes, watched } = await sizeAndSimulate(
        deps.connection,
        owner,
        transaction.instructions,
        [],
        "DLMM close simulation",
        watch,
      );
      const group: TradeGroup = { instructions: instructions.map(serializeInstruction), addressLookupTableAddresses: [], simulation, sizeBytes };
      if (!simulation.ok) return closeFailure(simulationFailureReason(simulation, SIMULATION_FAILED), { ...base, valueUsd: shownValue, groups: [...groups, group] });
      if (sizeBytes === null) return closeFailure("The close is too large to fit one transaction.", { ...base, valueUsd: shownValue });
      const moved = closeBalanceProblem(watched, accounts, { usdcMint: pool.tokenYMint });
      if (moved) return closeFailure(moved, { ...base, valueUsd: shownValue });
      groups.push(group);
      sizes.push(sizeBytes);
    }
    const result: PositionClosePreparation = {
      ok: true,
      reason: null,
      action: "close",
      owner: owner.toBase58(),
      groups,
      valueUsd: shownValue,
      capUsd,
      preparedAt: new Date().toISOString(),
      source: "Meteora DLMM SDK removeLiquidity (claim and close) + Solana RPC simulation",
      pool: pool.address,
      position: positionKey.toBase58(),
      rent: accountInfo
        ? [{ lamports: accountInfo.lamports, refundable: true, label: "Position account rent, returned to your wallet" }]
        : [],
    };
    const guard = await guardTrade(
      {
        action: "close",
        transactionBytes: sizes,
        owner: result.owner as string,
        pool: pool.address,
        position: result.position as string,
        groups: groups.map((group) => group.instructions),
      },
      serverTradePolicy(env),
    );
    if (!guard.ok) return { ...result, ok: false, reason: guard.reason };
    return result;
  } catch (error) {
    return closeFailure(
      `Plunko couldn't prepare this close: ${publicErrorMessage(error, "live data couldn't be read", "DLMM close prepare")}. Nothing was signed or sent.`,
      base,
    );
  }
}
