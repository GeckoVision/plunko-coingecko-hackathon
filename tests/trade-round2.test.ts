import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_2022_PROGRAM_ID as SPL_2022, TOKEN_PROGRAM_ID as SPL_TOKEN } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  getAddressEncoder,
  getBase64Decoder,
  getTransactionEncoder,
  prependTransactionMessageInstruction,
  type Address,
  type AddressesByLookupTableAddress,
  type Instruction,
  type TransactionSendingSigner,
} from "@solana/kit";
import { describe, expect, it, vi } from "vitest";

import { DevicePriceError, readDevicePrices } from "../lib/wallet/device-reads";
import { lostRentLine } from "../shared/buy";
import { binArrayIndex, deriveBinArrayPda, derivePositionPda } from "../lib/wallet/position-pda";
import { TOKEN_PROGRAM_ID, COMPUTE_BUDGET_PROGRAM_ID } from "../lib/wallet/claim-guard";
import type { AccountState, WatchedAccount } from "../lib/wallet/trade-balances";
import { DLMM_DISCRIMINATORS, guardTrade, JUPITER_PROGRAM_ID, ownerAta, type TradeRequest } from "../lib/wallet/trade-guard";
import { verifyLanded, type LandedTransaction } from "../lib/wallet/trade-landed";
import { phoneCheck, type PhoneSimulator } from "../lib/wallet/trade-phone";
import { compileWithTables, signAndSendWithTables, type CompiledForCheck, type TableGroup } from "../lib/wallet/trade-send";
import type { SerializedInstruction } from "../shared/portfolio";
import {
  BIN_ARRAY_RENT_LAMPORTS,
  JITOSOL_MINT,
  KOBBY_TRADE_POLICY,
  MAX_NON_REFUNDABLE_RENT_LAMPORTS,
  PROGRAM_STRATEGY_TYPE,
  USDC_MINT,
  WSOL_MINT,
  type PositionOpenPreparation,
  type SwapPreparation,
} from "../shared/trade";
import {
  addLiquidityByStrategy2,
  computeLimit,
  DLMM,
  fixtureGroup,
  initializePositionPda,
  loadJupiterFixture,
  POOL,
  serialize,
  unwrapSol,
  type JupiterFixture,
} from "./helpers/trade-builders";

/**
 * Round-2 security findings, each written as the attack first. Nothing here signs or sends:
 * the signer is a mock and the RPC is a fake.
 */

const PRICES = { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 };
const BLOCKHASH = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n, slot: 1n };
const b64 = getBase64Decoder();

// ------------------------------------------------------------------ fakes

function tokenData(mint: string, owner: string, amount: bigint): Uint8Array {
  const data = new Uint8Array(165);
  const encoder = getAddressEncoder();
  data.set(encoder.encode(address(mint)), 0);
  data.set(encoder.encode(address(owner)), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  return data;
}

const RENT = 2_039_280n;
const systemState = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });
const tokenState = (mint: string, owner: string, amount: bigint): AccountState => ({ lamports: RENT, owner: TOKEN_PROGRAM_ID, data: tokenData(mint, owner, amount) });

type Movement = Record<string, { pre: AccountState | null; post: AccountState | null }>;

/** A phone RPC simulation that reports `movement` for the watched accounts. */
function fakeSimulator(movement: Movement, outcome: { ok?: boolean; dropPost?: boolean } = {}) {
  const seen: { wire: string; watch: string[] }[] = [];
  const simulate: PhoneSimulator = async (wire, watch) => {
    seen.push({ wire, watch });
    if (outcome.ok === false) return { ok: false, error: "InstructionError", watched: null };
    if (outcome.dropPost) return { ok: true, error: null, watched: null };
    const watched: WatchedAccount[] = watch.map((entry) => ({ address: entry, pre: movement[entry]?.pre ?? null, post: movement[entry]?.post ?? null }));
    return { ok: true, error: null, watched };
  };
  return { simulate, seen };
}

