import { describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

import { advanceStreak } from "../lib/state/kobby-store";

describe("advanceStreak", () => {
  const base = { streak: 3, freezeTokens: 1, lastActiveDay: "2026-12-01" };
  it("starts at 1", () => {
    expect(advanceStreak({ streak: 0, freezeTokens: 1, lastActiveDay: null }, "2026-12-01").streak).toBe(1);
  });
  it("adds one for the next day", () => {
    expect(advanceStreak(base, "2026-12-02").streak).toBe(4);
  });
  it("is unchanged on the same day", () => {
    expect(advanceStreak(base, "2026-12-01")).toEqual(base);
  });
  it("spends a freeze to bridge one missed day", () => {
    const r = advanceStreak(base, "2026-12-03");
    expect(r.streak).toBe(4);
    expect(r.freezeTokens).toBe(0);
  });
  it("resets after a longer gap", () => {
    expect(advanceStreak(base, "2026-12-06").streak).toBe(1);
  });
});
