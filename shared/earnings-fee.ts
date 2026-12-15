// Plunko's fee on earnings (founder ruling, 13 Dec 2026): Plunko keeps 10% of what the savings
// EARNED, taken only when the saver takes money out of a savings vault. Putting money in from the
// saver's own wallet is free.
//
// This is the one place the percentage lives. The server builds the fee transfer from it, the
// vault guard (server and phone) caps the transfer with it, and every line of copy prints it.
//
// The fee is charged on the earnings ATTRIBUTABLE to the part being withdrawn:
//   fee = 10% × withdrawn × (gain / position value), only when gain > 0.
// And only after a profit (founder, 15 Dec 2026): the fee is also held to 10% of what the saver
// really takes out above what they put in (profitCappedFeeAtomic), so a withdrawal that brings
// back less than was put in pays nothing.
// It fails safe: an unreadable record, a loss, or anything that does not add up is a fee of 0. It
// never reaches principal (gain is capped at the position) and rounds DOWN to USDC base units.
// Pure, no I/O.

/** Plunko's share of what the savings earned, in percent. Taken only on withdrawal. */
export const PLUNKO_EARNINGS_FEE_PCT = 10;

/** The same share in basis points, for integer math. */
export const PLUNKO_EARNINGS_FEE_BPS = BigInt(PLUNKO_EARNINGS_FEE_PCT * 100);

/** What Kamino says this saver put in and earned in the vault (USDC, read as dollars 1:1). */
export type EarningsRecord = { costBasisUsd: number; pnlUsd: number; queuedUsd: number };

export type EarningsFeeInput = {
  /** USDC (atomic) the withdrawal takes out of the vault. */
  withdrawnAtomic: bigint;
  /** USDC (atomic) the saver's whole position in the vault is worth now (shares × share price). */
  positionAtomic: bigint;
  /** Kamino's per-user record; null when it could not be read. */
  record: EarningsRecord | null;
};

export type EarningsFee = {
  /** The fee in USDC base units; 0 when nothing is charged. */
  feeAtomic: bigint;
  /** The gain the fee was computed on (whole position, atomic); null when it could not be told. */
  gainAtomic: bigint | null;
};

const NONE: EarningsFee = { feeAtomic: 0n, gainAtomic: null };

/** Dollars (a finite number) as USDC base units, rounded DOWN; null when unreadable. */
function atomicDown(usd: number): bigint | null {
  if (!Number.isFinite(usd)) return null;
  const scaled = Math.floor(usd * 1e6);
  return Number.isSafeInteger(scaled) ? BigInt(scaled) : null;
}

/**
 * The gain on the whole position: Kamino's PnL (the "Earned" figure on the Earnings tab), but
 * never more than the position minus what was put in, and never more than the position itself.
 * Money waiting in the withdrawal queue counts as part of the position (it is in Kamino's figures).
 */
export function positionGainAtomic(positionAtomic: bigint, record: EarningsRecord | null): bigint | null {
  if (!record || positionAtomic <= 0n) return null;
  const pnl = atomicDown(record.pnlUsd);
  const basis = atomicDown(record.costBasisUsd);
  const queued = atomicDown(Math.max(0, record.queuedUsd));
  if (pnl === null || basis === null || queued === null || basis < 0n) return null;
  const whole = positionAtomic + queued;
  const aboveBasis = whole - basis;
  let gain = pnl < aboveBasis ? pnl : aboveBasis;
  if (gain > whole) gain = whole;
  return gain;
}

/** Plunko's fee for one withdrawal. Unknown, a loss or a zero gain: 0. */
export function earningsFee(input: EarningsFeeInput): EarningsFee {
  const { withdrawnAtomic, positionAtomic, record } = input;
  if (withdrawnAtomic <= 0n || positionAtomic <= 0n) return NONE;
  const gain = positionGainAtomic(positionAtomic, record);
  if (gain === null) return NONE;
  if (gain <= 0n) return { feeAtomic: 0n, gainAtomic: gain };
  const queued = atomicDown(Math.max(0, record!.queuedUsd)) ?? 0n;
  const whole = positionAtomic + queued;
  // A withdrawal is never more than the position; if the reads disagree, charge nothing.
  if (withdrawnAtomic > whole) return { feeAtomic: 0n, gainAtomic: gain };
  const fee = (withdrawnAtomic * gain * PLUNKO_EARNINGS_FEE_BPS) / (whole * 10_000n);
  return { feeAtomic: fee, gainAtomic: gain };
}

/**
 * The fee only after the saver has had a profit (founder ruling, 15 Dec 2026). The record's gain
 * is what the position earned on paper; what comes out of the vault can be a little less (seen on
 * mainnet, 15 Dec 2026: about $0.001 less on each withdrawal). So the fee is held to the profit
 * the saver really takes out:
 *   realised = what came out (simulated) - the part of what was put in that this withdrawal takes
 *   fee      = the smaller of the record's fee and 10% of realised; 0 when realised is not above 0.
 * After the fee the saver always keeps more than they put in, or no fee is charged. Anything
 * unreadable is a fee of 0.
 */
export function profitCappedFeeAtomic(input: EarningsFeeInput & { feeAtomic: bigint; grossOutAtomic: bigint | null }): bigint {
  const { feeAtomic, grossOutAtomic, withdrawnAtomic, positionAtomic, record } = input;
  if (feeAtomic <= 0n || grossOutAtomic === null || grossOutAtomic <= 0n || !record) return 0n;
  if (withdrawnAtomic <= 0n || positionAtomic <= 0n) return 0n;
  const basis = atomicDown(record.costBasisUsd);
  const queued = atomicDown(Math.max(0, record.queuedUsd));
  if (basis === null || queued === null || basis < 0n) return 0n;
  const whole = positionAtomic + queued;
  if (withdrawnAtomic > whole) return 0n;
  // The part of what was put in that leaves with this withdrawal, rounded UP (in the saver's favour).
  const basisOut = (basis * withdrawnAtomic + whole - 1n) / whole;
  const realised = grossOutAtomic - basisOut;
  if (realised <= 0n) return 0n;
  const cap = (realised * PLUNKO_EARNINGS_FEE_BPS) / 10_000n;
  return feeAtomic < cap ? feeAtomic : cap;
}

/** The most a fee may be for a withdrawal that brings `grossAtomic` USDC out: 10% of it. */
export function maxEarningsFeeAtomic(grossAtomic: bigint): bigint {
  if (grossAtomic <= 0n) return 0n;
  return (grossAtomic * PLUNKO_EARNINGS_FEE_BPS) / 10_000n;
}

/** The worked example the app shows: put in, earned, Plunko keeps, the saver keeps (dollars). */
export function earningsFeeExample(earnedUsd: number): { keepsUsd: number; youKeepUsd: number } {
  const keepsUsd = Math.floor(earnedUsd * PLUNKO_EARNINGS_FEE_PCT) / 100;
  return { keepsUsd, youKeepUsd: Math.round((earnedUsd - keepsUsd) * 100) / 100 };
}
