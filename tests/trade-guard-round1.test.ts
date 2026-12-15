import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { describe, expect, it } from "vitest";

import { derivePositionPda } from "../lib/wallet/position-pda";
import { guardTrade, JUPITER_PROGRAM_ID, type OpenGuardInput, type SwapGuardInput } from "../lib/wallet/trade-guard";
import type { SerializedInstruction } from "../shared/portfolio";
import { JITOSOL_MINT, KOBBY_TRADE_POLICY, PROGRAM_STRATEGY_TYPE, USDC_MINT, WSOL_MINT, type TradePolicy } from "../shared/trade";
import {
  addLiquidityByStrategy2,
  ata,
  computeLimit,
  computePrice,
  fixtureGroup,
  initializePositionKeypair,
  initializePositionPda,
  loadJupiterFixture,
  POOL,
  routeArgsBytes,
  serialize,
  unwrapSol,
  withAppended,
  withRouteArgs,
  type JupiterFixture,
} from "./helpers/trade-builders";

/**
 * One failing test per round-1 review finding (lib/wallet/trade-guard.ts). Each reproduces the
 * reviewer's recipe; the guard must refuse it.
 */

// Prices the fixtures imply: 1 USDC -> 0.016255807 SOL ($61.52), 1 USDC -> 0.012365075 JitoSOL ($80.87).
const PRICES = { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 };
const POLICY: TradePolicy = KOBBY_TRADE_POLICY;

async function expectRefused(input: Parameters<typeof guardTrade>[0], fragment: RegExp, policy: TradePolicy = POLICY) {
  const result = await guardTrade(input, policy);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok) expect(result.reason).toMatch(fragment);
}

function swapInput(fixture: JupiterFixture, patch: Partial<SwapGuardInput> = {}): SwapGuardInput {
  return {
    action: "swap",
    owner: fixture.owner,
    inputMint: fixture.quote.inputMint,
    outputMint: fixture.quote.outputMint,
    inAmount: fixture.quote.inAmount,
    quotedOutAmount: fixture.quote.outAmount,
    otherAmountThreshold: fixture.quote.otherAmountThreshold,
    pricesUsd: PRICES,
    groups: [fixtureGroup(fixture)],
    transactionBytes: [700],
    ...patch,
  };
}

function routeIndex(group: SerializedInstruction[]) {
  return group.findIndex((instruction) => instruction.programId === JUPITER_PROGRAM_ID);
}

function withRoute(fixture: JupiterFixture, change: (route: SerializedInstruction) => SerializedInstruction) {
  const group = fixtureGroup(fixture);
  group[routeIndex(group)] = change(group[routeIndex(group)]);
  return [group];
}

const usdcSol = loadJupiterFixture("usdc-sol");
const solUsdc = loadJupiterFixture("sol-usdc");

describe("finding: Jupiter amounts read from the end of the data", () => {
  it("refuses the appended-tail recipe: real args say 10k USDC, 100% slippage, 2.55% fee; an honest copy is appended", async () => {
    for (const name of ["usdc-sol", "sol-usdc"]) {
      const fixture = loadJupiterFixture(name);
      const honest = routeArgsBytes({
        inAmount: BigInt(fixture.quote.inAmount),
        quotedOut: BigInt(fixture.quote.outAmount),
        slippageBps: 50,
        platformFeeBps: 0,
      });
      const groups = withRoute(fixture, (route) =>
        withAppended(withRouteArgs(route, { inAmount: 10_000_000_000n, slippageBps: 10_000, platformFeeBps: 255 }), honest),
      );
      await expectRefused(swapInput(fixture, { groups }), /longer than its arguments|different amount|slippage|fee/);
    }
  });

  it("refuses even one trailing byte after honest arguments", async () => {
    const groups = withRoute(usdcSol, (route) => withAppended(route, Buffer.from([0])));
    await expectRefused(swapInput(usdcSol, { groups }), /longer than its arguments/);
  });

  it("refuses a route step through a venue the IDL doesn't list", async () => {
    const groups = withRoute(usdcSol, (route) => {
      const data = Buffer.from(route.data, "base64");
      data[8 + 1 + 4] = 250; // first step's Swap variant tag
      return { ...route, data: data.toString("base64") };
    });
    await expectRefused(swapInput(usdcSol, { groups }), /venue Plunko doesn't know|can't read/);
  });
});

