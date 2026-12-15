import { Keypair, PublicKey } from "@solana/web3.js";
import { address, getAddressEncoder, type Address, type AddressesByLookupTableAddress, type TransactionSendingSigner } from "@solana/kit";
import { describe, expect, it, vi } from "vitest";

import { derivePositionPda } from "../lib/wallet/position-pda";
import { PHONE_TRADE_POLICY } from "../lib/wallet/phone-policy";
import { TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import type { AccountState } from "../lib/wallet/trade-balances";
import { JUPITER_PROGRAM_ID, ownerAta, type TradeRequest } from "../lib/wallet/trade-guard";
import { phoneCheck, type PhoneSimulator } from "../lib/wallet/trade-phone";
import { compileWithTables, signAndSendWithTables, TradeRefusal, type TableGroup } from "../lib/wallet/trade-send";
import type { SerializedInstruction } from "../shared/portfolio";
import {
  DEFAULT_TRADE_MAX_USD,
  JITOSOL_MINT,
  KOBBY_TRADE_POLICY,
  MAX_TRANSACTION_BYTES,
  PROGRAM_STRATEGY_TYPE,
  USDC_MINT,
  WSOL_MINT,
  type PositionOpenPreparation,
  type SwapPreparation,
} from "../shared/trade";
import {
  addLiquidityByStrategy2,
  computeLimit,
  fixtureGroup,
  initializePositionKeypair,
  initializePositionPda,
  loadJupiterFixture,
  POOL,
  serialize,
  unwrapSol,
  withRouteArgs,
  type JupiterFixture,
} from "./helpers/trade-builders";

/**
 * The phone's signing path (round-1 architecture blocker): compile the message the wallet will
 * sign WITH the route's lookup tables, measure it, decompile it, and run the guard on that
 * decompiled message with the app's own policy, all before the wallet opens. The signer is a
 * mock: nothing here signs or sends anything.
 */

const PRICES = { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 };
const BLOCKHASH = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n, slot: 1n };

/** A stand-in table holding every non-signer, non-program account of the route. */
function fakeTables(fixture: JupiterFixture, groups: SerializedInstruction[][]): AddressesByLookupTableAddress {
  const programs = new Set(groups.flat().map((ix) => ix.programId));
  const keys = new Set<string>();
  for (const ix of groups.flat()) for (const key of ix.keys) if (!key.isSigner && !programs.has(key.pubkey)) keys.add(key.pubkey);
  const luts = fixture.swapInstructions.addressLookupTableAddresses as Address[];
  const tables: AddressesByLookupTableAddress = {};
  [...keys].forEach((key, index) => {
    const lut = luts[index % luts.length];
    tables[lut] = [...(tables[lut] ?? []), address(key)];
  });
  return tables;
}

function usdcAccount(owner: string, amount: bigint): AccountState {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(address(USDC_MINT)), 0);
  data.set(getAddressEncoder().encode(address(owner)), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM_ID, data };
}

/**
 * The phone RPC's simulation of an honest trade: `usdcOut` USDC leaves, `solIn` lamports arrive
 * (negative for SOL spent, e.g. position rent). Nothing else moves.
 */
function honestSimulator(owner: string, usdcOut: bigint, solIn: bigint): PhoneSimulator {
  return async (_wire, watch) => {
    const usdcAta = await ownerAta(owner, USDC_MINT);
    const system = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });
    return {
      ok: true,
      error: null,
      watched: watch.map((entry) => {
        if (entry === owner) return { address: entry, pre: system(1_000_000_000n), post: system(1_000_000_000n + solIn - 5_000n) };
        if (entry === usdcAta) return { address: entry, pre: usdcAccount(owner, 100_000_000n), post: usdcAccount(owner, 100_000_000n - usdcOut) };
        return { address: entry, pre: null, post: null };
      }),
    };
  };
}

function mockSigner(owner: string) {
  const signAndSendTransactions = vi.fn(async (transactions: readonly unknown[]) => transactions.map(() => new Uint8Array(64).fill(7)));
  const signer = { address: address(owner), signAndSendTransactions } as unknown as TransactionSendingSigner;
  return { signer, signAndSendTransactions };
}

function swapRequest(fixture: JupiterFixture): TradeRequest {
  return { action: "swap", owner: fixture.owner, inputMint: fixture.quote.inputMint, outputMint: fixture.quote.outputMint, inAmount: fixture.quote.inAmount };
}

