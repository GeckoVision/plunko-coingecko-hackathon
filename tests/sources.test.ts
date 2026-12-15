import { describe, expect, it } from "vitest";

import { dedupeSourcesByLabel } from "../lib/_core/sources";

describe("dedupeSourcesByLabel", () => {
  it("keeps one row per label with the latest read, in first-seen order", () => {
    const result = dedupeSourcesByLabel([
      { label: "Meteora API", fetchedAt: "2026-12-01T10:00:00Z", status: "live" },
      { label: "Solana RPC", fetchedAt: "2026-12-01T10:00:00Z", status: "live" },
      { label: "Meteora API", fetchedAt: "2026-12-01T11:00:00Z", status: "live" },
      { label: "Meteora API", fetchedAt: null, status: "snapshot" },
    ]);
    expect(result).toEqual([
      { label: "Meteora API", fetchedAt: "2026-12-01T11:00:00Z", status: "live" },
      { label: "Solana RPC", fetchedAt: "2026-12-01T10:00:00Z", status: "live" },
    ]);
  });
});