describe("finding: plain-route leg check trusts per-instruction flags", () => {
  it("refuses a plain `route` instruction outright (only shared-accounts routes are signed)", async () => {
    await expectRefused(swapInput(loadJupiterFixture("usdc-sol-route")), /shared-accounts/);
  });

  it("refuses the A4 recipe: owner flagged read-only, non-signer inside a plain route leg", async () => {
    const plain = loadJupiterFixture("usdc-sol-route");
    const jitoAta = ata(new PublicKey(plain.owner), new PublicKey(JITOSOL_MINT)).toBase58();
    const groups = withRoute(plain, (route) => ({
      ...route,
      keys: [...route.keys, { pubkey: plain.owner, isSigner: false, isWritable: false }, { pubkey: jitoAta, isSigner: false, isWritable: true }],
    }));
    await expectRefused(swapInput(plain, { groups }), /shared-accounts/);
  });
});

describe("finding: swap cap measured on the quote's own output", () => {
  it("refuses 100 SOL quoted at 49 USDC: the independent price values the input at $6,150", async () => {
    const groups = withRoute(solUsdc, (route) => withRouteArgs(route, { inAmount: 100_000_000_000n, quotedOut: 49_000_000n }));
    const input = swapInput(solUsdc, {
      groups,
      inAmount: "100000000000",
      quotedOutAmount: "49000000",
      otherAmountThreshold: "48755000",
    });
    await expectRefused(input, /more than \$50\.00/);
  });

  it("refuses a quote more than 2% away from the independent price", async () => {
    await expectRefused(swapInput(usdcSol, { pricesUsd: { ...PRICES, [WSOL_MINT]: 70 } }), /2%/);
    await expectRefused(swapInput(usdcSol, { pricesUsd: { ...PRICES, [WSOL_MINT]: 55 } }), /2%/);
  });

  it("refuses when there is no independent price for a token", async () => {
    await expectRefused(swapInput(usdcSol, { pricesUsd: { [USDC_MINT]: 1 } }), /independent price/);
  });
});