function swapPrepared(fixture: JupiterFixture, patch: Partial<SwapPreparation> = {}, group = fixtureGroup(fixture)): SwapPreparation {
  return {
    ok: true,
    reason: null,
    action: "swap",
    owner: fixture.owner,
    groups: [
      {
        instructions: group,
        addressLookupTableAddresses: fixture.swapInstructions.addressLookupTableAddresses,
        simulation: { ok: true, logs: [], error: null, unitsConsumed: 1, feeLamports: 5000 },
        sizeBytes: 500,
      },
    ],
    valueUsd: 1,
    capUsd: 50,
    preparedAt: "",
    source: null,
    from: "USDC",
    to: "SOL",
    quote: {
      inputMint: fixture.quote.inputMint,
      outputMint: fixture.quote.outputMint,
      inAmount: fixture.quote.inAmount,
      outAmount: fixture.quote.outAmount,
      otherAmountThreshold: fixture.quote.otherAmountThreshold,
      slippageBps: 50,
      priceImpactPct: "0",
      routeLabels: [],
      platformFeeBps: 0,
    },
    ...patch,
  };
}

function tableGroups(prepared: SwapPreparation | PositionOpenPreparation): TableGroup[] {
  return prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses }));
}

function deps(fixture: JupiterFixture, prepared: SwapPreparation, check: Parameters<typeof signAndSendWithTables>[1]["check"], tables = true) {
  const { signer, signAndSendTransactions } = mockSigner(prepared.owner ?? fixture.owner);
  const fetchTables = vi.fn(async () => (tables ? fakeTables(fixture, prepared.groups.map((g) => g.instructions)) : {}));
  return {
    signAndSendTransactions,
    fetchTables,
    deps: { feePayer: signer, getLatestBlockhash: async () => BLOCKHASH, fetchTables, check },
  };
}

describe("compile with lookup tables on the phone", () => {
  it("measures the usdc-jitosol route at 1245 bytes without its tables and well under 1232 with them", async () => {
    const fixture = loadJupiterFixture("usdc-jitosol");
    const prepared = swapPrepared(fixture, { to: "JitoSOL" });
    const { signer } = mockSigner(fixture.owner);
    const without = await compileWithTables(tableGroups(prepared), { feePayer: signer, getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => ({}) }, { requireTables: false });
    expect(without[0].sizeBytes).toBe(1245);
    const withTables = await compileWithTables(tableGroups(prepared), {
      feePayer: signer,
      getLatestBlockhash: async () => BLOCKHASH,
      fetchTables: async () => fakeTables(fixture, prepared.groups.map((g) => g.instructions)),
    });
    expect(withTables[0].sizeBytes).toBeLessThan(MAX_TRANSACTION_BYTES);
  });

  it("refuses a message over 1232 bytes before the guard runs and before the wallet opens", async () => {
    const fixture = loadJupiterFixture("usdc-jitosol");
    const prepared = swapPrepared(fixture, { to: "JitoSOL" }, fixtureGroup(fixture));
    // The server named no tables, so the phone compiles the uncompressed 1245-byte message.
    prepared.groups[0].addressLookupTableAddresses = [];
    const check = vi.fn(async () => ({ ok: true as const }));
    const run = deps(fixture, prepared, check, false);
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(/1245 bytes.*1232/);
    expect(check).not.toHaveBeenCalled();
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses when a lookup table the route names cannot be read", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const prepared = swapPrepared(fixture);
    const check = vi.fn(async () => ({ ok: true as const }));
    const run = deps(fixture, prepared, check, false);
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(TradeRefusal);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses an instruction that needs a second signer (the removed keypair-position path) before the wallet opens", async () => {
    const owner = Keypair.generate().publicKey;
    const position = Keypair.generate().publicKey;
    const groups: TableGroup[] = [{ instructions: [serialize(initializePositionKeypair(owner, position, -2859, 69))], addressLookupTableAddresses: [] }];
    const { signer, signAndSendTransactions } = mockSigner(owner.toBase58());
    const check = vi.fn(async () => ({ ok: true as const }));
    await expect(
      signAndSendWithTables(groups, { feePayer: signer, getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => ({}), check }),
    ).rejects.toThrow(/second signature/);
    expect(check).not.toHaveBeenCalled();
    expect(signAndSendTransactions).not.toHaveBeenCalled();
  });
});

