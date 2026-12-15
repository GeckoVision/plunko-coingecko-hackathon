import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { DLMM_PROGRAM_ID } from "../lib/wallet/claim-guard";
import { decodeJupiterRouteArgs } from "../lib/wallet/jupiter-route";
import { JUPITER_ROUTE_TYPES } from "../lib/wallet/jupiter-route-types";
import { derivePositionPda, LB_PAIR_ACTIVE_ID_OFFSET, LB_PAIR_DISCRIMINATOR, lbPairActiveId } from "../lib/wallet/position-pda";
import {
  ADD_LIQUIDITY_DATA,
  CLOSE_LAYOUT,
  DLMM_DISCRIMINATORS,
  guardPreparation,
  guardTrade as guardWithPolicy,
  INIT_BIN_ARRAY_DATA,
  INIT_POSITION_DATA,
  JUPITER_PROGRAM_ID,
  JUPITER_ROUTE,
  JUPITER_SHARED_ACCOUNTS_ROUTE,
  JUPITER_SHARED_LAYOUT,
  OPEN_LAYOUT,
  ownerAta,
  REMOVE_LIQUIDITY_DATA,
  type CloseGuardInput,
  type OpenGuardInput,
  type SwapGuardInput,
  type TradeGuardInput,
} from "../lib/wallet/trade-guard";
import type { SerializedInstruction } from "../shared/portfolio";
import {
  JITOSOL_MINT,
  KOBBY_TRADE_POLICY,
  MAX_ACTIVE_BIN_SLIPPAGE,
  MAX_TRANSACTION_BYTES,
  PROGRAM_STRATEGY_TYPE,
  STRATEGY_TYPE,
  USDC_MINT,
  WSOL_MINT,
  type SwapPreparation,
  type TradePolicy,
} from "../shared/trade";
import jupiterIdl from "./fixtures/jupiter/jupiter-v6-idl.json";
import {
  addLiquidityByStrategy2,
  claimFee2,
  closePositionIfEmpty,
  computeLimit,
  computePrice,
  dlmmSdk,
  fixtureGroup,
  initializePositionPda,
  loadJupiterFixture,
  POOL,
  removeLiquidityByRange2,
  serialize,
  unwrapSol,
  withRouteTail,
  type JupiterFixture,
} from "./helpers/trade-builders";

type IdlField = { name: string; type: unknown };
const IDL = dlmmSdk.IDL as unknown as {
  instructions: { name: string; discriminator: number[]; accounts: { name: string }[]; args: IdlField[] }[];
  types: { name: string; type: { kind: string; fields?: IdlField[]; variants?: { name: string }[] } }[];
};
const PRICES = { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 };

function guardTrade(input: TradeGuardInput, policy: TradePolicy = KOBBY_TRADE_POLICY) {
  return guardWithPolicy(input, policy);
}

/** Byte size of a fixed-size IDL type (struct, enum without fields, array, primitive). */
function fixedSize(type: unknown, types: { name: string; type: { kind: string; fields?: { name: string; type: unknown }[]; variants?: { name: string; fields?: unknown[] }[] } }[]): number {
  const primitive: Record<string, number> = { u8: 1, i8: 1, bool: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8, u128: 16, i128: 16, pubkey: 32 };
  if (typeof type === "string") {
    if (!(type in primitive)) throw new Error(`variable-size type ${type}`);
    return primitive[type];
  }
  const t = type as { array?: [unknown, number]; defined?: { name: string } };
  if (t.array) return fixedSize(t.array[0], types) * t.array[1];
  if (t.defined) {
    const def = types.find((entry) => entry.name === t.defined!.name);
    if (!def) throw new Error(`no type ${t.defined.name}`);
    if (def.type.kind === "enum") {
      if (def.type.variants?.some((variant) => variant.fields?.length)) throw new Error("enum with data");
      return 1;
    }
    return (def.type.fields ?? []).reduce((sum, field) => sum + fixedSize(field.type, types), 0);
  }
  throw new Error(`unsupported type ${JSON.stringify(type)}`);
}