describe("finding: the guard's policy came from the caller", () => {
  it("clamps a $1e9 cap to $50", async () => {
    const groups = withRoute(usdcSol, (route) => withRouteArgs(route, { inAmount: 60_000_000n, quotedOut: 975_348_420n }));
    const input = swapInput(usdcSol, { groups, inAmount: "60000000", quotedOutAmount: "975348420", otherAmountThreshold: "970471678" });
    await expectRefused(input, /more than \$50\.00/, { ...POLICY, capUsd: 1e9 });
  });

  it("refuses a fee above the 1% ceiling even when the policy declares it", async () => {
    const feeOwner = Keypair.generate().publicKey.toBase58();
    await expectRefused(swapInput(usdcSol), /fee/, { ...POLICY, platformFeeBps: 255, feeOwner });
  });

  it("refuses a mint or a pool the policy does not list", async () => {
    await expectRefused(swapInput(usdcSol), /doesn't offer this swap/, { ...POLICY, mints: [USDC_MINT] });
    const { input } = await openSetup();
    await expectRefused(input, /pools it lists/, { ...POLICY, pools: [] });
  });
});

describe("finding: priority-fee ceiling assumed 200k CU", () => {
  it("assumes 1.4M CU when no SetComputeUnitLimit is present", async () => {
    const group = fixtureGroup(usdcSol).filter(
      (instruction) => !(instruction.programId.startsWith("ComputeBudget") && Buffer.from(instruction.data, "base64")[0] === 2),
    );
    const priced = group.map((instruction) =>
      instruction.programId.startsWith("ComputeBudget") && Buffer.from(instruction.data, "base64")[0] === 3 ? serialize(computePrice(2_500_000)) : instruction,
    );
    await expectRefused(swapInput(usdcSol, { groups: [priced] }), /priority fee above 0.0005 SOL/);
  });

  it("refuses two compute-limit or two compute-price instructions", async () => {
    const group = fixtureGroup(usdcSol);
    await expectRefused(swapInput(usdcSol, { groups: [[serialize(computePrice(1)), ...group]] }), /priority fee more than once/);
    await expectRefused(swapInput(usdcSol, { groups: [[serialize(computeLimit(200_000)), ...group]] }), /compute limit more than once/);
  });
});

describe("finding: wrap rule checked per instruction", () => {
  it("refuses four wraps that each equal the input but together exceed it", async () => {
    const owner = new PublicKey(solUsdc.owner);
    const wrap = serialize(
      SystemProgram.transfer({ fromPubkey: owner, toPubkey: ata(owner, NATIVE_MINT), lamports: Number(solUsdc.quote.inAmount) }),
    );
    const group = fixtureGroup(solUsdc);
    group.splice(routeIndex(group), 0, wrap, wrap, wrap);
    await expectRefused(swapInput(solUsdc, { groups: [group] }), /more SOL than this action needs|larger than this action needs/);
  });
});

// ------------------------------------------------------------------------------- open

const ACTIVE = -2790; // binPrice(-2790, 10) is about $61.5
const WIDTH = 69;

async function openSetup(
  patch: {
    add?: Partial<Parameters<typeof addLiquidityByStrategy2>[0]>;
    lower?: number;
    width?: number;
    side?: OpenGuardInput["side"];
    keypair?: boolean;
  } = {},
) {
  const owner = Keypair.generate().publicKey;
  const lower = patch.lower ?? ACTIVE - WIDTH;
  const width = patch.width ?? WIDTH;
  const position = patch.keypair
    ? Keypair.generate().publicKey
    : new PublicKey(await derivePositionPda(POOL.toBase58(), owner.toBase58(), lower, width));
  const init = patch.keypair ? initializePositionKeypair(owner, position, lower, width) : initializePositionPda(owner, position, lower, width);
  const group = [
    computeLimit(300_000),
    init,
    addLiquidityByStrategy2({
      owner,
      position,
      amountX: 0n,
      amountY: 20_000_000n,
      activeId: ACTIVE,
      minBinId: lower,
      maxBinId: lower + width - 1,
      strategyByte: PROGRAM_STRATEGY_TYPE.BidAsk,
      ...patch.add,
    }),
    unwrapSol(owner),
  ].map(serialize);
  const input: OpenGuardInput = {
    action: "open",
    owner: owner.toBase58(),
    pool: POOL.toBase58(),
    position: position.toBase58(),
    shape: "BidAsk",
    side: patch.side ?? "usdcOnly",
    // The width the user asked for; the guard requires the built position to match it.
    width: WIDTH,
    liveActiveBinId: ACTIVE,
    pricesUsd: PRICES,
    groups: [group],
    transactionBytes: [823],
  };
  return { owner, position, input };
}

describe("finding: open trusted max_active_bin_slippage and its own active_id", () => {
  it("still passes the honest open", async () => {
    const { input } = await openSetup();
    expect(await guardTrade(input, POLICY)).toEqual({ ok: true });
  });

  it("O1: refuses max_active_bin_slippage = i32::MAX, and anything above 3 bins", async () => {
    await expectRefused((await openSetup({ add: { maxActiveBinSlippage: 2 ** 31 - 1 } })).input, /price may move/);
    await expectRefused((await openSetup({ add: { maxActiveBinSlippage: 4 } })).input, /price may move/);
    await expectRefused((await openSetup({ add: { maxActiveBinSlippage: -1 } })).input, /price may move/);
  });

  it("refuses an instruction active_id that differs from the live bin", async () => {
    await expectRefused((await openSetup({ add: { activeId: ACTIVE + 1 } })).input, /current price than the pool shows/);
  });

  it("O2: refuses 1000 SOL solOnly priced at a fake active bin of -60000", async () => {
    const lower = -60_000 + 1;
    const { input } = await openSetup({
      side: "solOnly",
      lower,
      add: { activeId: -60_000, amountX: 1_000_000_000_000n, amountY: 0n, maxActiveBinSlippage: 2 ** 31 - 1 },
    });
    await expectRefused(input, /current price than the pool shows|price may move/);
  });

  it("values SOL with the independent price: 1 SOL solOnly is $61.50, over the cap", async () => {
    const lower = ACTIVE + 1;
    const { input } = await openSetup({ side: "solOnly", lower, add: { amountX: 1_000_000_000n, amountY: 0n } });
    await expectRefused(input, /worth more than \$50\.00/);
  });

  it("refuses when the live pool price is more than 2% from the independent price", async () => {
    const { input } = await openSetup();
    await expectRefused({ ...input, pricesUsd: { ...PRICES, [WSOL_MINT]: 70 } }, /2%/);
  });

  it("O3: refuses a two-token range that does not include the live bin", async () => {
    const { input } = await openSetup({ side: "both", add: { amountX: 1_000_000n } });
    await expectRefused(input, /include the current price/);
  });

  it("refuses bytes after add_liquidity_by_strategy2's arguments", async () => {
    await expectRefused((await openSetup({ add: { trailing: Buffer.from([1, 2, 3]) } })).input, /longer than its arguments/);
  });

  it("refuses the keypair-position fallback (the phone cannot co-sign it)", async () => {
    await expectRefused((await openSetup({ keypair: true })).input, /position is created differently|second signature|isn't your wallet/);
  });
});
