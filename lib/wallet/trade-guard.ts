import { address, getAddressEncoder, getBase64Encoder, getProgramDerivedAddress } from "@solana/kit";

import type { SerializedInstruction } from "../../shared/portfolio";
import {
  BIN_ARRAY_RENT_LAMPORTS,
  binPrice,
  DEFAULT_TRADE_MAX_USD,
  isSwapPair,
  MAX_ACTIVE_BIN_SLIPPAGE,
  MAX_FEE_BPS,
  MAX_NON_REFUNDABLE_RENT_LAMPORTS,
  MAX_POSITION_WIDTH,
  MAX_PRICE_DEVIATION_BPS,
  MAX_TRANSACTION_BYTES,
  overCap,
  PROGRAM_STRATEGY_TYPE,
  SWAP_SLIPPAGE_BPS,
  TRADE_TOKENS,
  tradePool,
  USDC_MINT,
  WSOL_MINT,
  type LiquidityShape,
  type LiquiditySide,
  type TradePolicy,
  type TradePreparation,
} from "../../shared/trade";
import { KVAULT_PROGRAM_ID, KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR, KVAULT_WITHDRAW_RESERVE_LAYOUT } from "../../shared/vault";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  DLMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "./claim-guard";
import { decodeJupiterRouteArgs, JupiterRouteDecodeError } from "./jupiter-route";
import { binArrayIndex, deriveBinArrayPda, derivePositionPda } from "./position-pda";

/**
 * Fail-closed check for swap, open and close. The server runs it before it returns anything;
 * the phone runs it through guardPreparation (lib/wallet/trade-phone.ts) on the review screen
 * and again on the message it is about to hand the wallet. Anything it does not recognise is refused: an unknown program, an
 * unknown instruction, a transfer to someone else, a second signer, an amount above the cap.
 *
 * `guardTrade(input, policy)` takes the policy as its own argument. The cap, the fee, the fee
 * account and the allowed pools and mints come from whoever calls (the phone's bundled
 * KOBBY_TRADE_POLICY, the server's env), never from a server response; the cap is clamped to
 * $50 and the fee to 1% here as well. Prices in `pricesUsd` and the open's `liveActiveBinId`
 * must be read by the caller from a source independent of the quote and the instructions.
 *
 * Program ids, discriminators, account positions and data offsets are pinned in tests: the
 * DLMM ones to the installed SDK IDL, the Jupiter ones to the program's on-chain IDL and to
 * recorded /swap/v1/swap-instructions responses (tests/fixtures/jupiter/). Jupiter arguments
 * are decoded from the FRONT, as the program reads them, and data longer than its arguments
 * is refused.
 *
 * The guard checks the instructions it is given. It does not compile the message. On the phone,
 * lib/wallet/trade-send.ts compiles with the route's lookup tables, decompiles the result and
 * passes THOSE instructions here, so the guard sees what the wallet will sign. The caller passes the compiled wire size of each transaction; anything
 * over 1232 bytes is refused before a wallet is asked, because no node would accept it.
 */

export const JUPITER_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const JUPITER_SHARED_ACCOUNTS_ROUTE = [193, 32, 155, 51, 65, 214, 156, 129] as const;
export const JUPITER_ROUTE = [229, 23, 203, 151, 122, 227, 173, 42] as const;

export const DLMM_DISCRIMINATORS = {
  initializePosition: [219, 192, 234, 71, 190, 191, 102, 80],
  initializePositionPda: [46, 82, 125, 146, 85, 141, 228, 153],
  initializeBinArray: [35, 86, 19, 185, 78, 212, 75, 211],
  addLiquidityByStrategy2: [3, 221, 149, 218, 111, 141, 118, 213],
  removeLiquidityByRange2: [204, 2, 195, 145, 53, 145, 145, 205],
  claimFee2: [112, 191, 101, 171, 28, 144, 127, 187],
  claimReward2: [190, 3, 127, 119, 178, 87, 157, 183],
  closePositionIfEmpty: [59, 124, 212, 118, 91, 152, 110, 157],
} as const;

export const MAX_TRADE_GROUPS = 4;
export const MAX_TRADE_INSTRUCTIONS = 16;
export const MAX_TRADE_COMPUTE_UNITS = 1_400_000;
/** 0.0005 SOL: the most priority fee one transaction may carry. */
export const MAX_PRIORITY_FEE_LAMPORTS = 500_000;
/** What the runtime charges for when no SetComputeUnitLimit is present, at worst (1.4M). */
const DEFAULT_COMPUTE_UNITS_CEILING = MAX_TRADE_COMPUTE_UNITS;
export const MAX_BIN_ARRAY_INITS = 2;

const SYSTEM_TRANSFER = 2;
const TOKEN_CLOSE_ACCOUNT = 9;
const TOKEN_SYNC_NATIVE = 17;
const CU_SET_LIMIT = 2;
const CU_SET_PRICE = 3;
const CU_SET_LOADED_DATA = 4;

type GuardBase = {
  owner: string;
  groups: SerializedInstruction[][];
  /** Compiled wire size of each group's transaction, in the same order as `groups`. */
  transactionBytes: number[];
};

/** USD per whole token, by mint, from a source independent of the quote and the instruction. */
export type IndependentPrices = Readonly<Record<string, number>>;

export type SwapGuardInput = GuardBase & {
  action: "swap";
  inputMint: string;
  outputMint: string;
  /** What the user asked to spend (the phone takes it from its own request). */
  inAmount: string;
  quotedOutAmount: string;
  otherAmountThreshold: string;
  pricesUsd: IndependentPrices;
};

export type OpenGuardInput = GuardBase & {
  action: "open";
  pool: string;
  position: string;
  shape: LiquidityShape;
  side: LiquiditySide;
  /** The width the user asked for, in bins. The position must be exactly this wide. */
  width: number;
  /** The pool's active bin, read from the LbPair account by the caller (lbPairActiveId). */
  liveActiveBinId: number;
  pricesUsd: IndependentPrices;
  /**
   * The dollar amount the user typed, held on the device. When given, the deposit (valued at
   * the independent price) may exceed it by at most the price-deviation allowance, so a
   * server cannot put $45 in when the user asked for $20.
   */
  requestedUsd?: number;
};

export type CloseGuardInput = GuardBase & {
  action: "close";
  pool: string;
  position: string;
};

export type TradeGuardInput = SwapGuardInput | OpenGuardInput | CloseGuardInput;