/** The honest usdc-sol swap's movement: the asked USDC leaves, at least the minimum SOL arrives. */
async function honestSwapMovement(fixture: JupiterFixture, patch: { usdcOut?: bigint; solIn?: bigint } = {}): Promise<Movement> {
  const owner = fixture.owner;
  const usdcAta = await ownerAta(owner, USDC_MINT);
  const wsolAta = await ownerAta(owner, WSOL_MINT);
  const usdcOut = patch.usdcOut ?? BigInt(fixture.quote.inAmount);
  const solIn = patch.solIn ?? BigInt(fixture.quote.outAmount);
  return {
    [owner]: { pre: systemState(1_000_000_000n), post: systemState(1_000_000_000n + solIn - 5_000n) },
    [usdcAta]: { pre: tokenState(USDC_MINT, owner, 10_000_000n), post: tokenState(USDC_MINT, owner, 10_000_000n - usdcOut) },
    [wsolAta]: { pre: null, post: null },
  };
}

/** A stand-in for Jupiter's real tables: only the route's venue accounts (index 13 on). */
function legTables(fixture: JupiterFixture, group: SerializedInstruction[]): AddressesByLookupTableAddress {
  const route = group.find((ix) => ix.programId === JUPITER_PROGRAM_ID)!;
  const lut = fixture.swapInstructions.addressLookupTableAddresses[0] as Address;
  const legs = [...new Set(route.keys.slice(13).map((key) => key.pubkey))].filter((key) => key !== JUPITER_PROGRAM_ID);
  return { [lut]: legs.map((key) => address(key)) };
}

function mockSigner(owner: string) {
  const sent: { messageBytes: Uint8Array }[] = [];
  const signAndSendTransactions = vi.fn(async (transactions: readonly { messageBytes: Uint8Array }[]) => {
    sent.push(...transactions);
    return transactions.map(() => new Uint8Array(64).fill(7));
  });
  const signer = { address: address(owner), signAndSendTransactions } as unknown as TransactionSendingSigner;
  return { signer, signAndSendTransactions, sent };
}

function swapRequest(fixture: JupiterFixture): TradeRequest {
  return { action: "swap", owner: fixture.owner, inputMint: fixture.quote.inputMint, outputMint: fixture.quote.outputMint, inAmount: fixture.quote.inAmount };
}

function swapPrepared(fixture: JupiterFixture, group = fixtureGroup(fixture)): SwapPreparation {
  return {
    ok: true,
    reason: null,
    action: "swap",
    owner: fixture.owner,
    groups: [
      {
        instructions: group,
        addressLookupTableAddresses: fixture.swapInstructions.addressLookupTableAddresses.slice(0, 1),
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
  };
}

const tableGroups = (prepared: SwapPreparation | PositionOpenPreparation): TableGroup[] =>
  prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses }));

async function swapRun(fixture: JupiterFixture, options: { tables?: AddressesByLookupTableAddress; movement?: Movement; sim?: { ok?: boolean; dropPost?: boolean }; group?: SerializedInstruction[] } = {}) {
  const group = options.group ?? fixtureGroup(fixture);
  const prepared = swapPrepared(fixture, group);
  const { signer, signAndSendTransactions, sent } = mockSigner(fixture.owner);
  const simulator = fakeSimulator(options.movement ?? (await honestSwapMovement(fixture)), options.sim);
  const check = phoneCheck(swapRequest(fixture), prepared, { pricesUsd: PRICES, simulate: simulator.simulate });
  const deps = { feePayer: signer, getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => options.tables ?? legTables(fixture, group), check };
  return { prepared, deps, check, signAndSendTransactions, sent, simulator, run: () => signAndSendWithTables(tableGroups(prepared), deps) };
}

// ------------------------------------------------------------------ N1

