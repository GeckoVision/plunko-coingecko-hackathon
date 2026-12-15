import { describe, expect, it } from "vitest";

import { toAtomic } from "../server/services/swap";
import {
  BUY_ACTIONS,
  BUY_ROUTES,
  DEFAULT_WIDTH,
  explorerUrl,
  formatLamports,
  formatUsdcAtomic,
  fundingCheck,
  fundingNeeds,
  lessonForShape,
  quoteLines,
  rangePrices,
  RENT_LINE,
  sendReadiness,
  SWAP_CHOICES,
  swapAmountCheck,
  toAtomicAmount,
} from "../shared/buy";
import { getLesson } from "../shared/lessons";
import { MAX_POSITION_WIDTH, SWAP_PAIRS, USDC_MINT, WSOL_MINT, type PositionOpenPreparation, type SwapPreparation } from "../shared/trade";

describe("buy actions", () => {
  it("are three cards in a fixed order, each with the three answers", () => {
    expect(BUY_ACTIONS.map((action) => action.id)).toEqual(["swap", "open", "close"]);
    expect(Object.isFrozen(BUY_ACTIONS)).toBe(true);
    for (const action of BUY_ACTIONS) {
      expect(action.whoPays.length).toBeGreaterThan(10);
      expect(action.howLose.length).toBeGreaterThan(10);
      expect(action.takeOut.length).toBeGreaterThan(10);
    }
    expect(BUY_ACTIONS.map((action) => action.route)).toEqual([BUY_ROUTES.swap, BUY_ROUTES.position, BUY_ROUTES.close]);
  });

  it("offers exactly the swap pairs the server and guard accept, in their order", () => {
    expect(SWAP_CHOICES.map((choice) => [choice.from, choice.to])).toEqual(SWAP_PAIRS.map((pair) => [...pair]));
  });
});

describe("amounts", () => {
  it("converts to base units exactly as the server does, so the guard's amount check matches", () => {
    for (const value of [0.000001, 0.1, 1, 1.23, 7.77, 19.99, 49.999999, 50]) {
      for (const decimals of [6, 9]) expect(toAtomicAmount(value, decimals)).toBe(toAtomic(value, decimals));
    }
  });

  it("caps a swap at $50, pricing SOL at the device's price", () => {
    expect(swapAmountCheck({ from: "USDC", amountUi: 50, solPriceUsd: null })).toMatchObject({ ok: true, valueUsd: 50 });
    expect(swapAmountCheck({ from: "USDC", amountUi: 50.01, solPriceUsd: null }).ok).toBe(false);
    expect(swapAmountCheck({ from: "SOL", amountUi: 0.8, solPriceUsd: 62 }).ok).toBe(true);
    expect(swapAmountCheck({ from: "SOL", amountUi: 0.9, solPriceUsd: 62 })).toMatchObject({ ok: false, reason: expect.stringMatching(/\$50/) });
    expect(swapAmountCheck({ from: "SOL", amountUi: 0.1, solPriceUsd: null }).ok).toBe(false);
    expect(swapAmountCheck({ from: "USDC", amountUi: 0, solPriceUsd: null }).ok).toBe(false);
    expect(swapAmountCheck({ from: "USDC", amountUi: Number.NaN, solPriceUsd: null }).ok).toBe(false);
  });
});

function swap(patch: Partial<SwapPreparation> = {}): SwapPreparation {
  return {
    ok: true,
    reason: null,
    action: "swap",
    owner: "o",
    groups: [{ instructions: [], addressLookupTableAddresses: [], simulation: { ok: true, logs: [], error: null, unitsConsumed: 1, feeLamports: 15_000 }, sizeBytes: 500 }],
    valueUsd: 1,
    capUsd: 50,
    preparedAt: "",
    source: null,
    from: "SOL",
    to: "USDC",
    quote: {
      inputMint: WSOL_MINT,
      outputMint: USDC_MINT,
      inAmount: "100000000",
      outAmount: "6200000",
      otherAmountThreshold: "6169000",
      slippageBps: 50,
      priceImpactPct: "0.0012",
      routeLabels: ["Meteora DLMM", "Whirlpool"],
      platformFeeBps: 0,
    },
    ...patch,
  };
}