export type TradeGuardResult = { ok: true } | { ok: false; reason: string };

/** Thrown by the checks below; guardTrade and guardVault turn it into a refusal. */
export class Refusal extends Error {}

export function refuse(reason: string): never {
  throw new Refusal(reason);
}

export function decode(data: string): Uint8Array {
  try {
    return new Uint8Array(getBase64Encoder().encode(data));
  } catch {
    return refuse("An instruction carries data Plunko can't read.");
  }
}

export function keyAt(instruction: SerializedInstruction, index: number): string {
  const key = instruction.keys[index];
  if (!key) refuse("An instruction is missing an account Plunko expects.");
  return key.pubkey;
}

function startsWith(data: Uint8Array, prefix: readonly number[]): boolean {
  return data.length >= prefix.length && prefix.every((byte, index) => data[index] === byte);
}

function view(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

export function u64(data: Uint8Array, offset: number): bigint {
  if (offset < 0 || offset + 8 > data.length) refuse("An instruction is shorter than its layout.");
  return view(data).getBigUint64(offset, true);
}

function i32(data: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > data.length) refuse("An instruction is shorter than its layout.");
  return view(data).getInt32(offset, true);
}

function u32(data: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > data.length) refuse("An instruction is shorter than its layout.");
  return view(data).getUint32(offset, true);
}

function u16(data: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 2 > data.length) refuse("An instruction is shorter than its layout.");
  return view(data).getUint16(offset, true);
}

function parseAmount(value: string, label: string): bigint {
  if (!/^\d{1,20}$/.test(value)) refuse(`The ${label} is not a whole number Plunko can check.`);
  return BigInt(value);
}

export async function ownerAta(owner: string, mint: string, tokenProgram: string = TOKEN_PROGRAM_ID): Promise<string> {
  const encoder = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: address(ASSOCIATED_TOKEN_PROGRAM_ID),
    seeds: [encoder.encode(address(owner)), encoder.encode(address(tokenProgram)), encoder.encode(address(mint))],
  });
  return ata;
}

type CheckedPolicy = { capUsd: number; platformFeeBps: number; feeOwner: string | null; pools: Set<string>; mints: Set<string> };

/** The caller's policy, held to the ceilings the guard itself owns: $50 and 1%. */
function checkPolicy(policy: TradePolicy): CheckedPolicy {
  if (!policy || !Number.isFinite(policy.capUsd) || policy.capUsd <= 0) refuse("Plunko has no spending limit to check against.");
  if (!Number.isInteger(policy.platformFeeBps) || policy.platformFeeBps < 0 || policy.platformFeeBps > MAX_FEE_BPS) {
    refuse(`The swap fee setting is outside 0 to ${MAX_FEE_BPS / 100}%.`);
  }
  if (policy.platformFeeBps > 0 && !policy.feeOwner) refuse("The swap carries a fee with no declared account.");
  return {
    capUsd: Math.min(policy.capUsd, DEFAULT_TRADE_MAX_USD),
    platformFeeBps: policy.platformFeeBps,
    feeOwner: policy.platformFeeBps > 0 ? policy.feeOwner : null,
    pools: new Set(policy.pools ?? []),
    mints: new Set(policy.mints ?? []),
  };
}

function priceOf(prices: IndependentPrices, mint: string): number {
  if (mint === USDC_MINT) return 1;
  const price = prices?.[mint];
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    refuse("Plunko has no independent price for a token in this transaction, so it won't check the amount.");
  }
  return price;
}

/** True when `implied` sits more than MAX_PRICE_DEVIATION_BPS away from `market`. */
function tooFarFrom(implied: number, market: number): boolean {
  return !Number.isFinite(implied) || Math.abs(implied / market - 1) * 10_000 > MAX_PRICE_DEVIATION_BPS;
}

const DEVIATION_PCT = MAX_PRICE_DEVIATION_BPS / 100;

export type Budget = { units: number | null; microLamports: bigint | null };

export function checkCompute(data: Uint8Array, budget: Budget) {
  if (data[0] === CU_SET_LIMIT && data.length === 5) {
    if (budget.units !== null) refuse("The transaction sets its compute limit more than once.");
    const units = u32(data, 1);
    if (units > MAX_TRADE_COMPUTE_UNITS) refuse("A compute-budget instruction asks for more than Solana allows.");
    budget.units = units;
    return;
  }
  if (data[0] === CU_SET_PRICE && data.length === 9) {
    if (budget.microLamports !== null) refuse("The transaction sets its priority fee more than once.");
    budget.microLamports = u64(data, 1);
    return;
  }
  if (data[0] === CU_SET_LOADED_DATA && data.length === 5) return;
  refuse("A compute-budget instruction does something Plunko doesn't expect.");
}

export function checkPriorityFee(budget: Budget) {
  if (budget.microLamports === null) return;
  // With no limit set the runtime charges up to 200k per instruction, capped at 1.4M: assume the cap.
  const units = BigInt(budget.units ?? DEFAULT_COMPUTE_UNITS_CEILING);
  const lamports = (budget.microLamports * units + 999_999n) / 1_000_000n;
  if (lamports > BigInt(MAX_PRIORITY_FEE_LAMPORTS)) {
    refuse("The transaction would pay a priority fee above 0.0005 SOL.");
  }
}

function checkToken(instruction: SerializedInstruction, data: Uint8Array, owner: string) {
  if (data.length !== 1 || (data[0] !== TOKEN_SYNC_NATIVE && data[0] !== TOKEN_CLOSE_ACCOUNT)) {
    refuse("A token instruction does something other than close or sync an account (for example a transfer).");
  }
  if (data[0] === TOKEN_CLOSE_ACCOUNT && (keyAt(instruction, 1) !== owner || keyAt(instruction, 2) !== owner)) {
    refuse("A token-account close would send the balance to an address that isn't your wallet.");
  }
}

const LISTED_MINTS = new Set<string>(Object.values(TRADE_TOKENS).map((token) => token.mint));

/**
 * Only the owner's own token account, paid by the owner, for a mint this action uses
 * (`allowed`), at most once per mint in a transaction (`created`). Each create costs the owner
 * about 0.002 SOL of rent that only comes back if the account is closed, so an account for a
 * token the action never touches is refused.
 */