describe("N1: every account the guard pins is a static key of the compiled message", () => {
  it("a lying phone RPC that reports the owner's destination account inside a Jupiter table cannot move it into the table", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const destination = await ownerAta(fixture.owner, fixture.quote.outputMint);
    const lut = fixture.swapInstructions.addressLookupTableAddresses[0] as Address;
    // What the attacker's RPC says the real table holds: the owner's own destination at index 0.
    const lying: AddressesByLookupTableAddress = { [lut]: [address(destination), ...legTables(fixture, fixtureGroup(fixture))[lut]] };
    const swap = await swapRun(fixture, { tables: lying });
    const compiled = await compileWithTables(tableGroups(swap.prepared), swap.deps);
    expect(compiled[0].staticAccounts).toContain(destination);
    for (const mint of [USDC_MINT, WSOL_MINT]) expect(compiled[0].staticAccounts).toContain(await ownerAta(fixture.owner, mint));
    // The honest route still passes, and the venue legs still compress.
    await expect(swap.run()).resolves.toHaveLength(1);
    expect(compiled[0].staticAccounts.length).toBeLessThan(new Set(fixtureGroup(fixture).flatMap((ix) => ix.keys.map((key) => key.pubkey))).size);
  });

  it("refuses when the destination account is not a static key (resolved from a lookup table)", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture);
    const compiled = await compileWithTables(tableGroups(swap.prepared), swap.deps);
    const destination = await ownerAta(fixture.owner, fixture.quote.outputMint);
    const forged: CompiledForCheck = {
      groups: compiled.map((group) => group.instructions),
      transactionBytes: compiled.map((group) => group.sizeBytes),
      staticAccounts: compiled.map((group) => group.staticAccounts.filter((key) => key !== destination)),
      wireTransactions: compiled.map((group) => group.wireBase64),
    };
    const result = await swap.check(forged);
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/lookup table/) });
    expect(swap.simulator.seen).toHaveLength(0);
  });

  it("refuses when the check is not told the static keys at all", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture);
    const compiled = await compileWithTables(tableGroups(swap.prepared), swap.deps);
    const result = await swap.check({ groups: compiled.map((group) => group.instructions), transactionBytes: compiled.map((group) => group.sizeBytes) } as CompiledForCheck);
    expect(result.ok).toBe(false);
  });
});

// ------------------------------------------------------------------ N4

describe("N4: the phone simulates the exact bytes it hands the wallet and checks what moves", () => {
  it("simulates the very message the wallet receives, watching the owner, wSOL and token accounts", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture);
    await swap.run();
    expect(swap.simulator.seen).toHaveLength(1);
    const { wire, watch } = swap.simulator.seen[0];
    // The wire the phone simulated carries the same message bytes the wallet signer got.
    const wireBytes = Uint8Array.from(Buffer.from(wire, "base64"));
    const messageBytes = swap.sent[0].messageBytes;
    expect(Buffer.from(wireBytes.subarray(wireBytes.length - messageBytes.length)).equals(Buffer.from(messageBytes))).toBe(true);
    expect(watch).toEqual(expect.arrayContaining([fixture.owner, await ownerAta(fixture.owner, WSOL_MINT), await ownerAta(fixture.owner, USDC_MINT)]));
  });

  it("refuses when the phone's simulation fails", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture, { sim: { ok: false } });
    await expect(swap.run()).rejects.toThrow(/simulat/i);
    expect(swap.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses when the node returns no post-state", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture, { sim: { dropPost: true } });
    await expect(swap.run()).rejects.toThrow(/couldn't read what this transaction would move/);
    expect(swap.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses a route the static guard passes but that takes more USDC than asked, even though the server said simulation ok", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const movement = await honestSwapMovement(fixture, { usdcOut: BigInt(fixture.quote.inAmount) * 9n });
    const swap = await swapRun(fixture, { movement });
    await expect(swap.run()).rejects.toThrow(/took more from your wallet than you asked/);
    expect(swap.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses a route that returns less than its minimum", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const movement = await honestSwapMovement(fixture, { solIn: 1_000n });
    const swap = await swapRun(fixture, { movement });
    await expect(swap.run()).rejects.toThrow(/less than its stated minimum/);
  });

  it("refuses a route that drains a token the swap doesn't use (the owner's JitoSOL)", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const jito = await ownerAta(fixture.owner, JITOSOL_MINT);
    const movement = {
      ...(await honestSwapMovement(fixture)),
      [jito]: { pre: tokenState(JITOSOL_MINT, fixture.owner, 5_000_000_000n), post: tokenState(JITOSOL_MINT, fixture.owner, 0n) },
    };
    const swap = await swapRun(fixture, { movement });
    await expect(swap.run()).rejects.toThrow(/token from your wallet that this action doesn't use/);
    expect(swap.simulator.seen[0].watch).toContain(jito);
    expect(swap.signAndSendTransactions).not.toHaveBeenCalled();
  });

  it("refuses without a simulator (fails closed)", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const swap = await swapRun(fixture);
    const check = phoneCheck(swapRequest(fixture), swap.prepared, { pricesUsd: PRICES });
    await expect(signAndSendWithTables(tableGroups(swap.prepared), { ...swap.deps, check })).rejects.toThrow(/simulat/i);
  });
});