/** Offsets of each named leaf argument (after the 8-byte discriminator), walking nested structs. */
function argOffsets(name: string): Record<string, number> {
  const offsets: Record<string, number> = {};
  let offset = 8;
  const walk = (fields: { name: string; type: unknown }[]) => {
    for (const field of fields) {
      const defined = (field.type as { defined?: { name: string } }).defined;
      const def = defined ? IDL.types.find((entry) => entry.name === defined.name) : undefined;
      if (def && def.type.kind === "struct" && def.type.fields && field.name !== "remaining_accounts_info") {
        walk(def.type.fields);
        continue;
      }
      offsets[field.name] = offset;
      if (field.name === "remaining_accounts_info") return;
      offset += fixedSize(field.type, IDL.types as never);
    }
  };
  walk(IDL.instructions.find((entry) => entry.name === name)!.args);
  offsets.__end = offset;
  return offsets;
}

function idlInstruction(name: string) {
  const found = IDL.instructions.find((instruction) => instruction.name === name);
  if (!found) throw new Error(`IDL has no ${name}`);
  return found;
}

function accountIndex(name: string, account: string): number {
  return idlInstruction(name).accounts.findIndex((entry) => entry.name === account);
}

async function expectRefused(input: TradeGuardInput, fragment: RegExp, policy: TradePolicy = KOBBY_TRADE_POLICY) {
  const result = await guardTrade(input, policy);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.reason).toMatch(fragment);
}

// ------------------------------------------------------------------------------- pins

