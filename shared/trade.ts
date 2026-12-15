import type { ClaimSimulation, SerializedInstruction } from "./portfolio";

/**
 * Shared shapes and fixed lists for the three money-moving actions (swap, open, close).
 * Pure: the server, the phone guard and the screens all import from here, so a mint or a
 * pool is written down once.
 */

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const JITOSOL_MINT = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";

export const TRADE_TOKENS = {
  USDC: { mint: USDC_MINT, decimals: 6 },
  SOL: { mint: WSOL_MINT, decimals: 9 },
  JitoSOL: { mint: JITOSOL_MINT, decimals: 9 },
} as const;
export type TradeToken = keyof typeof TRADE_TOKENS;

/** The swap pairs version 1 offers. Anything else is refused before Jupiter is asked. */
export const SWAP_PAIRS: ReadonlyArray<readonly [TradeToken, TradeToken]> = [
  ["USDC", "SOL"],
  ["USDC", "JitoSOL"],
  ["SOL", "USDC"],
];

export function isSwapPair(from: string, to: string): boolean {
  return SWAP_PAIRS.some(([a, b]) => a === from && b === to);
}

export const SWAP_SLIPPAGE_BPS = 50;
export const SWAP_MAX_ACCOUNTS = 32;

/** SOL/USDC DLMM pools Plunko will open or close positions in (token X = SOL, Y = USDC). */
export const TRADE_POOLS = [
  {
    address: "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y",
    pair: "SOL/USDC",
    binStep: 10,
    tokenXMint: WSOL_MINT,
    tokenYMint: USDC_MINT,
  },
] as const;
export type TradePool = (typeof TRADE_POOLS)[number];

/** The policy the app ships with: $50 cap, no fee, the listed pools and tokens. */
export const KOBBY_TRADE_POLICY: TradePolicy = {
  capUsd: 50,
  platformFeeBps: 0,
  feeOwner: null,
  pools: TRADE_POOLS.map((pool) => pool.address),
  mints: [USDC_MINT, WSOL_MINT, JITOSOL_MINT],
};

export function tradePool(address: string): TradePool | null {
  return TRADE_POOLS.find((pool) => pool.address === address) ?? null;
}

export const LIQUIDITY_SHAPES = ["Spot", "Curve", "BidAsk"] as const;
export type LiquidityShape = (typeof LIQUIDITY_SHAPES)[number];
export const LIQUIDITY_SIDES = ["both", "usdcOnly", "solOnly"] as const;
export type LiquiditySide = (typeof LIQUIDITY_SIDES)[number];

/** One position, one transaction: the DLMM default position length. */
export const MAX_POSITION_WIDTH = 70;

/** The SDK's StrategyType numbering (Spot 0, Curve 1, BidAsk 2): what the SDK builders take. */
export const STRATEGY_TYPE: Record<LiquidityShape, number> = { Spot: 0, Curve: 1, BidAsk: 2 };

/**
 * The byte the program reads in `add_liquidity_by_strategy2`: the on-chain StrategyType enum
 * variant index. The SDK's toStrategyParameters maps Spot/Curve/BidAsk to SpotImBalanced (6),
 * CurveImBalanced (7) and BidAskImBalanced (8). tests/trade-guard.test.ts pins this to the
 * installed IDL.
 */
export const PROGRAM_STRATEGY_TYPE: Record<LiquidityShape, number> = { Spot: 6, Curve: 7, BidAsk: 8 };

/** The most a single legacy or v0 transaction may weigh on the wire. */
export const MAX_TRANSACTION_BYTES = 1232;

/**
 * The per-transaction ceiling on money going in through the Advanced tools (swap, open a
 * position), in US dollars. A setting may lower it, never raise it. Vault deposits do not use it:
 * they are held to a TOTAL per saver (VAULT_TOTAL_DEFAULT_USD, VAULT_TOTAL_CEILING_USD).
 */
export const DEFAULT_TRADE_MAX_USD = 50;

