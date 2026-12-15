import type { SourceRef } from "../../shared/kobby";
import { POOL_BY_ADDRESS, formatPrice, poolFlags, poolVerdict, truncateAddress } from "../../shared/kobby";
import type {
  FeeAmount,
  HoldingComparison,
  PositionRange,
  PositionStatus,
  PositionView,
  TokenAmount,
} from "../../shared/portfolio";
import { cached } from "./cache";
import { assertPublicKey, sourceNow } from "./solana";
import { publicErrorMessage } from "../_core/errors";

const DLMM_API = "https://dlmm.datapi.meteora.ag";
const DLMM_DOCS = "https://docs.meteora.ag/developer-guides/dlmm/api-reference/overview";

type DlmmPoolGroup = {
  poolAddress: string;
  binStep: number;
  baseFee: number;
  collectFeeMode: number;
  tokenXMint: string;
  tokenYMint: string;
  tokenXIcon: string | null;
  tokenYIcon: string | null;
  tokenX: string;
  tokenY: string;
  balances: string;
  unclaimedFees: string;
  feePerTvl24h: string;
  pnl: string;
  totalDeposit: string;
  openPositionCount: number;
  listPositions: string[];
  outOfRange: boolean;
  positionsOutOfRange: string[];
  poolPrice: number;
  poolStateUpdatedAtBlockTime: number;
  updatedAt: number;
};

type DlmmPortfolio = {
  totalPositions: number;
  total: {
    balances: string;
    unclaimedFees: string;
    pnl: string;
    pnlPctChange: string;
  };
  solPrice: string;
  pools: DlmmPoolGroup[];
};

export type DlmmPosition = {
  positionAddress: string;
  minPrice: string;
  maxPrice: string;
  lowerBinId: number;
  upperBinId: number;
  poolActiveBinId: number;
  isOutOfRange: boolean;
  poolActivePrice: string;
  feePerTvl24h: string;
  isClosed: boolean;
  createdAt: number;
  closedAt: number | null;
  updatedAt: number;
  pnlUsd: string;
  pnlPctChange: string;
  allTimeDeposits: {
    tokenX: { amount: string; usd: string };
    tokenY: { amount: string; usd: string };
    total: { usd: string };
  };
  allTimeWithdrawals: {
    total: { usd: string };
  };
  allTimeFees: {
    tokenX: { amount: string; usd: string };
    tokenY: { amount: string; usd: string };
    total: { usd: string };
  };
  unrealizedPnl: {
    balances: number;
    balanceTokenX: { amount: string; usd: string };
    balanceTokenY: { amount: string; usd: string };
    unclaimedFeeTokenX: { amount: string; usd: string };
    unclaimedFeeTokenY: { amount: string; usd: string };
    unclaimedRewardTokenX: { amount: string; usd: string };
    unclaimedRewardTokenY: { amount: string; usd: string };
  };
};

type DlmmPositionResponse = {
  tokenX: string;
  tokenY: string;
  totalCount: number;
  positions: DlmmPosition[];
  tokenXPrice: string;
  tokenYPrice: string;
  solPrice: string;
};

function numberOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    throw new Error(`Meteora returned ${response.status}.`);
  }
  return (await response.json()) as T;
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

function positionStatus(position: DlmmPosition): {
  status: PositionStatus;
  label: string;
  detail: string;
} {
  if (position.isOutOfRange === null || position.isOutOfRange === undefined) {
    return {
      status: "unknown",
      label: "Can't tell if it's earning",
      detail: "Meteora didn't return a usable in-range flag for this position, so Plunko won't guess.",
    };
  }
  if (position.isOutOfRange) {
    return {
      status: "out_of_range",
      label: "Out of range",
      detail:
        "The price is outside this position's bin range, so it is not earning trading fees right now. It holds mostly one token.",
    };
  }
  return {
    status: "earning",
    label: "Earning fees right now",
    detail: "The pool price is inside this position's range, so it can earn a share of trading fees.",
  };
}

function rangeFor(position: DlmmPosition): PositionRange {
  const min = numberOrNull(position.minPrice);
  const max = numberOrNull(position.maxPrice);
  const current = numberOrNull(position.poolActivePrice);
  let pct: number | null = null;
  if (current !== null && min !== null && max !== null && min > 0 && max > 0 && max !== min) {
    pct = ((Math.log(current) - Math.log(min)) / (Math.log(max) - Math.log(min))) * 100;
    pct = Math.max(0, Math.min(100, pct));
  }
  return {
    minPrice: min,
    maxPrice: max,
    currentPrice: current,
    positionPct: pct,
    isInRange: position.isOutOfRange === null || position.isOutOfRange === undefined
      ? null
      : !position.isOutOfRange,
    label:
      min !== null && max !== null
        ? `Range ${formatPrice(min)} – ${formatPrice(max)}`
        : "Range can't tell",
  };
}