describe("pins to the installed DLMM IDL (@meteora-ag/dlmm 1.9.14)", () => {
  it("uses the IDL's discriminators", () => {
    const names: Record<keyof typeof DLMM_DISCRIMINATORS, string> = {
      initializePosition: "initialize_position",
      initializePositionPda: "initialize_position_pda",
      initializeBinArray: "initialize_bin_array",
      addLiquidityByStrategy2: "add_liquidity_by_strategy2",
      removeLiquidityByRange2: "remove_liquidity_by_range2",
      claimFee2: "claim_fee2",
      claimReward2: "claim_reward2",
      closePositionIfEmpty: "close_position_if_empty",
    };
    for (const [key, name] of Object.entries(names)) {
      expect(DLMM_DISCRIMINATORS[key as keyof typeof DLMM_DISCRIMINATORS], name).toEqual(idlInstruction(name).discriminator);
    }
    expect(DLMM_PROGRAM_ID).toBe(dlmmSdk.LBCLMM_PROGRAM_IDS["mainnet-beta"]);
  });

  it("reads every account the guard checks at the IDL's position", () => {
    // [instruction, layout the guard reads, IDL account name per layout key]
    const pins: Array<[string, Record<string, number>, Record<string, string>]> = [
      ["initialize_position_pda", OPEN_LAYOUT.initializePositionPda, { payer: "payer", base: "base", position: "position", lbPair: "lb_pair", owner: "owner" }],
      ["initialize_bin_array", OPEN_LAYOUT.initializeBinArray, { lbPair: "lb_pair", binArray: "bin_array", funder: "funder" }],
      [
        "add_liquidity_by_strategy2",
        OPEN_LAYOUT.addLiquidity,
        { position: "position", lbPair: "lb_pair", userTokenX: "user_token_x", userTokenY: "user_token_y", tokenXMint: "token_x_mint", tokenYMint: "token_y_mint", sender: "sender" },
      ],
      [
        "remove_liquidity_by_range2",
        CLOSE_LAYOUT.removeLiquidityByRange2,
        { position: "position", lbPair: "lb_pair", userTokenX: "user_token_x", userTokenY: "user_token_y", sender: "sender" },
      ],
      ["claim_fee2", CLOSE_LAYOUT.claimFee2, { lbPair: "lb_pair", position: "position", sender: "sender", userTokenX: "user_token_x", userTokenY: "user_token_y" }],
      [
        "claim_reward2",
        CLOSE_LAYOUT.claimReward2,
        { lbPair: "lb_pair", position: "position", sender: "sender", rewardMint: "reward_mint", userToken: "user_token_account", tokenProgram: "token_program" },
      ],
      ["close_position_if_empty", CLOSE_LAYOUT.closePositionIfEmpty, { position: "position", sender: "sender", rentReceiver: "rent_receiver" }],
    ];
    for (const [instruction, layout, names] of pins) {
      expect(Object.keys(layout).sort(), instruction).toEqual(Object.keys(names).sort());
      for (const [key, index] of Object.entries(layout)) {
        expect(accountIndex(instruction, names[key]), `${instruction}.${key}`).toBe(index);
      }
    }
  });

  it("reads instruction data at the IDL's field offsets", () => {
    const add = argOffsets("add_liquidity_by_strategy2");
    expect(ADD_LIQUIDITY_DATA).toEqual({
      amountX: add.amount_x,
      amountY: add.amount_y,
      activeId: add.active_id,
      maxActiveBinSlippage: add.max_active_bin_slippage,
      minBinId: add.min_bin_id,
      maxBinId: add.max_bin_id,
      strategyType: add.strategy_type,
      remainingAccountsInfo: add.remaining_accounts_info,
    });
    const remove = argOffsets("remove_liquidity_by_range2");
    expect(REMOVE_LIQUIDITY_DATA).toEqual({ fromBinId: remove.from_bin_id, toBinId: remove.to_bin_id, bpsToRemove: remove.bps_to_remove });
    const init = argOffsets("initialize_position_pda");
    expect(INIT_POSITION_DATA).toEqual({ lowerBinId: init.lower_bin_id, width: init.width, length: init.__end });
    const binArray = argOffsets("initialize_bin_array");
    expect(INIT_BIN_ARRAY_DATA).toEqual({ index: binArray.index, length: binArray.__end });
    expect(MAX_ACTIVE_BIN_SLIPPAGE).toBe((dlmmSdk as unknown as { MAX_ACTIVE_BIN_SLIPPAGE: number }).MAX_ACTIVE_BIN_SLIPPAGE);
  });

  it("reads the LbPair active_id where the IDL puts it", () => {
    const account = (IDL as unknown as { accounts: { name: string; discriminator: number[] }[] }).accounts.find((entry) => entry.name === "LbPair");
    expect([...LB_PAIR_DISCRIMINATOR]).toEqual(account?.discriminator);
    const fields = IDL.types.find((entry) => entry.name === "LbPair")!.type.fields!;
    let offset = 8;
    for (const field of fields) {
      if (field.name === "active_id") break;
      offset += fixedSize(field.type, IDL.types as never);
    }
    expect(LB_PAIR_ACTIVE_ID_OFFSET).toBe(offset);
    const data = Buffer.alloc(200);
    Buffer.from(LB_PAIR_DISCRIMINATOR).copy(data);
    data.writeInt32LE(-2790, offset);
    expect(lbPairActiveId(data)).toBe(-2790);
    expect(lbPairActiveId(Buffer.alloc(200))).toBeNull();
  });

  it("writes the program's StrategyType variant index, not the SDK's numbering", () => {
    const variants = IDL.types.find((entry) => entry.name === "StrategyType")?.type.variants?.map((variant) => variant.name) ?? [];
    expect(variants.indexOf("SpotImBalanced")).toBe(PROGRAM_STRATEGY_TYPE.Spot);
    expect(variants.indexOf("CurveImBalanced")).toBe(PROGRAM_STRATEGY_TYPE.Curve);
    expect(variants.indexOf("BidAskImBalanced")).toBe(PROGRAM_STRATEGY_TYPE.BidAsk);
    // The SDK builder takes 0/1/2 and maps each to the ImBalanced variant the program reads.
    for (const shape of ["Spot", "Curve", "BidAsk"] as const) {
      expect(dlmmSdk.StrategyType[shape]).toBe(STRATEGY_TYPE[shape]);
      const mapped = Object.keys(dlmmSdk.toStrategyParameters({ minBinId: -10, maxBinId: -1, strategyType: STRATEGY_TYPE[shape] }).strategyType)[0];
      expect(variants.findIndex((variant) => variant.toLowerCase() === mapped.toLowerCase())).toBe(PROGRAM_STRATEGY_TYPE[shape]);
    }
  });
});