// ------------------------------------------------------------------ N2

function ataCreate(owner: PublicKey, mint: PublicKey, program = SPL_TOKEN) {
  return serialize(createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(mint, owner, true, program), owner, mint, program));
}

async function guardSwapGroup(fixture: JupiterFixture, group: SerializedInstruction[]) {
  return guardTrade(
    {
      action: "swap",
      owner: fixture.owner,
      groups: [group],
      transactionBytes: [900],
      inputMint: fixture.quote.inputMint,
      outputMint: fixture.quote.outputMint,
      inAmount: fixture.quote.inAmount,
      quotedOutAmount: fixture.quote.outAmount,
      otherAmountThreshold: fixture.quote.otherAmountThreshold,
      pricesUsd: PRICES,
    },
    KOBBY_TRADE_POLICY,
  );
}

describe("N2: a token-account create is allowed only for a mint the action uses", () => {
  it("refuses owner-paid creates for random (Token-2022) mints in front of an honest swap", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const owner = new PublicKey(fixture.owner);
    const spam = Array.from({ length: 3 }, () => ataCreate(owner, Keypair.generate().publicKey, SPL_2022));
    const result = await guardSwapGroup(fixture, [...spam, ...fixtureGroup(fixture)]);
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/token this action doesn't use/) });
  });

  it("refuses a second create for the same mint", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const owner = new PublicKey(fixture.owner);
    const result = await guardSwapGroup(fixture, [ataCreate(owner, NATIVE_MINT), ...fixtureGroup(fixture)]);
    expect(result.ok).toBe(false);
  });

  it("refuses a create whose account is not the owner's derived token account", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const owner = new PublicKey(fixture.owner);
    const other = Keypair.generate().publicKey;
    const create = serialize(createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(NATIVE_MINT, other, true), owner, NATIVE_MINT));
    const group = fixtureGroup(fixture).filter((ix) => ix.programId !== "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
    const result = await guardSwapGroup(fixture, [create, ...group]);
    expect(result.ok).toBe(false);
  });

  it("still passes the honest swap, whose one create is for the output mint", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    expect(await guardSwapGroup(fixture, fixtureGroup(fixture))).toEqual({ ok: true });
  });
});

// ------------------------------------------------------------------ N3 + width pin

const ACTIVE = -2790;
const WIDTH = 69;
const LOWER = ACTIVE - WIDTH;

