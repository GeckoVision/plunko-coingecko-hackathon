import { describe, expect, it } from "vitest";

import { DEFAULT_TRADE_MAX_USD, MAX_FEE_BPS, overCap, tradeEnabled, tradeFee, tradeMaxUsd } from "../server/services/trade-config";

const OWNER = "GQ3t25A2YGQampJUqQzaNhxdU7GnDrA754qsqgjAES2V";

describe("trade switches", () => {
  it("is on by default for every action", () => {
    for (const action of ["swap", "open", "close"] as const) expect(tradeEnabled(action, {})).toBe(true);
  });

  it("KOBBY_TRADE turns all three off", () => {
    for (const value of ["off", "0", "false", "no", " OFF "]) {
      for (const action of ["swap", "open", "close"] as const) expect(tradeEnabled(action, { KOBBY_TRADE: value })).toBe(false);
    }
  });

  it("per-action names override KOBBY_TRADE in either direction", () => {
    const env = { KOBBY_TRADE: "off", KOBBY_TRADE_SWAP: "on" };
    expect(tradeEnabled("swap", env)).toBe(true);
    expect(tradeEnabled("open", env)).toBe(false);
    expect(tradeEnabled("close", { KOBBY_TRADE_CLOSE: "0" })).toBe(false);
    expect(tradeEnabled("open", { KOBBY_TRADE_CLOSE: "0" })).toBe(true);
  });

  it("an unreadable value switches trading off rather than guessing", () => {
    expect(tradeEnabled("swap", { KOBBY_TRADE: "maybe" })).toBe(false);
    expect(tradeEnabled("open", { KOBBY_TRADE_OPEN: "enabled?" })).toBe(false);
  });
});

describe("the cap", () => {
  it("defaults to $50 and never goes above it", () => {
    expect(tradeMaxUsd({})).toBe(DEFAULT_TRADE_MAX_USD);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "20" })).toBe(20);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "5000" })).toBe(50);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "-1" })).toBe(50);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "lots" })).toBe(50);
  });

  it("compares in cents", () => {
    expect(overCap(50.004, 50)).toBe(false);
    expect(overCap(50.01, 50)).toBe(true);
  });
});

describe("the swap fee", () => {
  it("is 0 with no account by default", () => {
    expect(tradeFee({})).toEqual({ bps: 0, owner: null });
    expect(tradeFee({ KOBBY_FEE_BPS: "0", KOBBY_FEE_OWNER: OWNER })).toEqual({ bps: 0, owner: null });
  });

  it("carries a declared rate and owner", () => {
    expect(tradeFee({ KOBBY_FEE_BPS: "20", KOBBY_FEE_OWNER: OWNER })).toEqual({ bps: 20, owner: OWNER });
  });

  it("refuses a rate with no owner, an unreadable rate, or one above 1%", () => {
    expect(() => tradeFee({ KOBBY_FEE_BPS: "20" })).toThrow(/no account/);
    expect(() => tradeFee({ KOBBY_FEE_BPS: "20", KOBBY_FEE_OWNER: "not-an-address" })).toThrow(/no account/);
    expect(() => tradeFee({ KOBBY_FEE_BPS: "2.5", KOBBY_FEE_OWNER: OWNER })).toThrow(/not readable/);
    expect(() => tradeFee({ KOBBY_FEE_BPS: String(MAX_FEE_BPS + 1), KOBBY_FEE_OWNER: OWNER })).toThrow(/not readable/);
  });
});