describe("the guard runs on the phone, on the decompiled message", () => {
  it("passes an honest swap and hands exactly one compiled message to the wallet signer", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const prepared = swapPrepared(fixture);
    const simulate = honestSimulator(fixture.owner, BigInt(fixture.quote.inAmount), BigInt(fixture.quote.outAmount));
    const run = deps(fixture, prepared, phoneCheck(swapRequest(fixture), prepared, { pricesUsd: PRICES, simulate }));
    const signatures = await signAndSendWithTables(tableGroups(prepared), run.deps);
    expect(signatures).toHaveLength(1);
    expect(run.signAndSendTransactions).toHaveBeenCalledTimes(1);
  });

  it("gives the guard the decompiled instructions and the measured size, not the server's sizeBytes", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const prepared = swapPrepared(fixture, {}, fixtureGroup(fixture));
    prepared.groups[0].sizeBytes = 1;
    const seen: { groups: SerializedInstruction[][]; transactionBytes: number[] }[] = [];
    const run = deps(fixture, prepared, async (compiled) => {
      seen.push(compiled);
      return { ok: true };
    });
    await signAndSendWithTables(tableGroups(prepared), run.deps);
    expect(seen[0].transactionBytes[0]).toBeGreaterThan(300);
    // Decompiled: the fee payer is a writable signer wherever it appears.
    const route = seen[0].groups[0].find((ix) => ix.programId === JUPITER_PROGRAM_ID);
    expect(route?.keys.find((key) => key.pubkey === fixture.owner)).toMatchObject({ isSigner: true, isWritable: true });
  });

  it("refuses a tampered route (more spent than asked) and never opens the wallet", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const group = fixtureGroup(fixture);
    const at = group.findIndex((ix) => ix.programId === JUPITER_PROGRAM_ID);
    group[at] = withRouteArgs(group[at], { inAmount: 40_000_000n });
    const prepared = swapPrepared(fixture, {}, group);
    const run = deps(fixture, prepared, phoneCheck(swapRequest(fixture), prepared, { pricesUsd: PRICES }));
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(/different amount/);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses when any server simulation did not pass", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const prepared = swapPrepared(fixture);
    prepared.groups[0].simulation = { ok: false, logs: [], error: "boom", unitsConsumed: null, feeLamports: null };
    const run = deps(fixture, prepared, phoneCheck(swapRequest(fixture), prepared, { pricesUsd: PRICES }));
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(/simulation/i);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses without the device's own independent prices", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const prepared = swapPrepared(fixture);
    const run = deps(fixture, prepared, phoneCheck(swapRequest(fixture), prepared, {}));
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(/independent price/);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });
});

describe("the policy is the app's, never the server's", () => {
  it("ships $50, no fee, no fee owner, the listed pools and mints, frozen", () => {
    expect(PHONE_TRADE_POLICY).toEqual({ ...KOBBY_TRADE_POLICY, capUsd: DEFAULT_TRADE_MAX_USD, platformFeeBps: 0, feeOwner: null });
    expect(Object.isFrozen(PHONE_TRADE_POLICY)).toBe(true);
    expect(Object.isFrozen(PHONE_TRADE_POLICY.pools)).toBe(true);
    expect(Object.isFrozen(PHONE_TRADE_POLICY.mints)).toBe(true);
    expect(() => {
      (PHONE_TRADE_POLICY as { capUsd: number }).capUsd = 1e9;
    }).toThrow();
  });

  it("phoneCheck takes no policy argument: a response carrying cap and fee fields changes nothing", async () => {
    expect(phoneCheck.length).toBe(3);
    const fixture = loadJupiterFixture("usdc-sol");
    const group = fixtureGroup(fixture);
    const at = group.findIndex((ix) => ix.programId === JUPITER_PROGRAM_ID);
    // The route really carries a 0.5% fee, and the response declares it plus a huge cap and a policy.
    group[at] = withRouteArgs(group[at], { platformFeeBps: 50 });
    const hostile = {
      ...swapPrepared(fixture, { capUsd: 1e9 }, group),
      policy: { capUsd: 1e9, platformFeeBps: 50, feeOwner: fixture.owner, pools: [], mints: [] },
    } as SwapPreparation;
    hostile.quote = { ...hostile.quote!, platformFeeBps: 50 };
    const run = deps(fixture, hostile, phoneCheck(swapRequest(fixture), hostile, { pricesUsd: PRICES }));
    await expect(signAndSendWithTables(tableGroups(hostile), run.deps)).rejects.toThrow(/different fee/);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses a swap above $50 even when the response says its cap is higher", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const group = fixtureGroup(fixture);
    const at = group.findIndex((ix) => ix.programId === JUPITER_PROGRAM_ID);
    // 60 USDC in, the quote scaled to match: an honest-looking $60 swap.
    const scale = 60n;
    group[at] = withRouteArgs(group[at], { inAmount: 60_000_000n, quotedOut: BigInt(fixture.quote.outAmount) * scale });
    const quote = { ...swapPrepared(fixture).quote!, inAmount: "60000000", outAmount: (BigInt(fixture.quote.outAmount) * scale).toString(), otherAmountThreshold: ((BigInt(fixture.quote.outAmount) * scale * 9950n) / 10000n).toString() };
    const prepared = swapPrepared(fixture, { capUsd: 1e9, quote }, group);
    const request = { ...swapRequest(fixture), inAmount: "60000000" } as TradeRequest;
    const run = deps(fixture, prepared, phoneCheck(request, prepared, { pricesUsd: PRICES }));
    await expect(signAndSendWithTables(tableGroups(prepared), run.deps)).rejects.toThrow(/worth more than \$50\.00/);
    expect(run.signAndSendTransactions).not.toHaveBeenCalled();
  });
});