export function comparisonFor(
  position: DlmmPosition,
  tokenA: TokenAmount,
  tokenB: TokenAmount,
  unclaimedFeesUsd: number | null,
): HoldingComparison {
  const withdrawn = numberOrNull(position.allTimeWithdrawals.total.usd);
  if (withdrawn === null || withdrawn > 0) {
    return {
      canCompare: false,
      reason:
        withdrawn === null
          ? "Plunko couldn't read this position's withdrawals, so it can't build a fair 'just holding' comparison."
          : "Money has already been taken out of this position. Plunko can't rebuild a fair 'just holding' comparison from the current snapshot.",
      basis: null,
      initialTokenA: null,
      initialTokenB: null,
      holdValueUsd: null,
      lpValueUsd: null,
      differenceUsd: null,
      differencePct: null,
      openedAt: position.createdAt,
    };
  }
  const initialAAmount = numberOrNull(position.allTimeDeposits.tokenX.amount);
  const initialBAmount = numberOrNull(position.allTimeDeposits.tokenY.amount);
  // Value the deposited amounts at today's prices. The API's usd fields are
  // deposit-time values; mixing them with a current price compares two moments.
  const valueAtToday = (amount: number | null, price: number | null) =>
    amount !== null && price !== null ? amount * price : null;
  const initialAValue = valueAtToday(initialAAmount, tokenA.priceUsd);
  const initialBValue = valueAtToday(initialBAmount, tokenB.priceUsd);
  const holdValue =
    initialAValue !== null && initialBValue !== null ? initialAValue + initialBValue : null;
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
      "Meteora's all-time deposit for this position, valued at today's prices. LP value includes current holdings and unclaimed trading fees. It ignores gas, taxes, and fees already claimed.",
    initialTokenA: {
      ...tokenA,
      amount: initialAAmount,
      valueUsd: initialAValue,
    },
    initialTokenB: {
      ...tokenB,
      amount: initialBAmount,
      valueUsd: initialBValue,
    },
    holdValueUsd: holdValue,
    lpValueUsd: lpValue,
    differenceUsd: difference,
    differencePct:
      difference !== null && holdValue !== null && holdValue > 0
        ? (difference / holdValue) * 100
        : null,
    openedAt: position.createdAt,
  };
}

function sourcesFor(): SourceRef[] {
  const now = new Date().toISOString();
  return [
    sourceNow("Meteora DLMM Data API (portfolio + position PnL)", DLMM_DOCS, now),
    // Meteora's own API answers these prices, so only Meteora is credited for them.
    sourceNow("Token prices via Meteora DLMM Data API", DLMM_DOCS, now),
  ];
}