/**
 * The most one saver may hold across both Kamino vaults while Plunko is new, in US dollars:
 * (what the wallet's shares are worth in both vaults) + (this deposit). The server reads
 * KOBBY_VAULT_TOTAL_MAX_USD (server/services/trade-config.ts vaultTotalMaxUsd); unset, empty or
 * unreadable means this default. Screens that cannot ask the server use it too.
 */
export const VAULT_TOTAL_DEFAULT_USD = 500;

/**
 * The compiled hard ceiling on that total: KOBBY_VAULT_TOTAL_MAX_USD may set any value up to it,
 * and a value above it is held at it. It is also the phone's own ceiling on ONE vault deposit
 * (lib/wallet/phone-policy.ts PHONE_VAULT_POLICY), because the phone cannot read the live total.
 */
export const VAULT_TOTAL_CEILING_USD = 10_000;

/**
 * Rent for one SPL token account (165 bytes) at today's rent rate: 2,039,280 lamports, about
 * 0.00204 SOL. A first swap or vault deposit opens one (research note 04 section 2). Closing the
 * account returns it; leaving it open does not.
 */
export const TOKEN_ACCOUNT_RENT_LAMPORTS = 2_039_280;

/** The highest fee Plunko will ever declare on a swap: 1%. */
export const MAX_FEE_BPS = 100;

/**
 * How far the price a quote or a pool implies may sit from the independent market price
 * before Plunko refuses: 2%.
 */
export const MAX_PRICE_DEVIATION_BPS = 200;

/**
 * The most bins the pool's price may move between preparing and landing an open. Matches the
 * DLMM SDK's MAX_ACTIVE_BIN_SLIPPAGE (3); tests/trade-guard.test.ts pins it.
 */
export const MAX_ACTIVE_BIN_SLIPPAGE = 3;

/**
 * Rent, in lamports, for the accounts an open creates, from the DLMM SDK's POSITION_FEE and
 * BIN_ARRAY_FEE (tests/trade-round2.test.ts pins the bin-array figure to the installed SDK).
 * The position's rent comes back on close; a new price-range (bin array) account's does not.
 */
export const POSITION_RENT_LAMPORTS = 57_406_080;
export const BIN_ARRAY_RENT_LAMPORTS = 71_437_440;
/** The most non-refundable rent one open may cost the user: 0.08 SOL (one new price-range account). */
export const MAX_NON_REFUNDABLE_RENT_LAMPORTS = 80_000_000;

/** Cents-exact comparison so 50.004 rounds to the cap but 50.01 is over it. */
export function overCap(valueUsd: number, capUsd: number): boolean {
  return Math.round(valueUsd * 100) > Math.round(capUsd * 100);
}

/**
 * What the device itself decides, never the server: the cap, the fee and where it goes, and
 * the pools and tokens Plunko may touch. The phone passes its own bundled copy to the guard;
 * nothing here may be read from a server response.
 */
export type TradePolicy = {
  capUsd: number;
  platformFeeBps: number;
  /** The wallet whose USDC account receives the fee; null when platformFeeBps is 0. */
  feeOwner: string | null;
  pools: readonly string[];
  mints: readonly string[];
};

export type BinRange = { minBinId: number; maxBinId: number; width: number };

export class TradeRangeError extends Error {}

/**
 * Where a range sits for a side, relative to the active bin:
 * - usdcOnly: every bin strictly BELOW the active bin (USDC buys SOL only as the price falls);
 * - solOnly: every bin strictly ABOVE it;
 * - both: centred on the active bin.
 */
export function rangeForSide(activeId: number, side: LiquiditySide, width: number): BinRange {
  if (!Number.isInteger(width) || width < 1 || width > MAX_POSITION_WIDTH) {
    throw new TradeRangeError(`A position covers 1 to ${MAX_POSITION_WIDTH} bins.`);
  }
  if (!Number.isInteger(activeId)) throw new TradeRangeError("The pool's active bin is not readable.");
  if (side === "usdcOnly") return { minBinId: activeId - width, maxBinId: activeId - 1, width };
  if (side === "solOnly") return { minBinId: activeId + 1, maxBinId: activeId + width, width };
  const below = Math.floor((width - 1) / 2);
  return { minBinId: activeId - below, maxBinId: activeId - below + width - 1, width };
}

