import { AddressLookupTableAccount, ComputeBudgetProgram, Keypair, PublicKey, type Connection, type VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { ownerAta } from "../lib/wallet/trade-guard";
import { jupiterEndpoint, prepareSwap, type FetchLike, type SwapInput } from "../server/services/swap";
import type { TradeEnv } from "../server/services/trade-config";
import { computeLimitFrom } from "../server/services/trade-simulate";
import { JITOSOL_MINT, MAX_TRANSACTION_BYTES, USDC_MINT, WSOL_MINT } from "../shared/trade";
import type { TradePrices } from "../server/services/trade-price";
import { loadJupiterFixture, routeArgsBytes, withAppended, withRouteTail, type JupiterFixture } from "./helpers/trade-builders";
import { swapLedger, type Ledger } from "./helpers/trade-ledger";

const PRICES: TradePrices = { usd: { [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9, [USDC_MINT]: 1 }, source: "test", fetchedAt: "" };

type Call = { url: string; body: Record<string, unknown> | null; headers: Record<string, string> };

/** Serves Jupiter responses in order: each entry is one quote + swap-instructions pair. */
function fakeJupiter(responses: Array<{ quote: unknown; swapInstructions: unknown }>) {
  const calls: Call[] = [];
  let quoteIndex = -1;
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null, headers: init?.headers ?? {} });
    if (url.includes("/swap/v1/quote")) {
      quoteIndex += 1;
      const entry = responses[Math.min(quoteIndex, responses.length - 1)];
      return { ok: true, status: 200, json: async () => structuredClone(entry.quote) };
    }
    if (url.includes("/swap/v1/swap-instructions")) {
      const entry = responses[Math.min(quoteIndex, responses.length - 1)];
      return { ok: true, status: 200, json: async () => structuredClone(entry.swapInstructions) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls };
}

type SimCall = { computeLimit: number | null };

/** A node that resolves every route table, simulates with `units`, and quotes `fees` in order. */
function fakeConnection(fixtures: JupiterFixture[], options: { units?: number; fees?: number[]; err?: unknown; ledger?: Ledger } = {}) {
  const ledger = options.ledger ?? swapLedger(fixtures[0]);
  const sims: SimCall[] = [];
  const fees = options.fees ?? [190_660, 10_258];
  let feeCall = 0;
  const tables = new Map<string, AddressLookupTableAccount>();
  for (const fixture of fixtures) {
    const built = fixture.swapInstructions;
    const keys = new Set<string>();
    for (const ix of [...built.setupInstructions, built.swapInstruction, ...(built.cleanupInstruction ? [built.cleanupInstruction] : [])]) {
      for (const account of ix.accounts) if (!account.isSigner) keys.add(account.pubkey);
    }
    for (const address of built.addressLookupTableAddresses) {
      tables.set(
        address,
        new AddressLookupTableAccount({
          key: new PublicKey(address),
          state: { deactivationSlot: BigInt("18446744073709551615"), lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses: [...keys].map((key) => new PublicKey(key)) },
        }),
      );
    }
  }
  const connection = {
    async getAddressLookupTable(key: PublicKey) {
      return { context: { slot: 1 }, value: tables.get(key.toBase58()) ?? null };
    },
    async getLatestBlockhash() {
      return { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 };
    },
    async getMultipleAccountsInfo(keys: PublicKey[]) {
      return ledger.getMultiple(keys);
    },
    async simulateTransaction(transaction: VersionedTransaction, config?: { accounts?: { addresses: string[] } }) {
      const message = transaction.message;
      const keys = message.staticAccountKeys;
      const limit = message.compiledInstructions
        .filter((ix) => keys[ix.programIdIndex].equals(ComputeBudgetProgram.programId) && ix.data[0] === 2)
        .map((ix) => Buffer.from(ix.data).readUInt32LE(1))[0];
      sims.push({ computeLimit: limit ?? null });
      return {
        context: { slot: 1 },
        value: { err: options.err ?? null, logs: ["Program log: ok"], unitsConsumed: options.units ?? 51_359, accounts: ledger.simulated(config?.accounts?.addresses) },
      };
    },
    async getFeeForMessage() {
      const value = fees[Math.min(feeCall, fees.length - 1)];
      feeCall += 1;
      return { context: { slot: 1 }, value };
    },
  } as unknown as Connection;
  return { connection, sims };
}

const usdcSol = loadJupiterFixture("usdc-sol");
const solUsdc = loadJupiterFixture("sol-usdc");
const jito = loadJupiterFixture("usdc-jitosol");

function input(fixture: JupiterFixture, patch: Partial<SwapInput> = {}): SwapInput {
  const from = fixture.quote.inputMint === USDC_MINT ? "USDC" : "SOL";
  const to = fixture.quote.outputMint === USDC_MINT ? "USDC" : fixture === jito ? "JitoSOL" : "SOL";
  const amountUi = from === "USDC" ? Number(fixture.quote.inAmount) / 1e6 : Number(fixture.quote.inAmount) / 1e9;
  return { owner: fixture.owner, from, to, amountUi, ...patch } as SwapInput;
}

function deps(
  fixture: JupiterFixture,
  env: TradeEnv = {},
  extra: Parameters<typeof fakeConnection>[1] = {},
  responses?: Array<{ quote: unknown; swapInstructions: unknown }>,
  prices: () => Promise<TradePrices> = async () => PRICES,
) {
  const jupiter = fakeJupiter(responses ?? [{ quote: fixture.quote, swapInstructions: fixture.swapInstructions }]);
  const rpc = fakeConnection([fixture], extra);
  return { deps: { fetch: jupiter.fetch, connection: rpc.connection, env, prices }, calls: jupiter.calls, sims: rpc.sims };
}

/** The JitoSOL fixture with the wallet taken out of its route leg: a route Plunko can check. */
function cleanJito(): JupiterFixture {
  const copy = structuredClone(jito);
  const accounts = copy.swapInstructions.swapInstruction.accounts;
  accounts.forEach((account, index) => {
    if (index >= 13 && account.pubkey === copy.owner) accounts[index] = { ...account, pubkey: Keypair.generate().publicKey.toBase58() };
  });
  return copy;
}

describe("prepareSwap", () => {
  it("prepares a recorded USDC->SOL route, sized and re-simulated", async () => {
    const { deps: d, calls, sims } = deps(usdcSol);
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toBeNull();
    expect(result.ok).toBe(true);
    const quoteUrl = new URL(calls[0].url);
    expect(quoteUrl.searchParams.get("slippageBps")).toBe("50");
    expect(quoteUrl.searchParams.get("maxAccounts")).toBe("32");
    expect(quoteUrl.searchParams.has("platformFeeBps")).toBe(false);
    expect(calls[1].body?.useSharedAccounts).toBe(true);
    expect(calls[1].body).not.toHaveProperty("feeAccount");
    // Probe at the ceiling, then the final message with the sized limit is simulated again.
    expect(sims.map((sim) => sim.computeLimit)).toEqual([1_400_000, computeLimitFrom(51_359)]);
    expect(result.groups[0].simulation?.feeLamports).toBe(10_258);
    expect(result.groups[0].sizeBytes).toBeGreaterThan(0);
    expect(result.groups[0].sizeBytes).toBeLessThanOrEqual(MAX_TRANSACTION_BYTES);
    expect(result.quote?.platformFeeBps).toBe(0);
    expect(result.valueUsd).toBe(1);
  });

  it("prepares a recorded SOL->USDC route (wrap + unwrap)", async () => {
    const { deps: d } = deps(solUsdc);
    const result = await prepareSwap(input(solUsdc), d);
    expect(result.reason).toBeNull();
  });

  it("refuses $50.01 of USDC before Jupiter is asked", async () => {
    const { deps: d, calls } = deps(usdcSol);
    const result = await prepareSwap(input(usdcSol, { amountUi: 50.01 }), d);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/at most \$50.00/);
    expect(calls).toHaveLength(0);
  });

  it("refuses a pair Plunko doesn't offer before Jupiter is asked", async () => {
    const { deps: d, calls } = deps(usdcSol);
    const result = await prepareSwap({ owner: usdcSol.owner, from: "SOL", to: "JitoSOL", amountUi: 0.1 }, d);
    expect(result.reason).toMatch(/doesn't offer this swap/);
    expect(calls).toHaveLength(0);
  });

  it("refuses a route that does not simulate", async () => {
    const { deps: d } = deps(usdcSol, {}, { err: { InstructionError: [2, { Custom: 6001 }] } });
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/did not simulate cleanly/);
  });

  it("re-quotes once without the route's venues when a leg names the wallet", async () => {
    const clean = cleanJito();
    const jupiter = fakeJupiter([
      { quote: jito.quote, swapInstructions: jito.swapInstructions },
      { quote: clean.quote, swapInstructions: clean.swapInstructions },
    ]);
    const rpc = fakeConnection([clean]);
    const result = await prepareSwap(input(jito), { fetch: jupiter.fetch, connection: rpc.connection, env: {}, prices: async () => PRICES });
    expect(result.reason).toBeNull();
    const quotes = jupiter.calls.filter((call) => call.url.includes("/quote"));
    expect(quotes).toHaveLength(2);
    expect(new URL(quotes[0].url).searchParams.has("excludeDexes")).toBe(false);
    expect(new URL(quotes[1].url).searchParams.get("excludeDexes")).toBe("Raydium CLMM,Manifest");
  });

  it("refuses when the re-quoted route names the wallet too", async () => {
    const jupiter = fakeJupiter([{ quote: jito.quote, swapInstructions: jito.swapInstructions }]);
    const rpc = fakeConnection([jito]);
    const result = await prepareSwap(input(jito), { fetch: jupiter.fetch, connection: rpc.connection, env: {}, prices: async () => PRICES });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/route step names your wallet directly/);
    expect(jupiter.calls.filter((call) => call.url.includes("/quote"))).toHaveLength(2);
    expect(rpc.sims).toHaveLength(0);
  });
});

