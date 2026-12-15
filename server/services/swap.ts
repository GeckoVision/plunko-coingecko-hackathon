import { PublicKey, type Connection } from "@solana/web3.js";

import {
  isSwapPair,
  SWAP_MAX_ACCOUNTS,
  SWAP_SLIPPAGE_BPS,
  TRADE_TOKENS,
  USDC_MINT,
  WSOL_MINT,
  type SwapPreparation,
  type SwapQuoteSummary,
  type TradeGroup,
  type TradeToken,
} from "../../shared/trade";
import type { SerializedInstruction } from "../../shared/portfolio";
import { guardTrade, JUPITER_PROGRAM_ID, ownerAta } from "../../lib/wallet/trade-guard";
import { publicErrorMessage, UserFacingError } from "../_core/errors";
import { assertPublicKey, getConnection } from "./solana";
import { swapBalanceProblem, watchList, type OwnerAccounts } from "../../lib/wallet/trade-balances";
import {
  overCap,
  overCapReason,
  serverTradePolicy,
  TRADE_OFF_REASON,
  tradeEnabled,
  tradeFee,
  TradeFeeConfigError,
  tradeMaxUsd,
  type TradeFee,
  type TradeEnv,
} from "./trade-config";
import { fetchTradePrices, PRICE_UNAVAILABLE, type FetchLike, type TradePrices } from "./trade-price";
import {
  deserializeInstruction,
  loadLookupTables,
  serializeInstruction,
  simulationFailureReason,
  sizeAndSimulate,
  transactionSize,
} from "./trade-simulate";

/**
 * Jupiter swap, prepared as UNSIGNED instructions and simulated. `/swap/v1/quote` then
 * `/swap/v1/swap-instructions`; the phone's wallet signs and sends.
 *
 * Keyless lite API by default. When JUPITER_API_KEY is set the server uses api.jup.ag and
 * sends the key as `x-api-key`; the key never leaves the server and is never logged.
 *
 * Fee: KOBBY_FEE_BPS (default 0) is passed as `platformFeeBps` and taken on the USDC leg into
 * KOBBY_FEE_OWNER's USDC account (`feeAccount`). The guard checks the instruction carries
 * exactly that rate and that account.
 *
 * A shared-accounts route whose venue step names the wallet itself is re-quoted once with the
 * route's venues excluded (`excludeDexes`); if the second route does it too, Plunko refuses.
 * A plain `route` is refused by the guard (see checkJupiter there).
 *
 * Value and the cap are measured with an independent price (trade-price.ts), never with the
 * quote's own numbers; a quote more than 2% from it is refused. The final message is simulated
 * with the owner's accounts watched, and refused when more leaves than the declared input or
 * less arrives than the declared minimum (lib/wallet/trade-balances.ts).
 */

const LITE_BASE = "https://lite-api.jup.ag";
const KEYED_BASE = "https://api.jup.ag";
const ALLOWED_HOSTS = new Set(["lite-api.jup.ag", "api.jup.ag"]);
/** Jupiter's own priority-fee estimate, capped well inside the guard's 0.0005 SOL ceiling. */
const MAX_PRIORITY_LAMPORTS = 100_000;
const SIMULATION_FAILED =
  "The swap did not simulate cleanly, so Plunko won't ask your wallet to sign it. Nothing was sent.";
const OWNER_IN_LEGS = "A route step names your wallet directly";

export type { FetchLike };

export type SwapDeps = {
  fetch: FetchLike;
  connection: Connection;
  env: TradeEnv;
  /** Independent USD prices; defaults to CoinGecko through `fetch`. */
  prices?: () => Promise<TradePrices>;
};

export function defaultSwapDeps(): SwapDeps {
  const fetch = globalThis.fetch as unknown as FetchLike;
  return { fetch, connection: getConnection(), env: process.env, prices: () => fetchTradePrices(fetch, process.env) };
}

export function jupiterEndpoint(env: TradeEnv): { base: string; headers: Record<string, string> } {
  const key = env.JUPITER_API_KEY?.trim();
  const configured = env.JUPITER_API_BASE?.trim();
  const base = (configured || (key ? KEYED_BASE : LITE_BASE)).replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new UserFacingError("swapNotConfigured");
  }
  // Only Jupiter's own hosts, over https: the key must never be sent anywhere else.
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new UserFacingError("swapNotConfigured");
  }
  const headers: Record<string, string> = { accept: "application/json" };
  if (key && url.hostname === "api.jup.ag") headers["x-api-key"] = key;
  return { base, headers };
}

