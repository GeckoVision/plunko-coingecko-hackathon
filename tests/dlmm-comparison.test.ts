import { describe, expect, it } from "vitest";

import { comparisonFor, type DlmmPosition } from "../server/services/dlmm";
import type { TokenAmount } from "../shared/portfolio";

const usd = (amount: string, value: string) => ({ amount, usd: value });

function position(): DlmmPosition {
  return {
    allTimeDeposits: {
      // Deposit-time USD values deliberately differ from today's prices.
      tokenX: usd("2", "300"),
      tokenY: usd("100", "100"),
      total: { usd: "400" },
    },
    allTimeWithdrawals: { total: { usd: "0" } },
    createdAt: 1_700_000_000,
  } as unknown as DlmmPosition;
}

const token = (symbol: string, priceUsd: number | null, amount: number, valueUsd: number | null): TokenAmount => ({
  mint: symbol,
  symbol,
  decimals: null,
  amount,
  priceUsd,
  valueUsd,
});

describe("DLMM comparison with simply holding", () => {
  it("values the deposited amounts at today's prices", () => {
    const result = comparisonFor(position(), token("SOL", 200, 1, 200), token("USDC", 1, 250, 250), 10);
    expect(result.holdValueUsd).toBe(2 * 200 + 100 * 1);
    expect(result.initialTokenA).toMatchObject({ amount: 2, priceUsd: 200, valueUsd: 400 });
    expect(result.initialTokenB).toMatchObject({ amount: 100, priceUsd: 1, valueUsd: 100 });
    expect(result.lpValueUsd).toBe(460);
    expect(result.differenceUsd).toBe(-40);
  });

  it("can't compare when a current price is missing", () => {
    const result = comparisonFor(position(), token("SOL", null, 1, null), token("USDC", 1, 250, 250), 10);
    expect(result.holdValueUsd).toBeNull();
    expect(result.canCompare).toBe(false);
  });
});