describe("pins to the Jupiter v6 IDL and recorded /swap/v1 responses", () => {
  const jupIx = (name: string) => (jupiterIdl as { instructions: { name: string; discriminator: number[]; accounts: { name: string }[]; args: { name: string; type: unknown }[] }[] }).instructions.find((entry) => entry.name === name)!;

  it("uses the IDL's discriminators, account positions and argument order", () => {
    expect([...JUPITER_SHARED_ACCOUNTS_ROUTE]).toEqual(jupIx("shared_accounts_route").discriminator);
    expect([...JUPITER_ROUTE]).toEqual(jupIx("route").discriminator);
    const accounts = jupIx("shared_accounts_route").accounts.map((entry) => entry.name);
    const names = {
      authority: "user_transfer_authority",
      source: "source_token_account",
      destination: "destination_token_account",
      sourceMint: "source_mint",
      destinationMint: "destination_mint",
      platformFee: "platform_fee_account",
    } as const;
    for (const [key, name] of Object.entries(names)) expect(accounts.indexOf(name), key).toBe(JUPITER_SHARED_LAYOUT[key as keyof typeof names]);
    expect(JUPITER_SHARED_LAYOUT.legsFrom).toBe(accounts.length);
    expect(jupIx("shared_accounts_route").args.map((arg) => arg.name)).toEqual(["id", "route_plan", "in_amount", "quoted_out_amount", "slippage_bps", "platform_fee_bps"]);
    expect(jupIx("shared_accounts_route").args.slice(2).map((arg) => arg.type)).toEqual(["u64", "u64", "u16", "u8"]);
  });

  it("carries the IDL's route types unchanged", () => {
    const types = (jupiterIdl as { types: { name: string; type: unknown }[] }).types;
    for (const [name, definition] of Object.entries(JUPITER_ROUTE_TYPES)) {
      expect(definition, name).toEqual(types.find((entry) => entry.name === name)?.type);
    }
  });

  it("decodes every recorded route from the front, consuming exactly its data", () => {
    for (const name of ["usdc-sol", "sol-usdc", "usdc-jitosol"]) {
      const fixture = loadJupiterFixture(name);
      const data = Buffer.from(fixture.swapInstructions.swapInstruction.data, "base64");
      const args = decodeJupiterRouteArgs(new Uint8Array(data), true);
      expect(args.length, name).toBe(data.length);
      expect(args.inAmount.toString()).toBe(fixture.quote.inAmount);
      expect(args.quotedOutAmount.toString()).toBe(fixture.quote.outAmount);
      expect(args.slippageBps).toBe(50);
      expect(args.steps).toBe(fixture.quote.routePlan.length);
    }
    const plain = Buffer.from(loadJupiterFixture("usdc-sol-route").swapInstructions.swapInstruction.data, "base64");
    expect(decodeJupiterRouteArgs(new Uint8Array(plain), false).length).toBe(plain.length);
  });

  it("knows both route discriminators", () => {
    const shared = Buffer.from(loadJupiterFixture("usdc-sol").swapInstructions.swapInstruction.data, "base64");
    const plain = Buffer.from(loadJupiterFixture("usdc-sol-route").swapInstructions.swapInstruction.data, "base64");
    expect([...shared.subarray(0, 8)]).toEqual([...JUPITER_SHARED_ACCOUNTS_ROUTE]);
    expect([...plain.subarray(0, 8)]).toEqual([...JUPITER_ROUTE]);
    expect(loadJupiterFixture("usdc-sol").swapInstructions.swapInstruction.programId).toBe(JUPITER_PROGRAM_ID);
  });
});

// ------------------------------------------------------------------------------- swap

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

function swapIndex(group: SerializedInstruction[]): number {
  return group.findIndex((instruction) => instruction.programId === JUPITER_PROGRAM_ID);
}

/** Replace the route instruction in a fixture group. */
function withRoute(fixture: JupiterFixture, change: (route: SerializedInstruction) => SerializedInstruction) {
  const group = fixtureGroup(fixture);
  const index = swapIndex(group);
  group[index] = change(group[index]);
  return [group];
}

