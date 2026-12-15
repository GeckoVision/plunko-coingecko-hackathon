import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import {
  CpAmm,
  getAmountsForModifyForCompoundingLiquidity,
  getAmountsForModifyForConcentratedLiquidity,
  getCurrentPoint,
  getPriceFromSqrtPrice,
  getUnClaimLpFee,
  positionLiquidity,
  Rounding,
} from "@meteora-ag/cp-amm-sdk";
import type { SourceRef } from "../../shared/kobby";
import {
  POOL_BY_ADDRESS,
  formatPrice,
  poolFlags,
  poolLiquidity,
  poolVerdict,
  truncateAddress,
} from "../../shared/kobby";
import type {
  FeeAmount,
  HoldingComparison,
  PositionRange,
  PositionStatus,
  PositionView,
  TokenAmount,
} from "../../shared/portfolio";
import { cached } from "./cache";
import { depositFromOpeningTx, type CostBasis } from "./damm-basis";
import { dammRangeState, type DammRangeState } from "./damm-range";
import { assertPublicKey, getConnection, sourceNow } from "./solana";
import { publicErrorMessage } from "../_core/errors";

type DammApiToken = {
  address: string;
  symbol: string;
  name?: string;
  decimals: number;
  price?: number | null;
  logo?: string | null;
};

export type DammApiPool = {
  address: string;
  name: string;
  token_x: DammApiToken;
  token_y: DammApiToken;
  vault_x: string;
  vault_y: string;
  current_price: number;
  tvl?: number;
  volume?: Record<string, number>;
  fees?: Record<string, number>;
  pool_config?: {
    collect_fee_mode?: number;
    base_fee_pct?: number;
    pool_type?: number;
    concentrated_liquidity?: boolean;
    min_price?: number;
    max_price?: number;
  };
};

type DammPosition = Awaited<ReturnType<CpAmm["getPositionsByUser"]>>[number];

const DAMM_API = "https://damm-v2.datapi.meteora.ag";
export const MAX_DAMM_POSITIONS = 50;
const DAMM_SDK_DOCS = "https://docs.meteora.ag/developer-guides/damm-v2/typescript-sdk/example";

