import type { Protocol, SourceRef, TokenGuide } from "./kobby";

export type PositionStatus = "earning" | "edge" | "out_of_range" | "unknown";

export type TokenAmount = {
  mint: string;
  symbol: string;
  decimals: number | null;
  amount: number | null;
  priceUsd: number | null;
  valueUsd: number | null;
  logoUrl?: string | null;
};

export type FeeAmount = {
  mint: string;
  symbol: string;
  amount: number | null;
  valueUsd: number | null;
};

export type HoldingComparison = {
  canCompare: boolean;
  reason: string | null;
  basis: string | null;
  initialTokenA: TokenAmount | null;
  initialTokenB: TokenAmount | null;
  holdValueUsd: number | null;
  lpValueUsd: number | null;
  differenceUsd: number | null;
  differencePct: number | null;
  openedAt: string | number | null;
};

export type PositionRange = {
  minPrice: number | null;
  maxPrice: number | null;
  currentPrice: number | null;
  positionPct: number | null;
  isInRange: boolean | null;
  label: string;
};

export type PositionView = {
  id: string;
  protocol: Protocol;
  poolAddress: string;
  poolName: string;
  positionAddress: string;
  positionNftMint: string | null;
  positionNftAccount: string | null;
  status: PositionStatus;
  statusLabel: string;
  statusDetail: string;
  tokenA: TokenAmount;
  tokenB: TokenAmount;
  valueUsd: number | null;
  unclaimedFees: FeeAmount[];
  unclaimedFeesUsd: number | null;
  range: PositionRange;
  comparison: HoldingComparison;
  claimable: boolean;
  claimReason: string | null;
  openedAt: string | number | null;
  updatedAt: string | null;
  sources: SourceRef[];
  poolGuide: {
    pair: string;
    verdict: string;
    tone: string;
    flags: number;
    tokenA: TokenGuide | null;
    tokenB: TokenGuide | null;
  } | null;
};

export type PortfolioView = {
  wallet: string;
  positions: PositionView[];
  totalValueUsd: number | null;
  totalUnclaimedFeesUsd: number | null;
  totalComplete: boolean;
  positionCount: number;
  readAt: string;
  solPriceUsd: number | null;
  warnings: string[];
  sources: SourceRef[];
};

export type TokenCheckView = {
  mint: string;
  symbol: string;
  name: string | null;
  decimals: number | null;
  supply: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: string | null;
  extensions: string | null;
  snapshot: {
    found: boolean;
    listed: boolean | null;
    trustScore: number | null;
    top10Pct: number | null;
    lookalikeCount: number | null;
    coingeckoCoinId: string | null;
    sources: SourceRef[];
  };
  sources: SourceRef[];
  readAt: string;
};

export type SerializedAccountMeta = {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
};

export type SerializedInstruction = {
  programId: string;
  keys: SerializedAccountMeta[];
  data: string;
};

export type ClaimSimulation = {
  ok: boolean;
  logs: string[];
  error: string | null;
  unitsConsumed: number | null;
  feeLamports: number | null;
};

export type ClaimDestination = {
  mint: string;
  symbol: string;
  owner: string;
  /** The owner's canonical associated token account for this mint. */
  tokenAccount: string | null;
  tokenProgram: string | null;
  exists: boolean | null;
  /** Post minus pre balance of tokenAccount across the simulated groups; null when unreadable. */
  simulatedAmount: number | null;
};

export type ClaimGroup = {
  instructions: SerializedInstruction[];
  simulation: ClaimSimulation | null;
};

export type ClaimPreparation = {
  canClaim: boolean;
  reason: string | null;
  protocol: Protocol | null;
  poolAddress: string | null;
  positionAddress: string | null;
  owner: string | null;
  fees: FeeAmount[];
  destinations: ClaimDestination[];
  claimWarnings: string[];
  groups: ClaimGroup[];
  preparedAt: string;
  source: string | null;
};