async function checkAta(instruction: SerializedInstruction, data: Uint8Array, owner: string, allowed: ReadonlySet<string>, created: Set<string>) {
  if (data.length > 1 || (data.length === 1 && data[0] !== 0 && data[0] !== 1)) {
    refuse("A token-account instruction does something other than create your token account.");
  }
  if (keyAt(instruction, 0) !== owner || keyAt(instruction, 2) !== owner) {
    refuse("A token-account instruction creates an account for a wallet that isn't yours.");
  }
  const mint = keyAt(instruction, 3);
  if (!allowed.has(mint)) refuse("A token-account instruction creates an account for a token this action doesn't use.");
  if (created.has(mint)) refuse("The transaction creates the same token account twice.");
  const tokenProgram = keyAt(instruction, 5);
  if (tokenProgram !== TOKEN_PROGRAM_ID && tokenProgram !== TOKEN_2022_PROGRAM_ID) {
    refuse("A token-account instruction names an unknown token program.");
  }
  if (LISTED_MINTS.has(mint) && tokenProgram !== TOKEN_PROGRAM_ID) refuse("A token-account instruction names the wrong token program.");
  if (keyAt(instruction, 1) !== (await ownerAta(owner, mint, tokenProgram))) {
    refuse("A token-account instruction creates an account that isn't your wallet's own.");
  }
  created.add(mint);
}

/**
 * Only wraps: owner -> owner's own wSOL account, together at most `maxLamports`. Summed across
 * the whole transaction, so several transfers cannot each pass on their own.
 */
async function checkWraps(wraps: SerializedInstruction[], owner: string, maxLamports: bigint) {
  if (wraps.length === 0) return;
  const wsolAta = await ownerAta(owner, WSOL_MINT);
  let total = 0n;
  for (const instruction of wraps) {
    const data = decode(instruction.data);
    if (data.length !== 12 || u32(data, 0) !== SYSTEM_TRANSFER) {
      refuse("A System instruction does something other than wrap SOL.");
    }
    if (keyAt(instruction, 0) !== owner || keyAt(instruction, 1) !== wsolAta) {
      refuse("A SOL transfer goes somewhere other than your own wrapped-SOL account.");
    }
    total += u64(data, 4);
  }
  if (total > maxLamports) refuse("The transaction wraps more SOL than this action needs.");
}

export function checkSigners(group: SerializedInstruction[], allowed: Set<string>) {
  for (const instruction of group) {
    for (const key of instruction.keys) {
      if (key.isSigner && !allowed.has(key.pubkey)) {
        refuse("The transaction asks for a signature from a key that isn't your wallet.");
      }
    }
  }
}

export function checkSizes(groups: SerializedInstruction[][], sizes: number[]) {
  if (!Array.isArray(sizes) || sizes.length !== groups.length) refuse("Plunko doesn't know how large this transaction is.");
  for (const size of sizes) {
    if (!Number.isInteger(size) || size <= 0) refuse("Plunko doesn't know how large this transaction is.");
    if (size > MAX_TRANSACTION_BYTES) {
      refuse(`The transaction is ${size} bytes; Solana accepts at most ${MAX_TRANSACTION_BYTES}.`);
    }
  }
}

function checkShape(groups: SerializedInstruction[][]) {
  if (groups.length === 0) refuse("There is no transaction to sign.");
  if (groups.length > MAX_TRADE_GROUPS) refuse(`This needs ${groups.length} wallet approvals; Plunko allows at most ${MAX_TRADE_GROUPS}.`);
  for (const group of groups) {
    if (group.length === 0 || group.length > MAX_TRADE_INSTRUCTIONS) {
      refuse(`A transaction has ${group.length} instructions; Plunko allows 1 to ${MAX_TRADE_INSTRUCTIONS}.`);
    }
  }
}

function programName(programId: string): string {
  const names: Record<string, string> = {
    [JUPITER_PROGRAM_ID]: "Jupiter",
    [DLMM_PROGRAM_ID]: "Meteora DLMM",
    [TOKEN_PROGRAM_ID]: "SPL Token",
    [TOKEN_2022_PROGRAM_ID]: "Token-2022",
    [ASSOCIATED_TOKEN_PROGRAM_ID]: "Associated Token Account",
    [SYSTEM_PROGRAM_ID]: "System",
    [COMPUTE_BUDGET_PROGRAM_ID]: "Compute Budget",
  };
  return names[programId] ?? programId;
}

// ---------------------------------------------------------------------------------- swap

/**
 * Account positions inside Jupiter v6 `shared_accounts_route`, pinned to the program's IDL
 * (tests/fixtures/jupiter/jupiter-v6-idl.json) and to the recorded responses. Venue legs follow.
 */
export const JUPITER_SHARED_LAYOUT = {
  authority: 2,
  source: 3,
  destination: 6,
  sourceMint: 7,
  destinationMint: 8,
  platformFee: 9,
  legsFrom: 13,
} as const;

/**
 * Fee 0: the fee slot holds Jupiter's own id (Anchor's "no account"). Fee above 0: the slot is
 * the USDC account of the policy's fee owner, and USDC is one side of the swap.
 */
async function checkFeeAccount(account: string, input: SwapGuardInput, policy: CheckedPolicy) {
  if (policy.platformFeeBps === 0) {
    if (account !== JUPITER_PROGRAM_ID) refuse("The swap names a fee account although Plunko declared no fee.");
    return;
  }
  if (!policy.feeOwner) refuse("The swap carries a fee with no declared account.");
  if (input.inputMint !== USDC_MINT && input.outputMint !== USDC_MINT) refuse("The fee can only be taken in USDC.");
  if (account !== (await ownerAta(policy.feeOwner, USDC_MINT))) refuse("The swap fee goes to an account that isn't Plunko's declared one.");
}

function decimalsOf(mint: string): number {
  const token = Object.values(TRADE_TOKENS).find((entry) => entry.mint === mint);
  if (!token) refuse("Plunko doesn't offer this swap.");
  return token.decimals;
}

/**
 * Only `shared_accounts_route`. In a plain `route` Jupiter hands the wallet's own signature to
 * each venue step, and which of the wallet's accounts a step may then move cannot be read from
 * the bytes (the runtime ignores per-instruction signer and writable flags, and a non-ATA
 * token account is not derivable). In a shared-accounts route the steps run under Jupiter's
 * program authority and the wallet may not appear in them at all.
 */
