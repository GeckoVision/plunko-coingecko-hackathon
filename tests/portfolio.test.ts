import { describe, expect, it } from "vitest";

import { portfolioTotals, uniqueSources } from "../server/services/portfolio";
import type { PositionView } from "../shared/portfolio";

function view(valueUsd: number | null, unclaimedFeesUsd: number | null, sources: PositionView["sources"] = []) {
  return { valueUsd, unclaimedFeesUsd, sources } as PositionView;
}

describe("portfolio totals", () => {
  it("is null, not zero, when a protocol read failed and returned nothing", () => {
    const totals = portfolioTotals([
      { positions: [], warnings: ["DLMM positions couldn't be read: 500"] },
      { positions: [], warnings: [] },
    ]);
    expect(totals).toEqual({ totalValueUsd: null, totalUnclaimedFeesUsd: null, complete: false });
  });

  it("is null when one protocol failed even if the other read fine", () => {
    const totals = portfolioTotals([
      { positions: [], warnings: ["DAMM v2 positions couldn't be read"] },
      { positions: [view(100, 2)], warnings: [] },
    ]);
    expect(totals.totalValueUsd).toBeNull();
    expect(totals.totalUnclaimedFeesUsd).toBeNull();
  });

  it("is a lower bound when a read was partial", () => {
    const totals = portfolioTotals([
      { positions: [view(100, 2), view(null, 1)], warnings: ["One DLMM position couldn't be read."] },
      { positions: [view(50, 3)], warnings: [] },
    ]);
    expect(totals).toEqual({ totalValueUsd: 150, totalUnclaimedFeesUsd: 6, complete: false });
  });

  it("is zero and complete for an empty wallet that read cleanly", () => {
    expect(portfolioTotals([{ positions: [], warnings: [] }, { positions: [], warnings: [] }])).toEqual({
      totalValueUsd: 0,
      totalUnclaimedFeesUsd: 0,
      complete: true,
    });
  });
});

describe("portfolio sources", () => {
  it("lists each source once with its latest read time", () => {
    const sources = uniqueSources([
      view(1, 1, [{ label: "Meteora DLMM Data API", fetchedAt: "2026-12-05T00:00:01.000Z" }]),
      view(1, 1, [{ label: "Meteora DLMM Data API", fetchedAt: "2026-12-05T00:00:03.000Z" }]),
      view(1, 1, [{ label: "Meteora DLMM Data API", fetchedAt: "2026-12-05T00:00:02.000Z" }]),
    ]);
    expect(sources).toEqual([{ label: "Meteora DLMM Data API", fetchedAt: "2026-12-05T00:00:03.000Z" }]);
  });
});