describe("open: the amount the user typed bounds the deposit", () => {
  const ACTIVE = -2790;
  const WIDTH = 69;
  const LOWER = ACTIVE - WIDTH;

  async function openPrepared(amountY: bigint) {
    const owner = Keypair.generate().publicKey;
    const position = new PublicKey(await derivePositionPda(POOL.toBase58(), owner.toBase58(), LOWER, WIDTH));
    const instructions = [
      computeLimit(300_000),
      initializePositionPda(owner, position, LOWER, WIDTH),
      addLiquidityByStrategy2({ owner, position, amountX: 0n, amountY, activeId: ACTIVE, minBinId: LOWER, maxBinId: LOWER + WIDTH - 1, strategyByte: PROGRAM_STRATEGY_TYPE.BidAsk }),
      unwrapSol(owner),
    ].map(serialize);
    const prepared: PositionOpenPreparation = {
      ok: true,
      reason: null,
      action: "open",
      owner: owner.toBase58(),
      groups: [{ instructions, addressLookupTableAddresses: [], simulation: { ok: true, logs: [], error: null, unitsConsumed: 1, feeLamports: 5000 }, sizeBytes: 800 }],
      valueUsd: 20,
      capUsd: 50,
      preparedAt: "",
      source: null,
      pool: POOL.toBase58(),
      position: position.toBase58(),
      positionKind: "pda",
      shape: "BidAsk",
      side: "usdcOnly",
      activeBinId: ACTIVE,
      range: null,
      amountX: "0",
      amountY: amountY.toString(),
      rent: [],
    };
    const request: TradeRequest = { action: "open", owner: owner.toBase58(), pool: POOL.toBase58(), shape: "BidAsk", side: "usdcOnly", width: WIDTH, amountUsd: 20 };
    const { signer, signAndSendTransactions } = mockSigner(owner.toBase58());
    // Pool bin -2790 at bin step 10 is about $61.4; the device's price agrees.
    // The phone's own simulation: the USDC goes into the position and the position rent is paid.
    const simulate = honestSimulator(owner.toBase58(), amountY, -57_406_080n);
    const check = phoneCheck(request, prepared, { pricesUsd: { ...PRICES, [WSOL_MINT]: 61.4 }, liveActiveBinId: ACTIVE, simulate });
    return { prepared, signAndSendTransactions, run: () => signAndSendWithTables(tableGroups(prepared), { feePayer: signer, getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => ({}), check }) };
  }

  it("passes a $20 Bid-Ask USDC-only open the user asked for", async () => {
    const open = await openPrepared(20_000_000n);
    await expect(open.run()).resolves.toHaveLength(1);
  });

  it("refuses a $45 deposit when the user asked for $20, although it is under the cap", async () => {
    const open = await openPrepared(45_000_000n);
    await expect(open.run()).rejects.toThrow(/more than the \$20\.00 you asked/);
    expect(open.signAndSendTransactions).not.toHaveBeenCalled();
  });
});