async function checkJupiter(instruction: SerializedInstruction, data: Uint8Array, input: SwapGuardInput, policy: CheckedPolicy) {
  if (startsWith(data, JUPITER_ROUTE)) {
    refuse("Plunko only signs Jupiter shared-accounts routes, where no route step can use your wallet's signature.");
  }
  if (!startsWith(data, JUPITER_SHARED_ACCOUNTS_ROUTE)) refuse("The Jupiter instruction is not a route Plunko knows how to check.");
  let args;
  try {
    args = decodeJupiterRouteArgs(data, true);
  } catch (error) {
    if (error instanceof JupiterRouteDecodeError) refuse(`Plunko can't read this Jupiter route: ${error.message}`);
    throw error;
  }
  // Anchor ignores bytes after the last argument; numbers placed there would be read by
  // nobody but a checker. Refuse them.
  if (data.length !== args.length) refuse("The Jupiter instruction is longer than its arguments.");
  const { inAmount, quotedOutAmount: quotedOut, slippageBps, platformFeeBps } = args;

  if (platformFeeBps !== policy.platformFeeBps) refuse("The swap carries a different fee than Plunko declared.");
  if (slippageBps > SWAP_SLIPPAGE_BPS) refuse(`The swap allows more than ${SWAP_SLIPPAGE_BPS / 100}% slippage.`);
  if (inAmount !== parseAmount(input.inAmount, "swap amount")) refuse("The swap spends a different amount than you asked for.");
  if (quotedOut !== parseAmount(input.quotedOutAmount, "quoted amount")) refuse("The swap expects a different amount than the quote shows.");
  // The program refuses any fill below quoted_out * (10000 - slippage) / 10000.
  const minimumOut = (quotedOut * BigInt(10_000 - slippageBps)) / 10_000n;
  const threshold = parseAmount(input.otherAmountThreshold, "minimum amount");
  // The phone's own simulation enforces this threshold, so it may not sit below what the
  // program enforces. A platform fee is taken from the output, so it lowers the floor by its share.
  const floor = (minimumOut * BigInt(10_000 - platformFeeBps)) / 10_000n;
  if (threshold > minimumOut + 1n || threshold < floor || minimumOut === 0n) {
    refuse("The swap's minimum amount does not match the quote.");
  }

  // Both sides valued with the independent price, never with the quote's own numbers.
  const inValue = (Number(inAmount) / 10 ** decimalsOf(input.inputMint)) * priceOf(input.pricesUsd, input.inputMint);
  const outValue = (Number(quotedOut) / 10 ** decimalsOf(input.outputMint)) * priceOf(input.pricesUsd, input.outputMint);
  if (overCap(inValue, policy.capUsd) || overCap(outValue, policy.capUsd)) {
    refuse(`The swap is worth more than $${policy.capUsd.toFixed(2)}.`);
  }
  if (tooFarFrom(outValue, inValue)) {
    refuse(`The quote prices this swap more than ${DEVIATION_PCT}% away from the market price Plunko checked.`);
  }

  const layout = JUPITER_SHARED_LAYOUT;
  const owner = input.owner;
  const authority = instruction.keys[layout.authority];
  if (!authority || authority.pubkey !== owner || !authority.isSigner) refuse("The swap is not authorised by your wallet.");
  if (keyAt(instruction, layout.source) !== (await ownerAta(owner, input.inputMint))) {
    refuse("The swap spends from a token account that isn't your wallet's own.");
  }
  if (keyAt(instruction, layout.destination) !== (await ownerAta(owner, input.outputMint))) {
    refuse("The swap pays into a token account that isn't your wallet's own.");
  }
  if (keyAt(instruction, layout.sourceMint) !== input.inputMint) refuse("The swap spends a different token than you chose.");
  if (keyAt(instruction, layout.destinationMint) !== input.outputMint) refuse("The swap returns a different token than you chose.");
  await checkFeeAccount(keyAt(instruction, layout.platformFee), input, policy);
  // Pubkeys only: the wallet's signature reaches any instruction that names it, whatever its flags say.
  if (instruction.keys.some((key, index) => key.pubkey === owner && index !== layout.authority)) {
    refuse("A route step names your wallet directly, which Plunko doesn't allow in a shared-accounts route.");
  }
}

async function guardSwap(input: SwapGuardInput, policy: CheckedPolicy) {
  const fromToken = Object.entries(TRADE_TOKENS).find(([, token]) => token.mint === input.inputMint)?.[0];
  const toToken = Object.entries(TRADE_TOKENS).find(([, token]) => token.mint === input.outputMint)?.[0];
  if (!fromToken || !toToken || !isSwapPair(fromToken, toToken)) refuse("Plunko doesn't offer this swap.");
  if (!policy.mints.has(input.inputMint) || !policy.mints.has(input.outputMint)) refuse("Plunko doesn't offer this swap.");
  if (input.groups.length !== 1) refuse("A swap must be one transaction.");
  const group = input.groups[0];
  checkSigners(group, new Set([input.owner]));
  const inAmount = parseAmount(input.inAmount, "swap amount");
  const wrapLimit = input.inputMint === WSOL_MINT ? inAmount : 0n;
  const budget: Budget = { units: null, microLamports: null };
  const wraps: SerializedInstruction[] = [];
  const ataMints = new Set([input.inputMint, input.outputMint]);
  const created = new Set<string>();
  let routes = 0;
  for (const instruction of group) {
    const data = decode(instruction.data);
    switch (instruction.programId) {
      case JUPITER_PROGRAM_ID:
        await checkJupiter(instruction, data, input, policy);
        routes += 1;
        break;
      case TOKEN_PROGRAM_ID:
      case TOKEN_2022_PROGRAM_ID:
        checkToken(instruction, data, input.owner);
        break;
      case ASSOCIATED_TOKEN_PROGRAM_ID:
        await checkAta(instruction, data, input.owner, ataMints, created);
        break;
      case SYSTEM_PROGRAM_ID:
        wraps.push(instruction);
        break;
      case COMPUTE_BUDGET_PROGRAM_ID:
        checkCompute(data, budget);
        break;
      default:
        refuse(`The swap calls a program Plunko doesn't expect (${programName(instruction.programId)}).`);
    }
  }
  if (routes !== 1) refuse("A swap must contain exactly one Jupiter route.");
  await checkWraps(wraps, input.owner, wrapLimit);
  checkPriorityFee(budget);
}

// ---------------------------------------------------------------------------------- open

