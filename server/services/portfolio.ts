import type { SourceRef } from "../../shared/kobby";
import type { PortfolioView, PositionView } from "../../shared/portfolio";
import { getDammPositions } from "./damm";
import { getDlmmPositions } from "./dlmm";
import { assertPublicKey, sourceNow } from "./solana";

/** One entry per source label, keeping the latest read time seen across positions. */
export function uniqueSources(positions: PositionView[]): SourceRef[] {
  const map = new Map<string, SourceRef>();
  for (const position of positions) {
    for (const source of position.sources) {
      const existing = map.get(source.label);
      if (!existing || (source.fetchedAt ?? "") > (existing.fetchedAt ?? "")) {
        map.set(source.label, source);
      }
    }
  }
  return Array.from(map.values());
}

export type ProtocolRead = { positions: PositionView[]; warnings: string[] };

type Sum = { total: number | null; complete: boolean };

function sumKnown(positions: PositionView[], key: "valueUsd" | "unclaimedFeesUsd"): Sum {
  let total = 0;
  let known = 0;
  for (const position of positions) {
    const value = position[key];
    if (value !== null) {
      total += value;
      known += 1;
    }
  }
  if (positions.length > 0 && known === 0) return { total: null, complete: false };
  return { total, complete: known === positions.length };
}

/**
 * A protocol that warned and returned nothing could hold any amount, so the total is
 * unknown. A partial read (some positions or values missing) gives a lower bound,
 * flagged by complete=false so the screen can say "at least".
 */
export function portfolioTotals(reads: ProtocolRead[]): {
  totalValueUsd: number | null;
  totalUnclaimedFeesUsd: number | null;
  complete: boolean;
} {
  const failed = reads.some((read) => read.warnings.length > 0 && read.positions.length === 0);
  if (failed) return { totalValueUsd: null, totalUnclaimedFeesUsd: null, complete: false };
  const positions = reads.flatMap((read) => read.positions);
  const value = sumKnown(positions, "valueUsd");
  const fees = sumKnown(positions, "unclaimedFeesUsd");
  const warned = reads.some((read) => read.warnings.length > 0);
  return {
    totalValueUsd: value.total,
    totalUnclaimedFeesUsd: fees.total,
    complete: value.complete && fees.complete && !warned,
  };
}

export async function getPortfolio(wallet: string): Promise<PortfolioView> {
  const publicKey = assertPublicKey(wallet, "wallet");
  const [dlmm, damm] = await Promise.all([
    getDlmmPositions(publicKey.toBase58()),
    getDammPositions(publicKey.toBase58()),
  ]);
  const positions = [...dlmm.positions, ...damm.positions].sort((a, b) => {
    const order = { earning: 0, edge: 1, unknown: 2, out_of_range: 3 };
    return order[a.status] - order[b.status] || (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
  });
  const totals = portfolioTotals([dlmm, damm]);
  const positionSources = uniqueSources(positions);
  return {
    wallet: publicKey.toBase58(),
    positions,
    totalValueUsd: totals.totalValueUsd,
    totalUnclaimedFeesUsd: totals.totalUnclaimedFeesUsd,
    totalComplete: totals.complete,
    positionCount: positions.length,
    readAt: new Date().toISOString(),
    solPriceUsd: damm.solPriceUsd ?? dlmm.solPriceUsd,
    warnings: [...dlmm.warnings, ...damm.warnings],
    // The positions already name every source they used; the generic per-protocol
    // labels are only listed when there is no position to carry them.
    sources:
      positionSources.length > 0
        ? positionSources
        : [
            sourceNow(
              "Meteora DLMM Data API",
              "https://docs.meteora.ag/developer-guides/dlmm/api-reference/overview",
            ),
            sourceNow(
              "Meteora cp-amm SDK + Solana mainnet RPC",
              "https://docs.meteora.ag/developer-guides/damm-v2/typescript-sdk/example",
            ),
          ],
  };
}