describe("funding check", () => {
  it("adds what goes in, rent and network fees, and names the exact shortfall", () => {
    const needs = fundingNeeds(swap());
    expect(needs).toEqual({ lamports: 100_015_000n, usdcAtomic: 0n });
    const short = fundingCheck({ lamports: 100_000_000n, usdcAtomic: 0n }, needs);
    expect(short.ok).toBe(false);
    expect(short.lines).toEqual(["You need 0.000015 SOL more for this, including network fees and rent."]);
    expect(fundingCheck({ lamports: 100_015_000n, usdcAtomic: 0n }, needs).ok).toBe(true);
  });

  it("counts an open's SOL, USDC and every rent line", () => {
    const open = {
      ok: true,
      action: "open",
      groups: [{ simulation: { ok: true, feeLamports: 10_000 } }],
      amountX: "0",
      amountY: "20000000",
      rent: [
        { lamports: 57_000_000, refundable: true, label: "Position" },
        { lamports: 70_000_000, refundable: false, label: "Bin array" },
      ],
    } as unknown as PositionOpenPreparation;
    expect(fundingNeeds(open)).toEqual({ lamports: 127_010_000n, usdcAtomic: 20_000_000n });
    const check = fundingCheck({ lamports: 200_000_000n, usdcAtomic: 19_500_000n }, fundingNeeds(open));
    expect(check.lines).toEqual(["You need 0.5 USDC more for this."]);
  });

  it("formats base units without rounding", () => {
    expect(formatLamports(1n)).toBe("0.000000001 SOL");
    expect(formatLamports(57_000_000n)).toBe("0.057 SOL");
    expect(formatUsdcAtomic(1_234_567n)).toBe("1.234567 USDC");
  });
});

describe("quote and position lines", () => {
  it("shows expected out, minimum out, venues and price impact", () => {
    expect(quoteLines(swap().quote!)).toEqual({
      expectedOut: "6.2 USDC",
      minimumOut: "6.169 USDC",
      venues: "Meteora DLMM, Whirlpool",
      priceImpact: "0.12%",
    });
  });

  it("shows a range as prices and the rent sentence", () => {
    const prices = rangePrices({ minBinId: -2859, maxBinId: -2791 }, 10);
    expect(prices.min).toBeLessThan(prices.max);
    expect(prices.max).toBeCloseTo(61.4, 0);
    expect(RENT_LINE).toMatch(/about 0\.057 SOL.*returned when you close/i);
    expect(DEFAULT_WIDTH).toBeLessThanOrEqual(MAX_POSITION_WIDTH);
  });

  it("links each shape to a drop lesson that exists", () => {
    for (const shape of ["Spot", "Curve", "BidAsk"] as const) expect(getLesson(lessonForShape(shape))).not.toBeNull();
    expect(lessonForShape("BidAsk")).toBe("drop-bidask");
  });

  it("links a signature to the explorer", () => {
    expect(explorerUrl("abc")).toBe("https://solscan.io/tx/abc");
  });
});

describe("send readiness (the claim screen's rule, for trades)", () => {
  const ready = { mode: "wallet" as const, connected: "W", owner: "W", simulationsOk: true, guardOk: true, fundingOk: true, sending: false };

  it("allows sending only when native, the connected wallet is the owner, every simulation and the guard pass, and funds suffice", () => {
    expect(sendReadiness(ready)).toEqual({ canSend: true, reason: null });
    expect(sendReadiness({ ...ready, mode: "preview" })).toMatchObject({ canSend: false, reason: expect.stringMatching(/Android/) });
    expect(sendReadiness({ ...ready, connected: null }).canSend).toBe(false);
    expect(sendReadiness({ ...ready, connected: "X" })).toMatchObject({ canSend: false, reason: expect.stringMatching(/different wallet/) });
    expect(sendReadiness({ ...ready, simulationsOk: false }).canSend).toBe(false);
    expect(sendReadiness({ ...ready, guardOk: false }).canSend).toBe(false);
    expect(sendReadiness({ ...ready, fundingOk: false }).canSend).toBe(false);
    expect(sendReadiness({ ...ready, sending: true }).canSend).toBe(false);
  });
});

describe("closing", () => {
  it("offers only DLMM positions in the pools Plunko lists", async () => {
    const { closablePositions } = await import("../shared/buy");
    const { TRADE_POOLS } = await import("../shared/trade");
    const listed = { protocol: "DLMM", poolAddress: TRADE_POOLS[0].address, positionAddress: "p1" };
    const otherPool = { protocol: "DLMM", poolAddress: WSOL_MINT, positionAddress: "p2" };
    const damm = { protocol: "DAMM v2", poolAddress: TRADE_POOLS[0].address, positionAddress: "p3" };
    expect(closablePositions([listed, otherPool, damm]).map((position) => position.positionAddress)).toEqual(["p1"]);
  });

  it("routes a close to the buy close screen with the pool and position", async () => {
    const { closeHref } = await import("../shared/buy");
    expect(closeHref("pool", "pos")).toEqual({ pathname: "/buy/close", params: { pool: "pool", position: "pos" } });
  });
});