// Account positions from the installed DLMM IDL (pinned by tests/trade-guard.test.ts).
export const OPEN_LAYOUT = {
  initializePositionPda: { payer: 0, base: 1, position: 2, lbPair: 3, owner: 4 },
  initializeBinArray: { lbPair: 0, binArray: 1, funder: 2 },
  addLiquidity: { position: 0, lbPair: 1, userTokenX: 3, userTokenY: 4, tokenXMint: 7, tokenYMint: 8, sender: 9 },
} as const;

/**
 * Byte offsets of add_liquidity_by_strategy2's arguments: discriminator, then
 * LiquidityParameterByStrategy { amount_x u64, amount_y u64, active_id i32,
 * max_active_bin_slippage i32, StrategyParameters { min_bin_id i32, max_bin_id i32,
 * strategy_type u8, parameteres [u8; 64] } }, then RemainingAccountsInfo { slices: Vec<(u8, u8)> }.
 * Pinned to the IDL's field order in tests/trade-guard.test.ts.
 */
export const ADD_LIQUIDITY_DATA = {
  amountX: 8,
  amountY: 16,
  activeId: 24,
  maxActiveBinSlippage: 28,
  minBinId: 32,
  maxBinId: 36,
  strategyType: 40,
  remainingAccountsInfo: 105,
} as const;

/** initialize_position_pda / initialize_bin_array data: discriminator, then the i32/i64 arguments. */
export const INIT_POSITION_DATA = { lowerBinId: 8, width: 12, length: 16 } as const;
export const INIT_BIN_ARRAY_DATA = { index: 8, length: 16 } as const;

/** Slices in a RemainingAccountsInfo Plunko will read (transfer-hook accounts); SOL/USDC needs none. */
const MAX_REMAINING_SLICES = 4;

function checkAddLength(data: Uint8Array) {
  const slices = u32(data, ADD_LIQUIDITY_DATA.remainingAccountsInfo);
  if (slices > MAX_REMAINING_SLICES) refuse("The liquidity instruction carries more extra accounts than Plunko reads.");
  if (data.length !== ADD_LIQUIDITY_DATA.remainingAccountsInfo + 4 + 2 * slices) {
    refuse("The liquidity instruction is longer than its arguments.");
  }
}