async function initBinArray(owner: PublicKey, index: number) {
  const indexBytes = Buffer.alloc(8);
  indexBytes.writeBigInt64LE(BigInt(index));
  const binArray = new PublicKey(await deriveBinArrayPda(POOL.toBase58(), index));
  return serialize(
    new TransactionInstruction({
      programId: DLMM,
      keys: [
        { pubkey: POOL, isSigner: false, isWritable: false },
        { pubkey: binArray, isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([Buffer.from(DLMM_DISCRIMINATORS.initializeBinArray), indexBytes]),
    }),
  );
}

async function openGuard(options: { amountY: bigint; binArrays?: number[]; width?: number; requestWidth?: number; requestedUsd?: number }) {
  const owner = Keypair.generate().publicKey;
  const width = options.width ?? WIDTH;
  const lower = ACTIVE - width;
  const position = new PublicKey(await derivePositionPda(POOL.toBase58(), owner.toBase58(), lower, width));
  const instructions = [
    serialize(computeLimit(300_000)),
    ...(await Promise.all((options.binArrays ?? []).map((index) => initBinArray(owner, index)))),
    serialize(initializePositionPda(owner, position, lower, width)),
    serialize(addLiquidityByStrategy2({ owner, position, amountX: 0n, amountY: options.amountY, activeId: ACTIVE, minBinId: lower, maxBinId: lower + width - 1, strategyByte: PROGRAM_STRATEGY_TYPE.BidAsk })),
    serialize(unwrapSol(owner)),
  ];
  return guardTrade(
    {
      action: "open",
      owner: owner.toBase58(),
      groups: [instructions],
      transactionBytes: [900],
      pool: POOL.toBase58(),
      position: position.toBase58(),
      shape: "BidAsk",
      side: "usdcOnly",
      width: options.requestWidth ?? WIDTH,
      liveActiveBinId: ACTIVE,
      pricesUsd: { ...PRICES, [WSOL_MINT]: 61.4 },
      requestedUsd: options.requestedUsd ?? 50,
    },
    KOBBY_TRADE_POLICY,
  );
}

describe("N3: non-refundable price-range rent counts against the cap and is bounded", () => {
  it("pins the rent constant to the SDK's BIN_ARRAY_FEE", () => {
    const source = readFileSync(fileURLToPath(new URL("../node_modules/@meteora-ag/dlmm/dist/index.js", import.meta.url)), "utf8");
    const fee = Number(/var BIN_ARRAY_FEE = ([\d.]+);/.exec(source)?.[1]);
    expect(BIN_ARRAY_RENT_LAMPORTS).toBe(Math.round(fee * 1e9));
  });

  it("refuses two new price-range accounts (about 0.14 SOL that never comes back)", async () => {
    expect(2 * BIN_ARRAY_RENT_LAMPORTS).toBeGreaterThan(MAX_NON_REFUNDABLE_RENT_LAMPORTS);
    const index = binArrayIndex(LOWER);
    const result = await openGuard({ amountY: 20_000_000n, binArrays: [index, index + 1] });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/rent that doesn't come back/) });
  });

  it("counts one price-range account's rent toward the $50 cap", async () => {
    const index = binArrayIndex(LOWER);
    // $48 deposit + about $4.39 of rent = over $50.
    const over = await openGuard({ amountY: 48_000_000n, binArrays: [index] });
    expect(over).toMatchObject({ ok: false, reason: expect.stringMatching(/worth more than \$50\.00/) });
    const under = await openGuard({ amountY: 40_000_000n, binArrays: [index] });
    expect(under).toEqual({ ok: true });
  });
});

describe("N3: the review shows the rent that doesn't come back, from the phone's own compile", () => {
  it("states the amount in SOL and dollars, explains, and does not advise", () => {
    const line = lostRentLine(1, 61.4);
    expect(line).toMatch(/1 new price-range account.*0\.071 SOL \(about \$4\.39\).*doesn't come back.*\$50 limit/);
    expect(line).not.toMatch(/\bbest\b|for you|recommend|\bsafe|guarantee|14%/i);
    expect(lostRentLine(0, 61.4)).toBeNull();
  });
});

describe("ARCH LOW: the open's width is pinned to the request", () => {
  it("refuses a 1-bin position when the user asked for 69", async () => {
    const result = await openGuard({ amountY: 20_000_000n, width: 1 });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/width/) });
  });

  it("refuses when the request carries no width", async () => {
    const result = await openGuard({ amountY: 20_000_000n, requestWidth: Number.NaN });
    expect(result.ok).toBe(false);
  });

  it("passes the 69-bin position the user asked for", async () => {
    expect(await openGuard({ amountY: 20_000_000n })).toEqual({ ok: true });
  });
});

// ------------------------------------------------------------------ N5

async function landedFrom(fixture: JupiterFixture, mutate?: (message: Parameters<typeof compileTransaction>[0]) => Parameters<typeof compileTransaction>[0]) {
  const swap = await swapRun(fixture);
  const [sent] = await swap.run();
  const compiled = await compileWithTables(tableGroups(swap.prepared), swap.deps);
  const message = mutate ? mutate(compiled[0].message) : compiled[0].message;
  const transactionBase64 = b64.decode(getTransactionEncoder().encode(compileTransaction(message)));
  return { sent, transactionBase64, compiled: compiled[0], swap };
}