/** Checks a range the caller chose against the side's rule. Throws TradeRangeError on a breach. */
export function checkRangeForSide(activeId: number, side: LiquiditySide, range: { minBinId: number; maxBinId: number }): BinRange {
  const width = range.maxBinId - range.minBinId + 1;
  if (!Number.isInteger(range.minBinId) || !Number.isInteger(range.maxBinId) || width < 1 || width > MAX_POSITION_WIDTH) {
    throw new TradeRangeError(`A position covers 1 to ${MAX_POSITION_WIDTH} bins.`);
  }
  if (side === "usdcOnly" && range.maxBinId >= activeId) {
    throw new TradeRangeError("A USDC-only position must sit entirely below the current price.");
  }
  if (side === "solOnly" && range.minBinId <= activeId) {
    throw new TradeRangeError("A SOL-only position must sit entirely above the current price.");
  }
  if (side === "both" && (range.minBinId > activeId || range.maxBinId < activeId)) {
    throw new TradeRangeError("A two-token position must include the current price.");
  }
  return { minBinId: range.minBinId, maxBinId: range.maxBinId, width };
}

/** The SDK `StrategyParameters` for a shape and a checked range. */
export function strategyParameters(shape: LiquidityShape, range: BinRange) {
  return { minBinId: range.minBinId, maxBinId: range.maxBinId, strategyType: STRATEGY_TYPE[shape] };
}

/** Price of one SOL in USDC for a bin of a SOL(9)/USDC(6) pool. */
export function binPrice(binId: number, binStep: number): number {
  return (1 + binStep / 10_000) ** binId * 10 ** (9 - 6);
}

export type TradeAction = "swap" | "open" | "close";

export type TradeGroup = {
  instructions: SerializedInstruction[];
  /**
   * Lookup tables the server compiled and simulated this message with (Jupiter routes need
   * them). The phone must compile with the same tables or the size and simulation do not apply.
   */
  addressLookupTableAddresses: string[];
  simulation: ClaimSimulation | null;
  /** Wire size of the unsigned v0 transaction compiled with those tables (signatures zeroed). */
  sizeBytes: number | null;
};

type TradeBase = {
  ok: boolean;
  reason: string | null;
  action: TradeAction;
  owner: string | null;
  groups: TradeGroup[];
  /** Value of what this transaction moves, in US dollars, as checked against the cap. */
  valueUsd: number | null;
  capUsd: number;
  preparedAt: string;
  source: string | null;
};

export type SwapQuoteSummary = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  /** The least the swap may return; the on-chain program refuses anything lower. */
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routeLabels: string[];
  /** Plunko's fee on this swap, in basis points of the USDC leg (0 = none). */
  platformFeeBps: number;
};

export type SwapPreparation = TradeBase & {
  action: "swap";
  from: TradeToken | null;
  to: TradeToken | null;
  quote: SwapQuoteSummary | null;
};

export type RentLine = { lamports: number; refundable: boolean; label: string };

export type PositionOpenPreparation = TradeBase & {
  action: "open";
  pool: string | null;
  position: string | null;
  /** Always "pda": the position address is derived from the wallet and range (no second signer). */
  positionKind: "pda" | null;
  shape: LiquidityShape | null;
  side: LiquiditySide | null;
  activeBinId: number | null;
  range: (BinRange & { minPrice: number; maxPrice: number }) | null;
  amountX: string | null;
  amountY: string | null;
  rent: RentLine[];
};

export type PositionClosePreparation = TradeBase & {
  action: "close";
  pool: string | null;
  position: string | null;
  rent: RentLine[];
};

export type TradePreparation = SwapPreparation | PositionOpenPreparation | PositionClosePreparation;