async function guardOpen(input: OpenGuardInput, policy: CheckedPolicy) {
  const pool = tradePool(input.pool);
  if (!pool || !policy.pools.has(pool.address)) refuse("Plunko opens positions only in the SOL/USDC pools it lists.");
  if (input.groups.length !== 1) refuse("Opening a position must be one transaction.");
  if (!Number.isInteger(input.width) || input.width < 1 || input.width > MAX_POSITION_WIDTH) {
    refuse("Plunko doesn't know the position width you asked for.");
  }
  const live = input.liveActiveBinId;
  if (!Number.isInteger(live)) refuse("Plunko couldn't read the pool's current price, so it won't check this position.");
  const solPrice = priceOf(input.pricesUsd, pool.tokenXMint);
  // The pool's own price is the "quote" here: it must agree with the independent price.
  if (tooFarFrom(binPrice(live, pool.binStep), solPrice)) {
    refuse(`The pool's price is more than ${DEVIATION_PCT}% away from the market price Plunko checked.`);
  }
  const group = input.groups[0];
  const owner = input.owner;
  // The position is a PDA of the wallet: the wallet is the only signer.
  checkSigners(group, new Set([owner]));
  const ataX = await ownerAta(owner, pool.tokenXMint);
  const ataY = await ownerAta(owner, pool.tokenYMint);
  const budget: Budget = { units: null, microLamports: null };
  let range: { lower: number; width: number } | null = null;
  let adds = 0;
  let binArrayInits = 0;
  const binArrays: number[] = [];
  let amountX = 0n;
  let amountY = 0n;
  const wraps: SerializedInstruction[] = [];
  const ataMints = new Set<string>([pool.tokenXMint, pool.tokenYMint]);
  const created = new Set<string>();

  for (const instruction of group) {
    const data = decode(instruction.data);
    switch (instruction.programId) {
      case DLMM_PROGRAM_ID: {
        if (startsWith(data, DLMM_DISCRIMINATORS.initializePosition)) {
          refuse("The position is created differently than Plunko prepared it (it would need a second signature).");
        } else if (startsWith(data, DLMM_DISCRIMINATORS.initializePositionPda)) {
          if (range) refuse("The transaction opens more than one position.");
          if (data.length !== INIT_POSITION_DATA.length) refuse("The position instruction is longer than its arguments.");
          const layout = OPEN_LAYOUT.initializePositionPda;
          const lower = i32(data, INIT_POSITION_DATA.lowerBinId);
          const width = i32(data, INIT_POSITION_DATA.width);
          if (width < 1 || width > MAX_POSITION_WIDTH) refuse(`A position covers 1 to ${MAX_POSITION_WIDTH} bins.`);
          if (keyAt(instruction, layout.payer) !== owner || keyAt(instruction, layout.owner) !== owner) {
            refuse("The position would belong to, or be paid by, a wallet that isn't yours.");
          }
          if (keyAt(instruction, layout.lbPair) !== pool.address) refuse("The position is in a different pool than you chose.");
          if (keyAt(instruction, layout.position) !== input.position) refuse("The position address is not the one Plunko showed you.");
          if (keyAt(instruction, layout.base) !== owner) refuse("The position is derived from a key that isn't your wallet.");
          const expected = await derivePositionPda(pool.address, owner, lower, width);
          if (input.position !== expected) refuse("The position address is not the one derived from your wallet and range.");
          range = { lower, width };
        } else if (startsWith(data, DLMM_DISCRIMINATORS.initializeBinArray)) {
          binArrayInits += 1;
          if (binArrayInits > MAX_BIN_ARRAY_INITS) refuse("The transaction creates more price-range accounts than one position needs.");
          if (data.length !== INIT_BIN_ARRAY_DATA.length) refuse("A price-range instruction is longer than its arguments.");
          if (keyAt(instruction, OPEN_LAYOUT.initializeBinArray.lbPair) !== pool.address) refuse("A price-range account is for a different pool.");
          if (keyAt(instruction, OPEN_LAYOUT.initializeBinArray.funder) !== owner) refuse("A price-range account is paid by a wallet that isn't yours.");
          const index = Number(view(data).getBigInt64(INIT_BIN_ARRAY_DATA.index, true));
          if (keyAt(instruction, OPEN_LAYOUT.initializeBinArray.binArray) !== (await deriveBinArrayPda(pool.address, index))) {
            refuse("A price-range account address doesn't match its index.");
          }
          binArrays.push(index);
        } else if (startsWith(data, DLMM_DISCRIMINATORS.addLiquidityByStrategy2)) {
          adds += 1;
          checkAddLength(data);
          const layout = OPEN_LAYOUT.addLiquidity;
          if (keyAt(instruction, layout.position) !== input.position) refuse("Liquidity goes into a different position than the one opened.");
          if (keyAt(instruction, layout.lbPair) !== pool.address) refuse("Liquidity goes into a different pool than you chose.");
          if (keyAt(instruction, layout.sender) !== owner) refuse("Liquidity is sent by a wallet that isn't yours.");
          if (keyAt(instruction, layout.userTokenX) !== ataX || keyAt(instruction, layout.userTokenY) !== ataY) {
            refuse("Liquidity is taken from token accounts that aren't your wallet's own.");
          }
          if (keyAt(instruction, layout.tokenXMint) !== pool.tokenXMint || keyAt(instruction, layout.tokenYMint) !== pool.tokenYMint) {
            refuse("Liquidity uses tokens other than SOL and USDC.");
          }
          const at = ADD_LIQUIDITY_DATA;
          amountX = u64(data, at.amountX);
          amountY = u64(data, at.amountY);
          const activeId = i32(data, at.activeId);
          const slippageBins = i32(data, at.maxActiveBinSlippage);
          const minBin = i32(data, at.minBinId);
          const maxBin = i32(data, at.maxBinId);
          if (activeId !== live) refuse("The position was prepared against a different current price than the pool shows now.");
          if (slippageBins < 0 || slippageBins > MAX_ACTIVE_BIN_SLIPPAGE) {
            refuse(`The pool's price may move more than ${MAX_ACTIVE_BIN_SLIPPAGE} steps before this lands; Plunko allows at most ${MAX_ACTIVE_BIN_SLIPPAGE}.`);
          }
          if (data[at.strategyType] !== PROGRAM_STRATEGY_TYPE[input.shape]) refuse("The liquidity shape is not the one you chose.");
          if (maxBin - minBin + 1 > MAX_POSITION_WIDTH || maxBin < minBin) refuse(`A position covers 1 to ${MAX_POSITION_WIDTH} bins.`);
          // Side rules against the LIVE bin (equal to the declared one by now).
          if (input.side === "usdcOnly" && (amountX !== 0n || maxBin >= live)) {
            refuse("A USDC-only position must add no SOL and sit entirely below the current price.");
          }
          if (input.side === "solOnly" && (amountY !== 0n || minBin <= live)) {
            refuse("A SOL-only position must add no USDC and sit entirely above the current price.");
          }
          if (input.side === "both" && (minBin > live || maxBin < live)) refuse("A two-token position must include the current price.");
          if (range === null) refuse("Liquidity is added before the position is opened.");
          if (minBin !== range.lower || maxBin !== range.lower + range.width - 1) refuse("Liquidity is added outside the position's range.");
        } else {
          refuse("A Meteora instruction is not one that opens a position.");
        }
        break;
      }
      case TOKEN_PROGRAM_ID:
      case TOKEN_2022_PROGRAM_ID:
        checkToken(instruction, data, owner);
        break;
      case ASSOCIATED_TOKEN_PROGRAM_ID:
        await checkAta(instruction, data, owner, ataMints, created);
        break;
      case SYSTEM_PROGRAM_ID:
        wraps.push(instruction);
        break;
      case COMPUTE_BUDGET_PROGRAM_ID:
        checkCompute(data, budget);
        break;
      default:
        refuse(`Opening a position calls a program Plunko doesn't expect (${programName(instruction.programId)}).`);
    }
  }
  if (!range || adds !== 1) refuse("Opening a position must create one position and add liquidity once.");
  if (range.width !== input.width) refuse(`The position is ${range.width} bins wide, not the width of ${input.width} you asked for.`);
  // Rent for new price-range accounts never comes back: bounded, and counted as money going in.
  const lostRent = BigInt(binArrayInits) * BigInt(BIN_ARRAY_RENT_LAMPORTS);
  if (lostRent > BigInt(MAX_NON_REFUNDABLE_RENT_LAMPORTS)) {
    refuse(`Opening this range costs ${(Number(lostRent) / 1e9).toFixed(3)} SOL of rent that doesn't come back; Plunko allows at most ${MAX_NON_REFUNDABLE_RENT_LAMPORTS / 1e9} SOL.`);
  }
  const deposit = (Number(amountX) / 1e9) * solPrice + Number(amountY) / 1e6;
  const lostRentUsd = (Number(lostRent) / 1e9) * solPrice;
  if (overCap(deposit + lostRentUsd, policy.capUsd)) {
    refuse(
      lostRent > 0n
        ? `The position is worth more than $${policy.capUsd.toFixed(2)} once the rent that doesn't come back is counted.`
        : `The position is worth more than $${policy.capUsd.toFixed(2)}.`,
    );
  }
  if (input.requestedUsd !== undefined) {
    const asked = input.requestedUsd;
    if (!Number.isFinite(asked) || asked <= 0) refuse("Plunko doesn't know how much you asked to put in.");
    if (overCap(deposit, asked * (1 + MAX_PRICE_DEVIATION_BPS / 10_000))) {
      refuse(`The position puts in more than the $${asked.toFixed(2)} you asked for.`);
    }
  }
  for (const index of binArrays) {
    if (index < binArrayIndex(range.lower) || index > binArrayIndex(range.lower + range.width - 1)) {
      refuse("A price-range account is outside the position's range.");
    }
  }
  await checkWraps(wraps, owner, amountX);
  checkPriorityFee(budget);
}

// --------------------------------------------------------------------------------- close

export const CLOSE_LAYOUT = {
  removeLiquidityByRange2: { position: 0, lbPair: 1, userTokenX: 3, userTokenY: 4, sender: 9 },
  claimFee2: { lbPair: 0, position: 1, sender: 2, userTokenX: 5, userTokenY: 6 },
  claimReward2: { lbPair: 0, position: 1, sender: 2, rewardMint: 4, userToken: 5, tokenProgram: 6 },
  closePositionIfEmpty: { position: 0, sender: 1, rentReceiver: 2 },
} as const;

/** remove_liquidity_by_range2 data: discriminator, from_bin_id i32, to_bin_id i32, bps_to_remove u16, ... */
export const REMOVE_LIQUIDITY_DATA = { fromBinId: 8, toBinId: 12, bpsToRemove: 16 } as const;