type JupiterInstruction = { programId: string; accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>; data: string };

type JupiterQuote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  platformFee: { feeBps?: number } | null;
  swapUsdValue?: string;
  routePlan: Array<{ swapInfo: { label?: string } }>;
};

type JupiterSwapInstructions = {
  tokenLedgerInstruction: JupiterInstruction | null;
  computeBudgetInstructions: JupiterInstruction[];
  setupInstructions: JupiterInstruction[];
  swapInstruction: JupiterInstruction;
  cleanupInstruction: JupiterInstruction | null;
  otherInstructions: JupiterInstruction[];
  addressLookupTableAddresses: string[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asQuote(value: unknown): JupiterQuote {
  if (
    !isObject(value) ||
    typeof value.inAmount !== "string" ||
    typeof value.outAmount !== "string" ||
    typeof value.otherAmountThreshold !== "string" ||
    typeof value.inputMint !== "string" ||
    typeof value.outputMint !== "string" ||
    !Array.isArray(value.routePlan)
  ) {
    throw new UserFacingError("swapQuoteUnreadable");
  }
  return value as unknown as JupiterQuote;
}

function isInstruction(value: unknown): value is JupiterInstruction {
  return (
    isObject(value) &&
    typeof value.programId === "string" &&
    typeof value.data === "string" &&
    Array.isArray(value.accounts) &&
    value.accounts.every(
      (account) =>
        isObject(account) &&
        typeof account.pubkey === "string" &&
        typeof account.isSigner === "boolean" &&
        typeof account.isWritable === "boolean",
    )
  );
}

function asSwapInstructions(value: unknown): JupiterSwapInstructions {
  if (!isObject(value) || !isInstruction(value.swapInstruction)) {
    throw new UserFacingError("swapInstructionsUnreadable");
  }
  const lists = ["computeBudgetInstructions", "setupInstructions", "otherInstructions"] as const;
  for (const list of lists) {
    const entries = value[list] ?? [];
    if (!Array.isArray(entries) || !entries.every(isInstruction)) {
      throw new UserFacingError("swapInstructionsUnreadable");
    }
  }
  if (value.cleanupInstruction != null && !isInstruction(value.cleanupInstruction)) {
    throw new UserFacingError("swapInstructionsUnreadable");
  }
  const tables = value.addressLookupTableAddresses ?? [];
  if (!Array.isArray(tables) || !tables.every((entry) => typeof entry === "string") || tables.length > 4) {
    throw new UserFacingError("swapLookupUnreadable");
  }
  return value as unknown as JupiterSwapInstructions;
}

function toSerialized(instruction: JupiterInstruction): SerializedInstruction {
  return {
    programId: instruction.programId,
    keys: instruction.accounts.map((account) => ({
      pubkey: account.pubkey,
      isSigner: account.isSigner,
      isWritable: account.isWritable,
    })),
    data: instruction.data,
  };
}

function failure(reason: string, extra: Partial<SwapPreparation> = {}): SwapPreparation {
  return {
    ok: false,
    reason,
    action: "swap",
    owner: null,
    groups: [],
    valueUsd: null,
    capUsd: tradeMaxUsd(),
    preparedAt: new Date().toISOString(),
    source: null,
    from: null,
    to: null,
    quote: null,
    ...extra,
  };
}

/** What the swap spends in dollars, at the independent price (never the quote's own value). */
export function swapValueUsd(from: TradeToken, atomicIn: bigint, prices: TradePrices): number {
  const token = TRADE_TOKENS[from];
  const price = token.mint === USDC_MINT ? 1 : prices.usd[token.mint];
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) throw new UserFacingError("swapPriceUnavailable");
  return (Number(atomicIn) / 10 ** token.decimals) * price;
}

async function ownerAccounts(owner: string, from: TradeToken, to: TradeToken): Promise<OwnerAccounts> {
  const tokenAtas: Record<string, string> = {};
  for (const token of [from, to]) {
    const mint = TRADE_TOKENS[token].mint;
    if (mint !== WSOL_MINT) tokenAtas[mint] = await ownerAta(owner, mint);
  }
  return { owner, wsolAta: await ownerAta(owner, WSOL_MINT), tokenAtas };
}

export function toAtomic(amountUi: number, decimals: number): bigint {
  if (!Number.isFinite(amountUi) || amountUi <= 0) throw new UserFacingError("swapAmountZero");
  const atomic = BigInt(Math.floor(amountUi * 10 ** decimals + 1e-6));
  if (atomic <= 0n) throw new UserFacingError("swapAmountTooSmall");
  return atomic;
}

export type SwapInput = { owner: string; from: TradeToken; to: TradeToken; amountUi: number };

async function getJson(deps: SwapDeps, url: string, init: Parameters<FetchLike>[1], what: string): Promise<unknown> {
  const response = await deps.fetch(url, init);
  if (!response.ok) throw new Error(`Jupiter ${what} answered ${response.status}`);
  return response.json();
}

/** The quote's fee must be exactly the declared one: none when 0, `feeBps` equal otherwise. */
export function quoteFeeMatches(platformFee: JupiterQuote["platformFee"] | undefined, fee: TradeFee): boolean {
  if (fee.bps === 0) return platformFee == null || Number(platformFee.feeBps ?? 0) === 0;
  return platformFee != null && Number(platformFee.feeBps) === fee.bps;
}

async function quoteAndBuild(
  deps: SwapDeps,
  input: SwapInput,
  ownerAddress: string,
  amount: bigint,
  excludeDexes: string[],
  fee: TradeFee,
) {
  const { base, headers } = jupiterEndpoint(deps.env);
  const params = new URLSearchParams({
    inputMint: TRADE_TOKENS[input.from].mint,
    outputMint: TRADE_TOKENS[input.to].mint,
    amount: amount.toString(),
    slippageBps: String(SWAP_SLIPPAGE_BPS),
    maxAccounts: String(SWAP_MAX_ACCOUNTS),
    swapMode: "ExactIn",
  });
  if (excludeDexes.length) params.set("excludeDexes", excludeDexes.join(","));
  if (fee.bps > 0) params.set("platformFeeBps", String(fee.bps));
  const quote = asQuote(await getJson(deps, `${base}/swap/v1/quote?${params}`, { headers }, "quote"));
  if (!quoteFeeMatches(quote.platformFee, fee)) throw new UserFacingError("swapFeeMismatch");
  const feeAccount = fee.bps > 0 && fee.owner ? await ownerAta(fee.owner, USDC_MINT) : undefined;
  const built = asSwapInstructions(
    await getJson(
      deps,
      `${base}/swap/v1/swap-instructions`,
      {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey: ownerAddress,
          wrapAndUnwrapSol: true,
          useSharedAccounts: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: {
            priorityLevelWithMaxLamports: { maxLamports: MAX_PRIORITY_LAMPORTS, priorityLevel: "medium" },
          },
          ...(feeAccount ? { feeAccount } : {}),
        }),
      },
      "swap-instructions",
    ),
  );
  return { quote, built };
}