describe("swap guard", () => {
  const usdcSol = loadJupiterFixture("usdc-sol");

  it("passes every recorded clean route", async () => {
    for (const name of ["usdc-sol", "sol-usdc"]) {
      const fixture = loadJupiterFixture(name);
      expect(await guardTrade(swapInput(fixture)), name).toEqual({ ok: true });
    }
  });

  it("refuses a minimum below what the instruction enforces (server cannot lower the phone's floor)", async () => {
    await expectRefused(swapInput(usdcSol, { otherAmountThreshold: "1" }), /minimum amount does not match/);
  });

  it("refuses a second signer", async () => {
    const stranger = Keypair.generate().publicKey.toBase58();
    const groups = withRoute(usdcSol, (route) => ({ ...route, keys: [...route.keys, { pubkey: stranger, isSigner: true, isWritable: false }] }));
    await expectRefused(swapInput(usdcSol, { groups }), /signature from a key that isn't your wallet/);
  });

  it("refuses the owner inside a shared-accounts route leg (recorded JitoSOL route)", async () => {
    const jito = loadJupiterFixture("usdc-jitosol");
    await expectRefused(swapInput(jito), /^A route step names your wallet directly/);
  });

  it("refuses a destination that isn't the owner's token account", async () => {
    const other = Keypair.generate().publicKey.toBase58();
    const groups = withRoute(usdcSol, (route) => ({
      ...route,
      keys: route.keys.map((key, index) => (index === 6 ? { ...key, pubkey: other } : key)),
    }));
    await expectRefused(swapInput(usdcSol, { groups }), /pays into a token account that isn't your wallet's own/);
  });

  it("refuses a fee in the bytes that Plunko did not declare, and a declared fee the bytes lack", async () => {
    const groups = withRoute(usdcSol, (route) => withRouteTail(route, { platformFeeBps: 20 }));
    await expectRefused(swapInput(usdcSol, { groups }), /different fee than Plunko declared/);
    await expectRefused(swapInput(usdcSol), /different fee than Plunko declared/, {
      ...KOBBY_TRADE_POLICY,
      platformFeeBps: 20,
      feeOwner: Keypair.generate().publicKey.toBase58(),
    });
  });

  it("accepts a declared fee paid to the fee owner's USDC account, and refuses any other account", async () => {
    const feeOwner = Keypair.generate().publicKey.toBase58();
    const feeAta = await ownerAta(feeOwner, USDC_MINT);
    const withFee = (account: string) =>
      withRoute(usdcSol, (route) => ({
        ...withRouteTail(route, { platformFeeBps: 20 }),
        keys: route.keys.map((key, index) => (index === 9 ? { ...key, pubkey: account, isWritable: true } : key)),
      }));
    const feePolicy = { ...KOBBY_TRADE_POLICY, platformFeeBps: 20, feeOwner };
    expect(await guardTrade(swapInput(usdcSol, { groups: withFee(feeAta) }), feePolicy)).toEqual({ ok: true });
    const wrong = await ownerAta(Keypair.generate().publicKey.toBase58(), USDC_MINT);
    await expectRefused(swapInput(usdcSol, { groups: withFee(wrong) }), /fee goes to an account that isn't Plunko's/, feePolicy);
    // Fee 0 but a fee account named anyway.
    await expectRefused(swapInput(usdcSol, { groups: withFee(feeAta).map((group) => group.map((ix) => (ix.programId === JUPITER_PROGRAM_ID ? withRouteTail(ix, { platformFeeBps: 0 }) : ix))) }), /names a fee account although Plunko declared no fee/);
  });

  it("refuses slippage above 0.5%", async () => {
    const groups = withRoute(usdcSol, (route) => withRouteTail(route, { slippageBps: 51 }));
    await expectRefused(swapInput(usdcSol, { groups }), /more than 0.5% slippage/);
  });

  it("refuses an input above the cap", async () => {
    await expectRefused(swapInput(usdcSol), /worth more than \$0.50/, { ...KOBBY_TRADE_POLICY, capUsd: 0.5 });
  });

  it("refuses a System transfer to a foreign address", async () => {
    const solUsdc = loadJupiterFixture("sol-usdc");
    const group = fixtureGroup(solUsdc);
    const transfer = serialize(
      SystemProgram.transfer({ fromPubkey: new PublicKey(solUsdc.owner), toPubkey: Keypair.generate().publicKey, lamports: 1_000 }),
    );
    group.splice(swapIndex(group), 0, transfer);
    await expectRefused(swapInput(solUsdc, { groups: [group] }), /SOL transfer goes somewhere other than your own wrapped-SOL account/);
  });

  it("refuses a compute price that would pay more than 0.0005 SOL", async () => {
    const group = fixtureGroup(usdcSol).map((instruction) =>
      Buffer.from(instruction.data, "base64")[0] === 3 && instruction.programId.startsWith("ComputeBudget") ? serialize(computePrice(1_000_000)) : instruction,
    );
    await expectRefused(swapInput(usdcSol, { groups: [group] }), /priority fee above 0.0005 SOL/);
  });

  it("refuses an unknown Jupiter discriminator", async () => {
    const groups = withRoute(usdcSol, (route) => {
      const data = Buffer.from(route.data, "base64");
      data.fill(7, 0, 8);
      return { ...route, data: data.toString("base64") };
    });
    await expectRefused(swapInput(usdcSol, { groups }), /not a route Plunko knows how to check/);
  });

  it("refuses a transaction over 1232 bytes, and one whose size is unknown", async () => {
    await expectRefused(swapInput(usdcSol, { transactionBytes: [MAX_TRANSACTION_BYTES + 1] }), /1233 bytes; Solana accepts at most 1232/);
    await expectRefused(swapInput(usdcSol, { transactionBytes: [] }), /doesn't know how large/);
    expect(await guardTrade(swapInput(usdcSol, { transactionBytes: [MAX_TRANSACTION_BYTES] }))).toEqual({ ok: true });
  });

  it("refuses a pair Plunko doesn't offer", async () => {
    await expectRefused(swapInput(usdcSol, { inputMint: usdcSol.quote.outputMint, outputMint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" }), /doesn't offer this swap/);
  });
});

// ------------------------------------------------------------------------------- open

const ACTIVE = -2790;
const LOWER = ACTIVE - 69;
const WIDTH = 69;

async function openSetup(patch: { add?: Partial<Parameters<typeof addLiquidityByStrategy2>[0]>; width?: number; lower?: number } = {}) {
  const owner = Keypair.generate().publicKey;
  const lower = patch.lower ?? LOWER;
  const width = patch.width ?? WIDTH;
  const position = new PublicKey(await derivePositionPda(POOL.toBase58(), owner.toBase58(), lower, width));
  const group = [
    computeLimit(300_000),
    initializePositionPda(owner, position, lower, width),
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
    side: "usdcOnly",
    // The width the user asked for; the guard requires the built position to match it.
    width: WIDTH,
    liveActiveBinId: ACTIVE,
    pricesUsd: PRICES,
    groups: [group],
    transactionBytes: [823],
  };
  return { owner, position, input };
}

describe("open guard", () => {
  it("passes the live-shaped BidAsk usdcOnly open (compute, init PDA, add, unwrap)", async () => {
    const { input } = await openSetup();
    expect(await guardTrade(input)).toEqual({ ok: true });
  });

  it("refuses the SDK's 0/1/2 numbering in the program byte (the bug the live run caught)", async () => {
    const { input } = await openSetup({ add: { strategyByte: STRATEGY_TYPE.BidAsk } });
    await expectRefused(input, /liquidity shape is not the one you chose/);
  });

  it("refuses a position address that isn't the PDA of the wallet and range", async () => {
    const { input } = await openSetup();
    const other = await openSetup();
    // Swap in another wallet's PDA everywhere: the instructions agree, the derivation doesn't.
    const foreign = other.position.toBase58();
    const groups = input.groups.map((group) =>
      group.map((ix) => ({ ...ix, keys: ix.keys.map((key) => (key.pubkey === input.position ? { ...key, pubkey: foreign } : key)) })),
    );
    await expectRefused({ ...input, position: foreign, groups }, /not the one derived from your wallet and range/);
  });

  it("refuses SOL in a USDC-only position", async () => {
    const { input } = await openSetup({ add: { amountX: 1n } });
    await expectRefused(input, /USDC-only position must add no SOL/);
  });

  it("refuses a USDC-only range that reaches the active bin", async () => {
    const lower = ACTIVE - 68;
    const { input } = await openSetup({ lower, add: { minBinId: lower, maxBinId: lower + WIDTH - 1 } });
    await expectRefused(input, /entirely below the current price/);
  });

  it("refuses a range wider than 70 bins", async () => {
    const { input } = await openSetup({ width: 71, lower: ACTIVE - 71, add: { minBinId: ACTIVE - 71, maxBinId: ACTIVE - 1 } });
    await expectRefused(input, /covers 1 to 70 bins/);
  });

  it("refuses a position worth more than the cap", async () => {
    const { input } = await openSetup({ add: { amountY: 50_010_000n } });
    await expectRefused(input, /worth more than \$50.00/);
  });

  it("refuses a pool Plunko doesn't list", async () => {
    const { input } = await openSetup();
    await expectRefused({ ...input, pool: Keypair.generate().publicKey.toBase58() }, /only in the SOL\/USDC pools it lists/);
  });
});

// ------------------------------------------------------------------------------ close

function closeSetup(patch: { rentReceiver?: PublicKey; bps?: number } = {}): CloseGuardInput {
  const owner = Keypair.generate().publicKey;
  const position = Keypair.generate().publicKey;
  const group = [
    computeLimit(240_000),
    removeLiquidityByRange2(owner, position, -2798, -2774, patch.bps ?? 10_000),
    claimFee2(owner, position, -2798, -2774),
    closePositionIfEmpty(owner, position, patch.rentReceiver ?? owner),
    unwrapSol(owner),
  ].map(serialize);
  return { action: "close", owner: owner.toBase58(), pool: POOL.toBase58(), position: position.toBase58(), groups: [group], transactionBytes: [838] };
}

describe("close guard", () => {
  it("passes the live-shaped close (remove all, claim fee, close if empty, unwrap)", async () => {
    expect(await guardTrade(closeSetup())).toEqual({ ok: true });
  });

  it("refuses a rent receiver that isn't the owner", async () => {
    await expectRefused(closeSetup({ rentReceiver: Keypair.generate().publicKey }), /return its rent to an address that isn't your wallet/);
  });

  it("refuses a partial withdrawal", async () => {
    await expectRefused(closeSetup({ bps: 9_999 }), /doesn't take out the whole position/);
  });

  it("refuses a close over 1232 bytes", async () => {
    await expectRefused({ ...closeSetup(), transactionBytes: [1300] }, /1300 bytes/);
  });
});

// ------------------------------------------------------------------------ phone entry

describe("guardPreparation (the phone's call)", () => {
  const usdcSol = loadJupiterFixture("usdc-sol");
  const request = {
    action: "swap" as const,
    owner: usdcSol.owner,
    inputMint: usdcSol.quote.inputMint,
    outputMint: usdcSol.quote.outputMint,
    inAmount: usdcSol.quote.inAmount,
  };
  function prepared(patch: Partial<SwapPreparation> = {}): SwapPreparation {
    return {
      ok: true,
      reason: null,
      action: "swap",
      owner: usdcSol.owner,
      groups: [{ instructions: fixtureGroup(usdcSol), addressLookupTableAddresses: [], simulation: null, sizeBytes: 700 }],
      valueUsd: 1,
      capUsd: 1e9,
      preparedAt: "",
      source: null,
      from: "USDC",
      to: "SOL",
      quote: {
        inputMint: usdcSol.quote.inputMint,
        outputMint: usdcSol.quote.outputMint,
        inAmount: usdcSol.quote.inAmount,
        outAmount: usdcSol.quote.outAmount,
        otherAmountThreshold: usdcSol.quote.otherAmountThreshold,
        slippageBps: 50,
        priceImpactPct: "0",
        routeLabels: [],
        platformFeeBps: 255,
      },
      ...patch,
    };
  }
  const observed = { transactionBytes: [700], pricesUsd: PRICES };

  it("passes with the device's policy, ignoring the cap and fee the response carries", async () => {
    expect(await guardPreparation(request, prepared(), observed, KOBBY_TRADE_POLICY)).toEqual({ ok: true });
  });

  it("refuses a preparation for a different amount than the user asked", async () => {
    const result = await guardPreparation({ ...request, inAmount: "2000000" }, prepared(), observed, KOBBY_TRADE_POLICY);
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/different swap/) });
  });

  it("refuses without the device's own sizes and prices", async () => {
    expect((await guardPreparation(request, prepared(), { transactionBytes: [] }, KOBBY_TRADE_POLICY)).ok).toBe(false);
    expect((await guardPreparation(request, prepared(), { transactionBytes: [700] }, KOBBY_TRADE_POLICY)).ok).toBe(false);
  });
});