async function guardClose(input: CloseGuardInput, policy: CheckedPolicy) {
  const pool = tradePool(input.pool);
  if (!pool || !policy.pools.has(pool.address)) refuse("Plunko closes positions only in the SOL/USDC pools it lists.");
  const owner = input.owner;
  const ataX = await ownerAta(owner, pool.tokenXMint);
  const ataY = await ownerAta(owner, pool.tokenYMint);
  let removes = 0;
  let closes = 0;
  // Reward mints the claims name: the program checks each against the pool's own reward list.
  const ataMints = new Set<string>([pool.tokenXMint, pool.tokenYMint]);
  for (const group of input.groups) {
    for (const instruction of group) {
      if (instruction.programId === DLMM_PROGRAM_ID && startsWith(decode(instruction.data), DLMM_DISCRIMINATORS.claimReward2)) {
        ataMints.add(keyAt(instruction, CLOSE_LAYOUT.claimReward2.rewardMint));
      }
    }
  }
  for (const group of input.groups) {
    checkSigners(group, new Set([owner]));
    const budget: Budget = { units: null, microLamports: null };
    const created = new Set<string>();
    for (const instruction of group) {
      const data = decode(instruction.data);
      switch (instruction.programId) {
        case DLMM_PROGRAM_ID: {
          if (startsWith(data, DLMM_DISCRIMINATORS.removeLiquidityByRange2)) {
            const layout = CLOSE_LAYOUT.removeLiquidityByRange2;
            if (keyAt(instruction, layout.position) !== input.position || keyAt(instruction, layout.lbPair) !== pool.address) {
              refuse("The withdrawal names a different pool or position than the one you chose.");
            }
            if (keyAt(instruction, layout.sender) !== owner) refuse("The withdrawal is sent by a wallet that isn't yours.");
            if (keyAt(instruction, layout.userTokenX) !== ataX || keyAt(instruction, layout.userTokenY) !== ataY) {
              refuse("The withdrawal pays into token accounts that aren't your wallet's own.");
            }
            if (u16(data, REMOVE_LIQUIDITY_DATA.bpsToRemove) !== 10_000) refuse("The withdrawal doesn't take out the whole position.");
            removes += 1;
          } else if (startsWith(data, DLMM_DISCRIMINATORS.claimFee2)) {
            const layout = CLOSE_LAYOUT.claimFee2;
            if (keyAt(instruction, layout.position) !== input.position || keyAt(instruction, layout.lbPair) !== pool.address) {
              refuse("The fee claim names a different pool or position than the one you chose.");
            }
            if (keyAt(instruction, layout.sender) !== owner) refuse("The fee claim is sent by a wallet that isn't yours.");
            if (keyAt(instruction, layout.userTokenX) !== ataX || keyAt(instruction, layout.userTokenY) !== ataY) {
              refuse("The fee claim pays into token accounts that aren't your wallet's own.");
            }
          } else if (startsWith(data, DLMM_DISCRIMINATORS.claimReward2)) {
            const layout = CLOSE_LAYOUT.claimReward2;
            if (keyAt(instruction, layout.position) !== input.position || keyAt(instruction, layout.lbPair) !== pool.address) {
              refuse("The reward claim names a different pool or position than the one you chose.");
            }
            if (keyAt(instruction, layout.sender) !== owner) refuse("The reward claim is sent by a wallet that isn't yours.");
            const expected = await ownerAta(owner, keyAt(instruction, layout.rewardMint), keyAt(instruction, layout.tokenProgram));
            if (keyAt(instruction, layout.userToken) !== expected) refuse("The reward claim pays into a token account that isn't your wallet's own.");
          } else if (startsWith(data, DLMM_DISCRIMINATORS.closePositionIfEmpty)) {
            const layout = CLOSE_LAYOUT.closePositionIfEmpty;
            if (keyAt(instruction, layout.position) !== input.position) refuse("The close names a different position than the one you chose.");
            if (keyAt(instruction, layout.sender) !== owner || keyAt(instruction, layout.rentReceiver) !== owner) {
              refuse("Closing the position would return its rent to an address that isn't your wallet.");
            }
            closes += 1;
          } else {
            refuse("A Meteora instruction is not one that withdraws or closes a position.");
          }
          break;
        }
        case TOKEN_PROGRAM_ID:
        case TOKEN_2022_PROGRAM_ID:
          checkToken(instruction, data, owner);
          break;
        case ASSOCIATED_TOKEN_PROGRAM_ID:
          await checkAta(instruction, data, owner, ataMints, created);
          break;
        case COMPUTE_BUDGET_PROGRAM_ID:
          checkCompute(data, budget);
          break;
        default:
          refuse(`Closing a position calls a program Plunko doesn't expect (${programName(instruction.programId)}).`);
      }
    }
    checkPriorityFee(budget);
  }
  if (removes < 1 || closes !== 1) refuse("Closing must withdraw the position and close it exactly once.");
}

/**
 * The one entry point, for the server and the phone alike. `policy` is the caller's own
 * (KOBBY_TRADE_POLICY on the phone, serverTradePolicy(env) on the server); never pass values
 * read from a server response in it.
 */
