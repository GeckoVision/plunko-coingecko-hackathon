import { MAX_SQRT_PRICE, MIN_SQRT_PRICE, getSqrtPriceFromPrice } from "@meteora-ag/cp-amm-sdk";
import { describe, expect, it } from "vitest";

import { dammRangeState } from "../server/services/damm-range";

describe("dammRangeState", () => {
  it("reads a full-range pool at price 140 as in range, not at the edge", () => {
    const price = getSqrtPriceFromPrice("140", 9, 6);
    expect(dammRangeState(price, MIN_SQRT_PRICE, MAX_SQRT_PRICE)).toBe("in_range");
  });

  it("reads a price a hair above the minimum as at the edge", () => {
    const min = getSqrtPriceFromPrice("69.99999999999", 9, 6);
    const max = getSqrtPriceFromPrice("200", 9, 6);
    const price = getSqrtPriceFromPrice("70.00000000004", 9, 6);
    expect(price.gt(min)).toBe(true);
    expect(dammRangeState(price, min, max)).toBe("at_edge");
  });

  it("reads a price on either bound as one-sided", () => {
    const min = getSqrtPriceFromPrice("70", 9, 6);
    const max = getSqrtPriceFromPrice("200", 9, 6);
    expect(dammRangeState(min, min, max)).toBe("one_sided");
    expect(dammRangeState(max, min, max)).toBe("one_sided");
  });

  it("reads a price near the maximum as at the edge", () => {
    const min = getSqrtPriceFromPrice("70", 9, 6);
    const max = getSqrtPriceFromPrice("200", 9, 6);
    expect(dammRangeState(max.subn(1), min, max)).toBe("at_edge");
  });
});