describe("round-1 findings, end to end through prepareSwap", () => {
  it("refuses a Jupiter response whose route carries forged arguments with an honest tail appended", async () => {
    const forged = structuredClone(usdcSol);
    const route = forged.swapInstructions.swapInstruction;
    const front = withRouteTail({ programId: route.programId, keys: route.accounts, data: route.data }, { inAmount: 10_000_000_000n, slippageBps: 10_000 });
    const honest = routeArgsBytes({ inAmount: 1_000_000n, quotedOut: BigInt(usdcSol.quote.outAmount), slippageBps: 50, platformFeeBps: 0 });
    route.data = withAppended(front, honest).data;
    const { deps: d, sims } = deps(forged);
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/longer than its arguments/);
    expect(sims).toHaveLength(0);
  });

  it("refuses a plain `route` response", async () => {
    const plain = loadJupiterFixture("usdc-sol-route");
    const { deps: d } = deps(plain);
    const result = await prepareSwap(input(plain), d);
    expect(result.reason).toMatch(/shared-accounts/);
  });

  it("caps a SOL input with the independent price before Jupiter is asked", async () => {
    const { deps: d, calls } = deps(solUsdc);
    const result = await prepareSwap(input(solUsdc, { amountUi: 1 }), d); // 1 SOL at $61.50
    expect(result.reason).toMatch(/at most \$50.00/);
    expect(calls).toHaveLength(0);
  });

  it("refuses when no independent price can be read, before Jupiter is asked", async () => {
    const { deps: d, calls } = deps(usdcSol, {}, {}, undefined, async () => {
      throw new Error("CoinGecko returned 429.");
    });
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toMatch(/independent market price/);
    expect(calls).toHaveLength(0);
  });

  it("refuses a quote more than 2% away from the independent price", async () => {
    const { deps: d } = deps(usdcSol, {}, {}, undefined, async () => ({ ...PRICES, usd: { ...PRICES.usd, [WSOL_MINT]: 70 } }));
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toMatch(/2%/);
  });

  it("values the swap with the independent price, not Jupiter's swapUsdValue", async () => {
    const { deps: d } = deps(solUsdc);
    const result = await prepareSwap(input(solUsdc), d);
    expect(result.valueUsd).toBeCloseTo(0.615, 3);
  });

  it("refuses a simulation that takes more of the input than declared", async () => {
    const { deps: d } = deps(usdcSol, {}, { ledger: swapLedger(usdcSol, { inDebit: 2_000_000n }) });
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toMatch(/took more from your wallet than you asked/);
  });

  it("refuses a simulation that returns less than the declared minimum", async () => {
    const { deps: d } = deps(solUsdc, {}, { ledger: swapLedger(solUsdc, { outCredit: 600_000n }) });
    const result = await prepareSwap(input(solUsdc), d);
    expect(result.reason).toMatch(/less than its stated minimum/);
  });

  it("refuses a simulation that takes more SOL than the SOL input", async () => {
    const { deps: d } = deps(solUsdc, {}, { ledger: swapLedger(solUsdc, { extraSolSpent: 10_000_000 }) });
    const result = await prepareSwap(input(solUsdc), d);
    expect(result.reason).toMatch(/took more SOL from your wallet/);
  });

  it("refuses when the node returns no post-state for the watched accounts", async () => {
    const ledger = swapLedger(usdcSol);
    ledger.ignoreAccountsOption = true;
    const { deps: d } = deps(usdcSol, {}, { ledger });
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toMatch(/couldn't read what this transaction would move/);
  });
});