export async function guardTrade(input: TradeGuardInput, policy: TradePolicy): Promise<TradeGuardResult> {
  try {
    const checked = checkPolicy(policy);
    checkShape(input.groups);
    checkSizes(input.groups, input.transactionBytes);
    if (input.action === "swap") await guardSwap(input, checked);
    else if (input.action === "open") await guardOpen(input, checked);
    else await guardClose(input, checked);
    return { ok: true };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    return { ok: false, reason: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it." };
  }
}

// ----------------------------------------------------------------------------- phone entry

/** What the user asked for, held on the device. The server's echo of it is never trusted. */
export type TradeRequest =
  | { action: "swap"; owner: string; inputMint: string; outputMint: string; inAmount: string }
  | { action: "open"; owner: string; pool: string; shape: LiquidityShape; side: LiquiditySide; width: number; amountUsd: number }
  | { action: "close"; owner: string; pool: string; position: string };

/** What the device measured itself: compiled sizes, independent prices, the pool's live bin. */
export type DeviceObservation = {
  transactionBytes: number[];
  pricesUsd?: IndependentPrices;
  liveActiveBinId?: number;
};

/**
 * The call the phone makes before it opens the wallet. It takes the instructions and the
 * quote's amounts from the server's preparation, and everything that decides whether they are
 * acceptable from the device: the request, the observation and the policy. A preparation that
 * disagrees with the request is refused.
 */
export async function guardPreparation(
  request: TradeRequest,
  prepared: TradePreparation,
  observed: DeviceObservation,
  policy: TradePolicy,
): Promise<TradeGuardResult> {
  if (!prepared.ok) return { ok: false, reason: prepared.reason ?? "The server did not prepare this transaction." };
  if (prepared.action !== request.action || prepared.owner !== request.owner) {
    return { ok: false, reason: "The server prepared a different action than the one you asked for." };
  }
  const groups = prepared.groups.map((group) => group.instructions);
  const base = { owner: request.owner, groups, transactionBytes: observed.transactionBytes };
  if (request.action === "swap" && prepared.action === "swap") {
    const quote = prepared.quote;
    if (!quote || quote.inputMint !== request.inputMint || quote.outputMint !== request.outputMint || quote.inAmount !== request.inAmount) {
      return { ok: false, reason: "The server prepared a different swap than the one you asked for." };
    }
    return guardTrade(
      {
        ...base,
        action: "swap",
        inputMint: request.inputMint,
        outputMint: request.outputMint,
        inAmount: request.inAmount,
        quotedOutAmount: quote.outAmount,
        otherAmountThreshold: quote.otherAmountThreshold,
        pricesUsd: observed.pricesUsd ?? {},
      },
      policy,
    );
  }
  if (request.action === "open" && prepared.action === "open") {
    if (prepared.pool !== request.pool || prepared.shape !== request.shape || prepared.side !== request.side || !prepared.position) {
      return { ok: false, reason: "The server prepared a different position than the one you asked for." };
    }
    return guardTrade(
      {
        ...base,
        action: "open",
        pool: request.pool,
        position: prepared.position,
        shape: request.shape,
        side: request.side,
        width: request.width,
        liveActiveBinId: observed.liveActiveBinId ?? Number.NaN,
        pricesUsd: observed.pricesUsd ?? {},
        requestedUsd: request.amountUsd,
      },
      policy,
    );
  }
  if (request.action === "close" && prepared.action === "close") {
    if (prepared.pool !== request.pool || prepared.position !== request.position) {
      return { ok: false, reason: "The server prepared a different close than the one you asked for." };
    }
    return guardTrade({ ...base, action: "close", pool: request.pool, position: request.position }, policy);
  }
  return { ok: false, reason: "The server prepared a different action than the one you asked for." };
}

// ------------------------------------------------------------------ helpers for the phone

function isSharedRoute(instruction: SerializedInstruction): boolean {
  if (instruction.programId !== JUPITER_PROGRAM_ID) return false;
  try {
    return startsWith(new Uint8Array(getBase64Encoder().encode(instruction.data)), JUPITER_SHARED_ACCOUNTS_ROUTE);
  } catch {
    return false;
  }
}

/** A Kamino vault `withdraw` (with a reserve leg): its reserve accounts, from `tableFrom` on, may come from the vault's table. */
function isVaultReserveWithdraw(instruction: SerializedInstruction): boolean {
  if (instruction.programId !== KVAULT_PROGRAM_ID || instruction.keys.length < KVAULT_WITHDRAW_RESERVE_LAYOUT.minAccounts) return false;
  try {
    return startsWith(decode(instruction.data), KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR);
  } catch {
    return false;
  }
}

/**
 * Every account the guard reads by position, which must therefore be a STATIC key of the
 * compiled message: the wallet's signature covers static keys, while a lookup-table entry is
 * whatever the real table holds when the transaction runs, which the phone only knows from its
 * RPC. Only the venue steps of a Jupiter shared-accounts route (index 13 on) and the reserve
 * accounts of a Kamino vault `withdraw` (index 15 on) may come from a table; the guard reads none
 * of them except to refuse the wallet appearing there.
 */
export function requiredStaticAccounts(group: SerializedInstruction[]): Set<string> {
  const required = new Set<string>();
  for (const instruction of group) {
    required.add(instruction.programId);
    const keys = isSharedRoute(instruction)
      ? instruction.keys.slice(0, JUPITER_SHARED_LAYOUT.legsFrom)
      : isVaultReserveWithdraw(instruction)
        ? instruction.keys.slice(0, KVAULT_WITHDRAW_RESERVE_LAYOUT.tableFrom)
        : instruction.keys;
    for (const key of keys) required.add(key.pubkey);
  }
  // An account that also sits in a venue step is still read by the guard elsewhere.
  return required;
}

/** What an open puts in and how many price-range accounts it creates (read after the guard passed). */
export function openFacts(group: SerializedInstruction[]): { amountX: bigint; amountY: bigint; binArrayInits: number } {
  let amountX = 0n;
  let amountY = 0n;
  let binArrayInits = 0;
  for (const instruction of group) {
    if (instruction.programId !== DLMM_PROGRAM_ID) continue;
    let data: Uint8Array;
    try {
      data = new Uint8Array(getBase64Encoder().encode(instruction.data));
    } catch {
      continue;
    }
    if (startsWith(data, DLMM_DISCRIMINATORS.initializeBinArray)) binArrayInits += 1;
    if (startsWith(data, DLMM_DISCRIMINATORS.addLiquidityByStrategy2) && data.length >= ADD_LIQUIDITY_DATA.amountY + 8) {
      amountX = view(data).getBigUint64(ADD_LIQUIDITY_DATA.amountX, true);
      amountY = view(data).getBigUint64(ADD_LIQUIDITY_DATA.amountY, true);
    }
  }
  return { amountX, amountY, binArrayInits };
}

/**
 * The priority fee a set of Compute Budget instruction bodies would charge, in lamports, with
 * the guard's own rule (no limit set means the 1.4M ceiling). Null when one is unreadable.
 */
export function priorityFeeOf(bodies: Uint8Array[]): bigint | null {
  let price = 0n;
  let units: number | null = null;
  for (const data of bodies) {
    if (data[0] === CU_SET_LIMIT && data.length === 5) units = Math.max(units ?? 0, view(data).getUint32(1, true));
    else if (data[0] === CU_SET_PRICE && data.length === 9) {
      const value = view(data).getBigUint64(1, true);
      if (value > price) price = value;
    } else if (!(data[0] === CU_SET_LOADED_DATA && data.length === 5)) return null;
  }
  return (price * BigInt(units ?? DEFAULT_COMPUTE_UNITS_CEILING) + 999_999n) / 1_000_000n;
}