async function honestMeta(fixture: JupiterFixture, staticAccounts: readonly string[], loaded: { writable: string[]; readonly: string[] }, patch: { usdcOut?: bigint } = {}) {
  const keys = [...staticAccounts, ...loaded.writable, ...loaded.readonly];
  const owner = fixture.owner;
  const usdcAta = await ownerAta(owner, USDC_MINT);
  const pre = keys.map(() => 0n);
  const post = keys.map(() => 0n);
  const ownerAt = keys.indexOf(owner);
  pre[ownerAt] = 1_000_000_000n;
  post[ownerAt] = 1_000_000_000n + BigInt(fixture.quote.outAmount) - 5_000n;
  const usdcAt = keys.indexOf(usdcAta);
  pre[usdcAt] = RENT;
  post[usdcAt] = RENT;
  const usdcOut = patch.usdcOut ?? BigInt(fixture.quote.inAmount);
  return {
    err: null,
    preBalances: pre,
    postBalances: post,
    preTokenBalances: [{ accountIndex: usdcAt, mint: USDC_MINT, owner, amount: "10000000" }],
    postTokenBalances: [{ accountIndex: usdcAt, mint: USDC_MINT, owner, amount: (10_000_000n - usdcOut).toString() }],
    loadedAddresses: loaded,
  };
}

describe("N5: after landing, the phone checks the wallet sent the message it guarded", () => {
  it("matches an unchanged landed transaction whose balances obey the rule", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const { sent, transactionBase64, compiled } = await landedFrom(fixture);
    const landed: LandedTransaction = { transactionBase64, meta: await honestMeta(fixture, compiled.staticAccounts, compiled.loaded) };
    const result = await verifyLanded({ request: swapRequest(fixture), prepared: swapPrepared(fixture), expected: sent.expected, landed });
    expect(result).toMatchObject({ ok: true, problems: [], computeBudget: [] });
  });

  it("never says a failed transaction matched: meta.err makes it a failure", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const { sent, transactionBase64, compiled } = await landedFrom(fixture);
    const meta = { ...(await honestMeta(fixture, compiled.staticAccounts, compiled.loaded)), err: { InstructionError: [2, "Custom"] } };
    const result = await verifyLanded({ request: swapRequest(fixture), prepared: swapPrepared(fixture), expected: sent.expected, landed: { transactionBase64, meta } });
    expect(result.ok).toBe(false);
    expect(result.problems.join(" ")).toMatch(/failed on chain/);
  });

  it("tolerates a compute-budget instruction the wallet added, and reports it", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const price: Instruction = { programAddress: address(COMPUTE_BUDGET_PROGRAM_ID), data: Uint8Array.from([3, 0x10, 0x27, 0, 0, 0, 0, 0, 0]) };
    const { sent, transactionBase64, compiled } = await landedFrom(fixture, (message) => prependTransactionMessageInstruction(price, message as never) as never);
    const landed: LandedTransaction = { transactionBase64, meta: await honestMeta(fixture, compiled.staticAccounts, compiled.loaded) };
    const result = await verifyLanded({ request: swapRequest(fixture), prepared: swapPrepared(fixture), expected: sent.expected, landed });
    expect(result.ok).toBe(true);
    expect(result.computeBudget.length).toBeGreaterThan(0);
  });

  it("flags any other instruction the wallet added", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const memo: Instruction = { programAddress: address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), data: Uint8Array.from([104, 105]) };
    const { sent, transactionBase64, compiled } = await landedFrom(fixture, (message) => appendTransactionMessageInstruction(memo, message as never) as never);
    const keys = [...compiled.staticAccounts, "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"];
    const meta = await honestMeta(fixture, keys, compiled.loaded);
    const result = await verifyLanded({ request: swapRequest(fixture), prepared: swapPrepared(fixture), expected: sent.expected, landed: { transactionBase64, meta } });
    expect(result.ok).toBe(false);
    expect(result.problems.join(" ")).toMatch(/not the one Plunko checked/);
  });

  it("flags changed instruction data", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const { sent, transactionBase64, compiled } = await landedFrom(fixture, (message) => {
      const instructions = message.instructions.map((ix) =>
        ix.programAddress === JUPITER_PROGRAM_ID ? { ...ix, data: Uint8Array.from([...(ix.data ?? []).slice(0, -1), 99]) } : ix,
      );
      return { ...message, instructions } as never;
    });
    const result = await verifyLanded({
      request: swapRequest(fixture),
      prepared: swapPrepared(fixture),
      expected: sent.expected,
      landed: { transactionBase64, meta: await honestMeta(fixture, compiled.staticAccounts, compiled.loaded) },
    });
    expect(result.ok).toBe(false);
  });

  it("flags landed balances that break the rule (more USDC left than asked)", async () => {
    const fixture = loadJupiterFixture("usdc-sol");
    const { sent, transactionBase64, compiled } = await landedFrom(fixture);
    const meta = await honestMeta(fixture, compiled.staticAccounts, compiled.loaded, { usdcOut: 5_000_000n });
    const result = await verifyLanded({ request: swapRequest(fixture), prepared: swapPrepared(fixture), expected: sent.expected, landed: { transactionBase64, meta } });
    expect(result.ok).toBe(false);
    expect(result.problems.join(" ")).toMatch(/On chain the swap took more/);
  });
});