describe("swap fee path", () => {
  const feeOwner = Keypair.generate().publicKey.toBase58();

  async function feeFixture(): Promise<JupiterFixture> {
    const copy = structuredClone(usdcSol);
    copy.quote.platformFee = { amount: "2000", feeBps: 20 };
    const route = copy.swapInstructions.swapInstruction;
    const patched = withRouteTail({ programId: route.programId, keys: route.accounts, data: route.data }, { platformFeeBps: 20 });
    route.data = patched.data;
    route.accounts[9] = { pubkey: await ownerAta(feeOwner, USDC_MINT), isSigner: false, isWritable: true };
    return copy;
  }

  it("asks Jupiter for the declared fee into the fee owner's USDC account", async () => {
    const fixture = await feeFixture();
    const { deps: d, calls } = deps(fixture, { KOBBY_FEE_BPS: "20", KOBBY_FEE_OWNER: feeOwner });
    const result = await prepareSwap(input(fixture), d);
    expect(result.reason).toBeNull();
    expect(new URL(calls[0].url).searchParams.get("platformFeeBps")).toBe("20");
    expect(calls[1].body?.feeAccount).toBe(await ownerAta(feeOwner, USDC_MINT));
    expect(result.quote?.platformFeeBps).toBe(20);
  });

  it("refuses a quote whose fee differs from the declared one", async () => {
    const { deps: d } = deps(usdcSol, { KOBBY_FEE_BPS: "20", KOBBY_FEE_OWNER: feeOwner });
    const result = await prepareSwap(input(usdcSol), d);
    expect(result.reason).toMatch(/different fee than Plunko declared/);
  });

  it("refuses to prepare when the fee setting is broken", async () => {
    for (const env of [{ KOBBY_FEE_BPS: "abc" }, { KOBBY_FEE_BPS: "20" }, { KOBBY_FEE_BPS: "500", KOBBY_FEE_OWNER: feeOwner }]) {
      const { deps: d, calls } = deps(usdcSol, env);
      const result = await prepareSwap(input(usdcSol), d);
      expect(result.ok, JSON.stringify(env)).toBe(false);
      expect(result.reason).toMatch(/fee/);
      expect(calls).toHaveLength(0);
    }
  });
});

