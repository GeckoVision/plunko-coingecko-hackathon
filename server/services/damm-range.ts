/**
 * Where a DAMM v2 pool price sits inside the pool's range, compared on raw sqrt prices.
 *
 * Comparing the converted linear prices with a tolerance scaled to the span misreads
 * every full-range pool (the span is astronomically large), so the tolerance here is
 * relative to the bound itself: one part in a million of the sqrt price.
 */
export type DammRangeState = "in_range" | "at_edge" | "one_sided";

const EDGE_PARTS = 1_000_000n;

function toBigInt(value: { toString(): string } | bigint): bigint {
  return typeof value === "bigint" ? value : BigInt(value.toString());
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function dammRangeState(
  sqrtPriceRaw: { toString(): string } | bigint,
  sqrtMinRaw: { toString(): string } | bigint,
  sqrtMaxRaw: { toString(): string } | bigint,
): DammRangeState {
  const sqrtPrice = toBigInt(sqrtPriceRaw);
  const sqrtMin = toBigInt(sqrtMinRaw);
  const sqrtMax = toBigInt(sqrtMaxRaw);
  // A DAMM v2 price cannot leave the pool range; sitting on a bound means the
  // position holds only one token.
  if (sqrtPrice <= sqrtMin || sqrtPrice >= sqrtMax) return "one_sided";
  if (abs(sqrtPrice - sqrtMin) <= sqrtMin / EDGE_PARTS) return "at_edge";
  if (abs(sqrtPrice - sqrtMax) <= sqrtMax / EDGE_PARTS) return "at_edge";
  return "in_range";
}