function finite(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function fromBaseUnits(value: { toString(): string } | null | undefined, decimals: number | null): number | null {
  if (!value || decimals === null) return null;
  const asNumber = Number(value.toString());
  if (!Number.isFinite(asNumber)) return null;
  return asNumber / Math.pow(10, decimals);
}

function tokenAmount(
  mint: string,
  symbol: string,
  decimals: number | null,
  amount: number | null,
  priceUsd: number | null,
  logoUrl?: string | null,
): TokenAmount {
  return {
    mint,
    symbol,
    decimals,
    amount,
    priceUsd,
    valueUsd: amount !== null && priceUsd !== null ? amount * priceUsd : null,
    logoUrl: logoUrl ?? null,
  };
}

function feeAmount(
  mint: string,
  symbol: string,
  amount: number | null,
  priceUsd: number | null,
): FeeAmount {
  return {
    mint,
    symbol,
    amount,
    valueUsd: amount !== null && priceUsd !== null ? amount * priceUsd : null,
  };
}

function sumKnown(values: Array<number | null>): { total: number | null; complete: boolean } {
  let total = 0;
  let complete = true;
  for (const value of values) {
    if (value === null) complete = false;
    else total += value;
  }
  return { total: values.length > 0 && complete ? total : null, complete };
}

function logPositionPct(current: number | null, min: number | null, max: number | null): number | null {
  if (current === null || min === null || max === null || min <= 0 || max <= 0 || max === min) {
    return null;
  }
  const ratio = (Math.log(current) - Math.log(min)) / (Math.log(max) - Math.log(min));
  return Math.max(0, Math.min(100, ratio * 100));
}

function statusFor(
  range: DammRangeState | null,
  hasLiquidity: boolean,
): { status: PositionStatus; label: string; detail: string } {
  if (!hasLiquidity) {
    return {
      status: "unknown",
      label: "Can't tell",
      detail: "This position has no readable unlocked liquidity, so Plunko can't say whether it is earning.",
    };
  }
  if (range === null) {
    return {
      status: "unknown",
      label: "Can't tell if it's earning",
      detail: "The live pool price or range is missing. Plunko won't guess.",
    };
  }
  if (range === "one_sided") {
    return {
      status: "out_of_range",
      label: "Holding one token",
      detail:
        "The price is at the end of this pool's range. A DAMM v2 price cannot move past the pool range; at the bound the position holds one token and only earns on swaps that move the price back in.",
    };
  }
  if (range === "at_edge") {
    return {
      status: "edge",
      label: "At the edge of its range",
      detail:
        "The price is next to the end of this pool's range. A DAMM v2 price cannot move past the pool range; at the bound the position holds one token and only earns on swaps that move the price back in.",
    };
  }
  return {
    status: "earning",
    label: "Earning fees right now",
    detail: "Swaps are happening inside this position's range, so it can earn a share of trading fees.",
  };
}

export async function fetchDammPool(address: string): Promise<DammApiPool | null> {
  return cached(`damm:pool:${address}`, 30_000, async () => {
    try {
      const response = await fetch(`${DAMM_API}/pools/${address}`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return null;
      return (await response.json()) as DammApiPool;
    } catch {
      return null;
    }
  });
}

async function readFirstDeposit(
  connection: Connection,
  positionAddress: string,
  pool: DammApiPool,
): Promise<{ basis: CostBasis | null; reason: string | null }> {
  try {
    const signatures = await connection.getSignaturesForAddress(
      new PublicKey(positionAddress),
      { limit: 2 },
      "confirmed",
    );
    if (signatures.length === 0) {
      return { basis: null, reason: "We couldn't find the transaction that opened this position." };
    }
    if (signatures.length > 1) {
      return {
        basis: null,
        reason:
          "This position has changed since it opened. Plunko can't rebuild a complete cost basis from one snapshot, so it won't guess.",
      };
    }
    const signature = signatures[0];
    if (signature.err) {
      return { basis: null, reason: "The position's opening transaction failed, so there is no cost basis to compare." };
    }
    const tx = await connection.getParsedTransaction(signature.signature, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });
    if (!tx?.meta) {
      return { basis: null, reason: "Solana didn't return the opening transaction details." };
    }
    return depositFromOpeningTx(tx, pool, signature.signature, signature.blockTime ?? null);
  } catch (error) {
    return {
      basis: null,
      reason: `We couldn't read the opening deposit: ${publicErrorMessage(error, "Solana didn't answer", "DAMM v2 opening deposit")}.`,
    };
  }
}

function buildComparison(
  basis: CostBasis | null,
  reason: string | null,
  tokenA: TokenAmount,
  tokenB: TokenAmount,
  unclaimedFeesUsd: number | null,
): HoldingComparison {
  if (!basis) {
    return {
      canCompare: false,
      reason: reason ?? "There isn't enough deposit history to compare this position with simply holding.",
      basis: null,
      initialTokenA: null,
      initialTokenB: null,
      holdValueUsd: null,
      lpValueUsd: null,
      differenceUsd: null,
      differencePct: null,
      openedAt: null,
    };
  }
  const initialA = tokenAmount(
    tokenA.mint,
    tokenA.symbol,
    tokenA.decimals,
    basis.tokenAAmount,
    tokenA.priceUsd,
  );
  const initialB = tokenAmount(
    tokenB.mint,
    tokenB.symbol,
    tokenB.decimals,
    basis.tokenBAmount,
    tokenB.priceUsd,
  );
  const holdValue =
    initialA.valueUsd !== null && initialB.valueUsd !== null
      ? initialA.valueUsd + initialB.valueUsd
      : null;
  const lpValue =
    tokenA.valueUsd !== null && tokenB.valueUsd !== null && unclaimedFeesUsd !== null
      ? tokenA.valueUsd + tokenB.valueUsd + unclaimedFeesUsd
      : null;
  const difference = holdValue !== null && lpValue !== null ? lpValue - holdValue : null;
  return {
    canCompare: holdValue !== null && lpValue !== null && holdValue > 0,
    reason:
      holdValue === null || lpValue === null
        ? "A current token price is missing, so Plunko can't value the comparison."
        : null,
    basis:
      "The opening deposit, valued at today's prices. LP value includes current holdings and unclaimed fees. It ignores gas and taxes.",
    initialTokenA: initialA,
    initialTokenB: initialB,
    holdValueUsd: holdValue,
    lpValueUsd: lpValue,
    differenceUsd: difference,
    differencePct:
      difference !== null && holdValue !== null && holdValue > 0
        ? (difference / holdValue) * 100
        : null,
    openedAt: basis.blockTime,
  };
}

function sourcesFor(poolApi: DammApiPool | null, withHistory: boolean): SourceRef[] {
  const now = new Date().toISOString();
  return [
    sourceNow(
      "Meteora DAMM v2 Data API (pool, token prices)",
      "https://docs.meteora.ag/developer-guides/damm-v2/api-reference/overview",
      now,
    ),
    sourceNow("Meteora cp-amm SDK (position, liquidity, fees)", DAMM_SDK_DOCS, now),
    sourceNow("Solana mainnet RPC (position accounts, current point)", "https://solana.com", now),
    ...(withHistory
      ? [sourceNow("Solana transaction history (opening deposit)", "https://solana.com", now)]
      : []),
  ];
}

async function loadPosition(
  connection: Connection,
  cp: CpAmm,
  position: DammPosition,
  poolApi: DammApiPool | null,
): Promise<PositionView> {
  const positionState = position.positionState;
  const poolState = await cp.fetchPoolState(positionState.pool);
  const liquidity = positionLiquidity(positionState);
  const hasLiquidity = liquidity.gtn(0);
  const poolAddress = positionState.pool.toBase58();

  const decimalsA = poolApi?.token_x.decimals ?? null;
  const decimalsB = poolApi?.token_y.decimals ?? null;
  const symbolA = poolApi?.token_x.symbol ?? truncateAddress(poolState.tokenAMint.toBase58(), 3);
  const symbolB = poolApi?.token_y.symbol ?? truncateAddress(poolState.tokenBMint.toBase58(), 3);
  const priceA = finite(poolApi?.token_x.price);
  const priceB = finite(poolApi?.token_y.price);

  let amountA: number | null = null;
  let amountB: number | null = null;
  try {
    const amounts =
      poolState.poolType === 1
        ? getAmountsForModifyForCompoundingLiquidity(
            poolState.tokenAAmount,
            poolState.tokenBAmount,
            poolState.liquidity,
            liquidity,
            Rounding.Down,
          )
        : getAmountsForModifyForConcentratedLiquidity(
            poolState.sqrtPrice,
            poolState.sqrtMinPrice,
            poolState.sqrtMaxPrice,
            liquidity,
            Rounding.Down,
          );
    amountA = fromBaseUnits(amounts[0], decimalsA);
    amountB = fromBaseUnits(amounts[1], decimalsB);
  } catch {
    amountA = null;
    amountB = null;
  }

  let feeABase: { toString(): string } | null = null;
  let feeBBase: { toString(): string } | null = null;
  try {
    const currentPoint = await getCurrentPoint(connection, poolState.activationType);
    const fees = getUnClaimLpFee(poolState, positionState, currentPoint);
    feeABase = fees.feeTokenA;
    feeBBase = fees.feeTokenB;
  } catch {
    feeABase = null;
    feeBBase = null;
  }

  const feeAAmount = fromBaseUnits(feeABase, decimalsA);
  const feeBAmount = fromBaseUnits(feeBBase, decimalsB);
  const fees = [
    feeAmount(poolState.tokenAMint.toBase58(), symbolA, feeAAmount, priceA),
    feeAmount(poolState.tokenBMint.toBase58(), symbolB, feeBAmount, priceB),
  ];
  const feeValues = sumKnown(fees.map((fee) => fee.valueUsd));
  const tokenA = tokenAmount(
    poolState.tokenAMint.toBase58(),
    symbolA,
    decimalsA,
    amountA,
    priceA,
    poolApi?.token_x.logo,
  );
  const tokenB = tokenAmount(
    poolState.tokenBMint.toBase58(),
    symbolB,
    decimalsB,
    amountB,
    priceB,
    poolApi?.token_y.logo,
  );
  const value = sumKnown([tokenA.valueUsd, tokenB.valueUsd]);

  const minPrice =
    decimalsA !== null && decimalsB !== null
      ? finite(getPriceFromSqrtPrice(poolState.sqrtMinPrice, decimalsA, decimalsB))
      : null;
  const maxPrice =
    decimalsA !== null && decimalsB !== null
      ? finite(getPriceFromSqrtPrice(poolState.sqrtMaxPrice, decimalsA, decimalsB))
      : null;
  const currentPrice =
    decimalsA !== null && decimalsB !== null
      ? finite(getPriceFromSqrtPrice(poolState.sqrtPrice, decimalsA, decimalsB))
      : finite(poolApi?.current_price);

  // Judge the range on the pool's own sqrt prices, not the converted floats; this
  // needs no token decimals, so it works even when the display prices can't be read.
  const rangeState = dammRangeState(poolState.sqrtPrice, poolState.sqrtMinPrice, poolState.sqrtMaxPrice);
  const inRange = rangeState !== "one_sided";
  const status = statusFor(rangeState, hasLiquidity);
  const range: PositionRange = {
    minPrice,
    maxPrice,
    currentPrice,
    positionPct: logPositionPct(currentPrice, minPrice, maxPrice),
    isInRange: inRange,
    label:
      currentPrice !== null && minPrice !== null && maxPrice !== null
        ? `Range ${formatPrice(minPrice)} – ${formatPrice(maxPrice)}`
        : "Range can't tell",
  };

  const guide = POOL_BY_ADDRESS.get(poolAddress);
  const verdict = guide ? poolVerdict(guide) : null;
  const guideFlags = guide ? poolFlags(guide) : [];
  const poolName = poolApi?.name ?? guide?.pair ?? `${symbolA} / ${symbolB}`;

  let basis: CostBasis | null = null;
  let basisReason: string | null = null;
  if (poolApi) {
    const result = await readFirstDeposit(connection, position.position.toBase58(), poolApi);
    basis = result.basis;
    basisReason = result.reason;
  } else {
    basisReason = "The pool's token details are missing, so Plunko can't rebuild the opening deposit.";
  }
  const comparison = buildComparison(
    basis,
    basisReason,
    tokenA,
    tokenB,
    feeValues.total,
  );

  const claimReason =
    feeValues.total === null
      ? "We couldn't read every fee balance. Plunko won't prepare a claim it can't explain."
      : feeValues.total <= 0
        ? "No fees are waiting to be claimed right now. They build up as swaps happen."
        : null;

  return {
    id: `DAMM v2~${poolAddress}~${position.position.toBase58()}`,
    protocol: "DAMM v2",
    poolAddress,
    poolName,
    positionAddress: position.position.toBase58(),
    positionNftMint: positionState.nftMint.toBase58(),
    positionNftAccount: null,
    status: status.status,
    statusLabel: status.label,
    statusDetail: status.detail,
    tokenA,
    tokenB,
    valueUsd: value.total,
    unclaimedFees: fees,
    unclaimedFeesUsd: feeValues.total,
    range,
    comparison,
    claimable: feeValues.total !== null && feeValues.total > 0,
    claimReason,
    openedAt: basis?.blockTime ?? null,
    updatedAt: new Date().toISOString(),
    sources: sourcesFor(poolApi, Boolean(basis)),
    poolGuide: guide && verdict
      ? {
          pair: guide.pair,
          verdict: verdict.label,
          tone: verdict.tone,
          flags: guideFlags.filter((flag) => flag.tone === "watch" || flag.tone === "unknown").length,
          tokenA: guide.tokenA,
          tokenB: guide.tokenB,
        }
      : null,
  };
}

export async function getDammPositions(wallet: string): Promise<{
  positions: PositionView[];
  warnings: string[];
  solPriceUsd: number | null;
}> {
  const owner = assertPublicKey(wallet, "wallet");
  const connection = getConnection();
  const cp = new CpAmm(connection);
  const warnings: string[] = [];
  let raw: DammPosition[] = [];
  try {
    raw = await cp.getPositionsByUser(owner);
  } catch (error) {
    warnings.push(
      `DAMM v2 positions couldn't be read: ${publicErrorMessage(error, "Solana didn't answer", "DAMM v2 positions")}.`,
    );
    return { positions: [], warnings, solPriceUsd: null };
  }

  // Each position costs several RPC reads; a wallet with hundreds would stall the request and
  // spend the RPC budget. Read the first batch and say so, never truncate silently.
  if (raw.length > MAX_DAMM_POSITIONS) {
    warnings.push(
      `This wallet has ${raw.length} DAMM v2 positions. Plunko reads the first ${MAX_DAMM_POSITIONS}, so some positions are missing here.`,
    );
    raw = raw.slice(0, MAX_DAMM_POSITIONS);
  }

  const poolAddresses = Array.from(new Set(raw.map((position) => position.positionState.pool.toBase58())));
  const poolApis = new Map<string, DammApiPool | null>();
  await Promise.all(
    poolAddresses.map(async (address) => {
      poolApis.set(address, await fetchDammPool(address));
    }),
  );

  const positions: PositionView[] = [];
  for (const position of raw) {
    const poolAddress = position.positionState.pool.toBase58();
    try {
      positions.push(await loadPosition(connection, cp, position, poolApis.get(poolAddress) ?? null));
    } catch (error) {
      warnings.push(
        `One DAMM v2 position couldn't be read: ${publicErrorMessage(error, "the data was incomplete", "DAMM v2 position")}.`,
      );
    }
  }

  const solPrice = Array.from(poolApis.values())
    .map((pool) => (pool?.token_x.symbol === "SOL" ? finite(pool.token_x.price) : pool?.token_y.symbol === "SOL" ? finite(pool.token_y.price) : null))
    .find((value) => value !== null) ?? null;

  return { positions, warnings, solPriceUsd: solPrice };
}

export async function getDammPosition(
  wallet: string,
  positionAddress: string,
): Promise<PositionView | null> {
  const result = await getDammPositions(wallet);
  return result.positions.find((position) => position.positionAddress === positionAddress) ?? null;
}

// The API's tvl is the pool's listed liquidity; pass it through the same plausibility check the
// screens use, so an implausible figure leaves the server as null rather than as a fact.
export function serializeDammPool(pool: DammApiPool | null): DammApiPool | null {
  if (!pool) return null;
  const tvl = poolLiquidity({
    liquidityUsd: finite(pool.tvl),
    volume24hUsd: finite(pool.volume?.["24h"]),
  }).value;
  return { ...pool, tvl: tvl ?? undefined };
}