function buildPosition(
  group: DlmmPoolGroup,
  position: DlmmPosition,
  response: DlmmPositionResponse,
): PositionView {
  const priceX = numberOrNull(response.tokenXPrice);
  const priceY = numberOrNull(response.tokenYPrice);
  const tokenA: TokenAmount = {
    mint: group.tokenXMint,
    symbol: group.tokenX,
    decimals: null,
    amount: numberOrNull(position.unrealizedPnl.balanceTokenX.amount),
    priceUsd: priceX,
    valueUsd: numberOrNull(position.unrealizedPnl.balanceTokenX.usd),
    logoUrl: group.tokenXIcon,
  };
  const tokenB: TokenAmount = {
    mint: group.tokenYMint,
    symbol: group.tokenY,
    decimals: null,
    amount: numberOrNull(position.unrealizedPnl.balanceTokenY.amount),
    priceUsd: priceY,
    valueUsd: numberOrNull(position.unrealizedPnl.balanceTokenY.usd),
    logoUrl: group.tokenYIcon,
  };
  const fees: FeeAmount[] = [
    {
      mint: group.tokenXMint,
      symbol: group.tokenX,
      amount: numberOrNull(position.unrealizedPnl.unclaimedFeeTokenX.amount),
      valueUsd: numberOrNull(position.unrealizedPnl.unclaimedFeeTokenX.usd),
    },
    {
      mint: group.tokenYMint,
      symbol: group.tokenY,
      amount: numberOrNull(position.unrealizedPnl.unclaimedFeeTokenY.amount),
      valueUsd: numberOrNull(position.unrealizedPnl.unclaimedFeeTokenY.usd),
    },
  ];
  const feeValues = sumKnown(fees.map((fee) => fee.valueUsd));
  const value = sumKnown([tokenA.valueUsd, tokenB.valueUsd]);
  const status = positionStatus(position);
  const guide = POOL_BY_ADDRESS.get(group.poolAddress);
  const verdict = guide ? poolVerdict(guide) : null;
  const flags = guide ? poolFlags(guide) : [];
  const updatedAt =
    position.updatedAt || group.poolStateUpdatedAtBlockTime
      ? new Date((position.updatedAt || group.poolStateUpdatedAtBlockTime) * 1000).toISOString()
      : new Date().toISOString();
  return {
    id: `DLMM~${group.poolAddress}~${position.positionAddress}`,
    protocol: "DLMM",
    poolAddress: group.poolAddress,
    poolName: guide?.pair ?? `${group.tokenX} / ${group.tokenY}`,
    positionAddress: position.positionAddress,
    positionNftMint: null,
    positionNftAccount: null,
    status: status.status,
    statusLabel: status.label,
    statusDetail: status.detail,
    tokenA,
    tokenB,
    valueUsd: value.total,
    unclaimedFees: fees,
    unclaimedFeesUsd: feeValues.total,
    range: rangeFor(position),
    comparison: comparisonFor(position, tokenA, tokenB, feeValues.total),
    claimable: feeValues.total !== null && feeValues.total > 0,
    claimReason:
      feeValues.total === null
        ? "We couldn't read every fee balance. Plunko won't prepare a claim it can't explain."
        : feeValues.total <= 0
          ? "No fees are waiting to be claimed right now. They build up as swaps happen."
          : null,
    openedAt: position.createdAt,
    updatedAt,
    sources: sourcesFor(),
    poolGuide: guide && verdict
      ? {
          pair: guide.pair,
          verdict: verdict.label,
          tone: verdict.tone,
          flags: flags.filter((flag) => flag.tone === "watch" || flag.tone === "unknown").length,
          tokenA: guide.tokenA,
          tokenB: guide.tokenB,
        }
      : null,
  };
}

async function readPositionResponse(
  group: DlmmPoolGroup,
  wallet: string,
): Promise<DlmmPositionResponse | null> {
  try {
    return await fetchJson<DlmmPositionResponse>(
      `${DLMM_API}/positions/${group.poolAddress}/pnl?user=${wallet}&status=open&page=1&page_size=50`,
    );
  } catch {
    return null;
  }
}

export async function getDlmmPositions(wallet: string): Promise<{
  positions: PositionView[];
  warnings: string[];
  solPriceUsd: number | null;
}> {
  assertPublicKey(wallet, "wallet");
  let portfolio: DlmmPortfolio;
  try {
    portfolio = await cached(`dlmm:portfolio:${wallet}`, 20_000, () =>
      fetchJson<DlmmPortfolio>(`${DLMM_API}/portfolio/open?user=${wallet}&page=1&page_size=50`),
    );
  } catch (error) {
    return {
      positions: [],
      warnings: [
        `DLMM positions couldn't be read: ${publicErrorMessage(error, "Meteora didn't answer", "DLMM portfolio")}.`,
      ],
      solPriceUsd: null,
    };
  }

  if (!portfolio.pools?.length) {
    return { positions: [], warnings: [], solPriceUsd: numberOrNull(portfolio.solPrice) };
  }

  const responses = await Promise.all(
    portfolio.pools.map(async (group) => ({
      group,
      response: await readPositionResponse(group, wallet),
    })),
  );

  const positions: PositionView[] = [];
  const warnings: string[] = [];
  if ((portfolio.pools?.length ?? 0) >= 50) {
    warnings.push(
      "Plunko reads up to 50 DLMM pools in one pass. This wallet has at least that many, so some positions may be missing.",
    );
  }
  for (const { group, response } of responses) {
    if (!response?.positions?.length) {
      warnings.push(`One DLMM position in ${group.tokenX}/${group.tokenY} couldn't be read.`);
      continue;
    }
    if (response.positions.length >= 50) {
      warnings.push(
        `Plunko reads up to 50 positions for ${group.tokenX}/${group.tokenY}; there may be more.`,
      );
    }
    for (const position of response.positions) {
      try {
        positions.push(buildPosition(group, position, response));
      } catch (error) {
        warnings.push(
          `One DLMM position in ${group.tokenX}/${group.tokenY} couldn't be read: ${publicErrorMessage(error, "the data was incomplete", "DLMM position")}.`,
        );
      }
    }
  }
  return {
    positions,
    warnings,
    solPriceUsd: numberOrNull(portfolio.solPrice),
  };
}

export async function getDlmmPosition(
  wallet: string,
  positionAddress: string,
): Promise<PositionView | null> {
  const result = await getDlmmPositions(wallet);
  return result.positions.find((position) => position.positionAddress === positionAddress) ?? null;
}