// ------------------------------------------------------------------ N6

describe("N6: the price yardstick refuses a future time and a USDC off its peg", () => {
  const NOW = 1_796_587_000_000;
  const body = (patch: Record<string, unknown> = {}) => ({
    solana: { usd: 62, last_updated_at: NOW / 1000 - 30 },
    "jito-staked-sol": { usd: 81, last_updated_at: NOW / 1000 - 30 },
    "usd-coin": { usd: 1.0, last_updated_at: NOW / 1000 - 30 },
    ...patch,
  });
  const fetchOf = (value: unknown) => vi.fn(async () => ({ ok: true, status: 200, json: async () => value }));

  it("refuses a last_updated_at in the future", async () => {
    await expect(readDevicePrices(fetchOf(body({ solana: { usd: 62, last_updated_at: NOW / 1000 + 600 } })), NOW)).rejects.toThrow(DevicePriceError);
  });

  it("refuses when CoinGecko puts USDC outside 0.98 to 1.02, and keeps USDC at $1 otherwise", async () => {
    await expect(readDevicePrices(fetchOf(body({ "usd-coin": { usd: 0.97, last_updated_at: NOW / 1000 } })), NOW)).rejects.toThrow(DevicePriceError);
    await expect(readDevicePrices(fetchOf(body({ "usd-coin": { usd: 1.03, last_updated_at: NOW / 1000 } })), NOW)).rejects.toThrow(DevicePriceError);
    await expect(readDevicePrices(fetchOf(body({ "usd-coin": undefined })), NOW)).rejects.toThrow(DevicePriceError);
    const ok = await readDevicePrices(fetchOf(body({ "usd-coin": { usd: 1.015, last_updated_at: NOW / 1000 } })), NOW);
    expect(ok.usd[USDC_MINT]).toBe(1);
  });
});

// ------------------------------------------------------------------ ARCH LOW + copy

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

describe("ARCH LOW: no screen can reach an unguarded signing path", () => {
  it("the wallet context has no instruction-list signAndSend and never calls sendTransactions", () => {
    expect(read("lib/wallet/types.ts")).not.toMatch(/signAndSend:\s*\(instructions/);
    for (const file of ["lib/wallet/wallet-provider.native.tsx", "lib/wallet/wallet-provider.tsx"]) {
      const source = read(file);
      expect(source).not.toMatch(/sendTransactions\(/);
      expect(source).not.toMatch(/\bsignAndSend\b(?!WithTables)/);
    }
  });

  it("the claim screen signs through the checked path", () => {
    const source = read("app/claim/[protocol]/[pool]/[position].tsx");
    expect(source).not.toMatch(/wallet\.signAndSend\(/);
    expect(source).toMatch(/signAndSendWithTables/);
  });
});

describe("copy: no banned words in the claim service", () => {
  it("does not say 'safe'", () => {
    expect(read("server/services/claims.ts")).not.toMatch(/\bsafe(ly|st)?\b/i);
  });
});