describe("swap switches and the Jupiter key", () => {
  it("is off when KOBBY_TRADE is off, and a per-action override turns it back on", async () => {
    const off = deps(usdcSol, { KOBBY_TRADE: "off" });
    expect((await prepareSwap(input(usdcSol), off.deps)).reason).toMatch(/switched off/);
    expect(off.calls).toHaveLength(0);
    const on = deps(usdcSol, { KOBBY_TRADE: "off", KOBBY_TRADE_SWAP: "on" });
    expect((await prepareSwap(input(usdcSol), on.deps)).ok).toBe(true);
    const swapOff = deps(usdcSol, { KOBBY_TRADE_SWAP: "0" });
    expect((await prepareSwap(input(usdcSol), swapOff.deps)).reason).toMatch(/switched off/);
  });

  it("sends the key only to api.jup.ag over https", async () => {
    expect(jupiterEndpoint({})).toEqual({ base: "https://lite-api.jup.ag", headers: { accept: "application/json" } });
    expect(jupiterEndpoint({ JUPITER_API_KEY: "k" }).headers["x-api-key"]).toBe("k");
    expect(jupiterEndpoint({ JUPITER_API_KEY: "k" }).base).toBe("https://api.jup.ag");
    expect(jupiterEndpoint({ JUPITER_API_KEY: "k", JUPITER_API_BASE: "https://lite-api.jup.ag" }).headers).not.toHaveProperty("x-api-key");
    expect(() => jupiterEndpoint({ JUPITER_API_KEY: "k", JUPITER_API_BASE: "https://evil.example" })).toThrow(/not configured correctly/);
    expect(() => jupiterEndpoint({ JUPITER_API_BASE: "http://api.jup.ag" })).toThrow(/not configured correctly/);

    const { deps: d, calls } = deps(usdcSol, { JUPITER_API_KEY: "test-key" });
    await prepareSwap(input(usdcSol), d);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(new URL(call.url).hostname).toBe("api.jup.ag");
      expect(call.headers["x-api-key"]).toBe("test-key");
    }
    const refused = deps(usdcSol, { JUPITER_API_KEY: "test-key", JUPITER_API_BASE: "https://evil.example" });
    const result = await prepareSwap(input(usdcSol), refused.deps);
    expect(result.ok).toBe(false);
    expect(refused.calls).toHaveLength(0);
    expect(JSON.stringify(result)).not.toContain("test-key");
  });
});