export async function prepareSwap(input: SwapInput, deps: SwapDeps = defaultSwapDeps()): Promise<SwapPreparation> {
  const capUsd = tradeMaxUsd(deps.env);
  const base = { from: input.from, to: input.to, owner: input.owner, capUsd };
  if (!tradeEnabled("swap", deps.env)) return failure(TRADE_OFF_REASON, base);
  if (!isSwapPair(input.from, input.to)) return failure("Plunko doesn't offer this swap.", base);
  // A USDC amount is already in dollars, so the cap is checked before anything is asked.
  if (input.from === "USDC" && overCap(input.amountUi, capUsd)) return failure(overCapReason(capUsd), base);

  try {
    const owner = assertPublicKey(input.owner, "wallet");
    const ownerAddress = owner.toBase58();
    const amount = toAtomic(input.amountUi, TRADE_TOKENS[input.from].decimals);
    const fee = tradeFee(deps.env);
    // Every pair Plunko offers has a USDC leg, which is where the fee is taken.
    if (fee.bps > 0 && input.from !== "USDC" && input.to !== "USDC") throw new TradeFeeConfigError("The fee can only be taken in USDC.");
    const policy = serverTradePolicy(deps.env);

    let prices: TradePrices;
    try {
      prices = await (deps.prices ?? (() => fetchTradePrices(deps.fetch, deps.env)))();
    } catch {
      return failure(PRICE_UNAVAILABLE, base);
    }
    // A SOL amount is valued at the independent price, also before Jupiter is asked.
    const value = swapValueUsd(input.from, amount, prices);
    if (overCap(value, capUsd)) return failure(overCapReason(capUsd), { ...base, valueUsd: value });
    const accounts = await ownerAccounts(ownerAddress, input.from, input.to);

    let excluded: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { quote, built } = await quoteAndBuild(deps, input, ownerAddress, amount, excluded, fee);
      if (quote.inAmount !== amount.toString() || quote.inputMint !== TRADE_TOKENS[input.from].mint || quote.outputMint !== TRADE_TOKENS[input.to].mint) {
        throw new UserFacingError("swapDifferentQuote");
      }
      if (built.tokenLedgerInstruction || built.otherInstructions.length) {
        throw new UserFacingError("swapExtraInstructions");
      }
      if (built.swapInstruction.programId !== JUPITER_PROGRAM_ID) {
        throw new UserFacingError("swapWrongProgram");
      }
      const summary: SwapQuoteSummary = {
        inputMint: quote.inputMint,
        outputMint: quote.outputMint,
        inAmount: quote.inAmount,
        outAmount: quote.outAmount,
        otherAmountThreshold: quote.otherAmountThreshold,
        slippageBps: quote.slippageBps,
        priceImpactPct: String(quote.priceImpactPct),
        routeLabels: quote.routePlan.map((step) => step.swapInfo?.label ?? "Unknown venue"),
        platformFeeBps: fee.bps,
      };
      const ordered = [
        ...built.computeBudgetInstructions,
        ...built.setupInstructions,
        built.swapInstruction,
        ...(built.cleanupInstruction ? [built.cleanupInstruction] : []),
      ].map(toSerialized);

      const tables = await loadLookupTables(deps.connection, built.addressLookupTableAddresses);
      const instructions = ordered.map(deserializeInstruction);
      const guardInput = {
        action: "swap" as const,
        owner: ownerAddress,
        inputMint: quote.inputMint,
        outputMint: quote.outputMint,
        // What was asked for, not the quote's echo of it.
        inAmount: amount.toString(),
        quotedOutAmount: quote.outAmount,
        otherAmountThreshold: quote.otherAmountThreshold,
        pricesUsd: prices.usd,
      };
      const preGuard = await guardTrade(
        { ...guardInput, groups: [ordered], transactionBytes: [transactionSize(owner, instructions, tables)] },
        policy,
      );
      if (!preGuard.ok) {
        // Some venues ask for the wallet itself inside a route step; ask once more without them.
        if (attempt === 0 && preGuard.reason.startsWith(OWNER_IN_LEGS)) {
          excluded = summary.routeLabels.filter((label) => label !== "Unknown venue");
          if (excluded.length) continue;
        }
        return failure(preGuard.reason, { ...base, valueUsd: value, quote: summary });
      }

      const sized = await sizeAndSimulate(
        deps.connection,
        owner,
        instructions,
        tables,
        "swap simulation",
        watchList(accounts).map((address) => new PublicKey(address)),
      );
      const groups: TradeGroup[] = [
        {
          instructions: sized.instructions.map(serializeInstruction),
          addressLookupTableAddresses: built.addressLookupTableAddresses,
          simulation: sized.simulation,
          sizeBytes: sized.sizeBytes,
        },
      ];
      if (!sized.simulation.ok) return failure(simulationFailureReason(sized.simulation, SIMULATION_FAILED), { ...base, valueUsd: value, quote: summary, groups });
      if (sized.sizeBytes === null) return failure("The swap is too large to fit one transaction.", { ...base, valueUsd: value, quote: summary });
      const finalGuard = await guardTrade(
        { ...guardInput, groups: groups.map((group) => group.instructions), transactionBytes: [sized.sizeBytes] },
        policy,
      );
      if (!finalGuard.ok) return failure(finalGuard.reason, { ...base, valueUsd: value, quote: summary });
      const moved = swapBalanceProblem(sized.watched, accounts, {
        inputMint: quote.inputMint,
        outputMint: quote.outputMint,
        inAmount: amount,
        minimumOut: BigInt(quote.otherAmountThreshold),
      });
      if (moved) return failure(moved, { ...base, valueUsd: value, quote: summary });
      return {
        ok: true,
        reason: null,
        action: "swap",
        owner: ownerAddress,
        groups,
        valueUsd: value,
        capUsd,
        preparedAt: new Date().toISOString(),
        source: `Jupiter /swap/v1 quote + swap-instructions + Solana RPC simulation; value at ${prices.source}`,
        from: input.from,
        to: input.to,
        quote: summary,
      };
    }
    return failure("Jupiter found no route Plunko can check for this swap.", base);
  } catch (error) {
    if (error instanceof TradeFeeConfigError) return failure(`${error.message} Nothing was prepared.`, base);
    return failure(
      `Plunko couldn't prepare this swap: ${publicErrorMessage(error, "the quote couldn't be read", "swap prepare")}. Nothing was signed or sent.`,
      base,
    );
  }
}
