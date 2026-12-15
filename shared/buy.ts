// The buy screens' words and arithmetic, pure. Plunko explains; it never advises. The three
// actions render in this order, never sorted, and each answers the same three questions the
// saving options answer.
import {
  BIN_ARRAY_RENT_LAMPORTS,
  binPrice,
  DEFAULT_TRADE_MAX_USD,
  overCap,
  SWAP_PAIRS,
  TOKEN_ACCOUNT_RENT_LAMPORTS,
  TRADE_TOKENS,
  type LiquidityShape,
  type SwapQuoteSummary,
  type TradePreparation,
  type TradeToken,
  tradePool,
} from "./trade";
import { formatShares, type VaultPreparation, type VaultRequest } from "./vault";
import type { Tr } from "./i18n/catalog";
import { earningsFeeLine, earningsFeeRow, TRUST_WORDS } from "./trust-copy";
import { formatMoney } from "./i18n/format";
import type { Locale } from "./i18n/locale";

/**
 * The review screens' words in English (collected as en.review.buy). Sentences with a number in
 * them are functions; the caller formats the number in the screen's language first.
 */
export const BUY_REVIEW_COPY = {
  amount: {
    aboveZero: "Enter an amount above zero.",
    tooSmall: "That amount is too small to swap.",
    needPrice: "Plunko needs a market price to check this amount. Try again in a minute.",
    cap: (cap: string) => `Plunko moves at most ${cap} per transaction. Choose a smaller amount.`,
  },
  lostRent: (accounts: number, sol: string, usd: string | null, cap: string) =>
    `This range needs ${accounts === 1 ? "1 new price-range account" : `${accounts} new price-range accounts`} in the pool: ${sol} SOL${usd ? ` (about ${usd})` : ""} of rent that doesn't come back when you close. Plunko counts it toward the ${cap} limit.`,
  cantTell: "Can't tell",
  rows: {
    putIn: "You put in",
    sharesExpected: "Shares you expect",
    about: (amount: string) => `about ${amount}`,
    readAfter: "Read after it lands",
    sharesLeave: "Shares that leave",
    usdcBack: "USDC you expect back",
    whatLeft: "What is left",
    nothingLeft: "Nothing: every share comes out",
    youReceive: "You receive",
  },
  costs: {
    network: "Network fee",
    account: "One-time account cost",
    relayPaid: "Paid by Plunko",
    checking: "Checking…",
    none: "None",
    back: (sol: string) => `${sol}, back if you close the account`,
    noBack: (sol: string) => `${sol}, doesn't come back`,
    partBack: (sol: string, back: string) => `${sol}, ${back} of it back if you close`,
  },
  funding: {
    needWithRent: (short: string, rent: string) =>
      `You need ${short} more. ${rent} of it opens a new account in your wallet, and you get it back if you ever close that account.`,
    needSol: (short: string) => `You need ${short} more for this, including network fees and rent.`,
    needUsdc: (short: string) => `You need ${short} more for this.`,
  },
  readiness: {
    preview: "This web preview shows what would be signed. To sign, open Plunko inside your wallet app's browser (Phantom or Solflare), or use the Android app.",
    connect: "Connect your wallet to sign.",
    otherWallet: "This was prepared for a different wallet than the one connected. Prepare it again.",
    simulations: "Not every transaction passed its simulation, so nothing will be sent.",
    guard: "Plunko's check on this phone did not pass, so nothing will be sent.",
    funding: "The wallet doesn't hold enough for this yet.",
  },
} as const;

type BuyWords = typeof BUY_REVIEW_COPY | Tr["copy"]["review"]["buy"];

function buyWords(t?: Tr): BuyWords {
  return t?.copy.review.buy ?? BUY_REVIEW_COPY;
}

/** Dollars as the review writes them: "$50" in English, "US$ 50" in Portuguese and Spanish. */
function dollars(amount: number, t?: Tr, decimals = 0): string {
  return t ? formatMoney(amount, "USD", t.locale, { decimals }) : `$${amount.toFixed(decimals)}`;
}

export const BUY_ROUTES = {
  index: "/buy",
  swap: "/buy/swap",
  position: "/buy/position",
  close: "/buy/close",
} as const;

export type BuyActionId = "swap" | "open" | "close";

export interface BuyAction {
  id: BuyActionId;
  title: string;
  line: string;
  route: (typeof BUY_ROUTES)[keyof typeof BUY_ROUTES];
  whoPays: string;
  howLose: string;
  takeOut: string;
}

export const RENT_LINE = "About 0.057 SOL is held as rent for the position account and returned when you close.";

export const BUY_ACTIONS: readonly BuyAction[] = Object.freeze([
  {
    id: "swap",
    title: "Swap USDC and SOL",
    line: "USDC to SOL or JitoSOL, or SOL back to USDC, through Jupiter.",
    route: BUY_ROUTES.swap,
    whoPays: "Nobody pays you for swapping. You pay the pools' trading fee and a small network fee.",
    howLose: "SOL's price can fall after you buy. The price can also move while the swap lands; it stops below the minimum shown.",
    takeOut: "Yes. You can swap back any time, at that day's price.",
  },
  {
    id: "open",
    title: "Open a pool position",
    line: "Put SOL, USDC or both into the SOL/USDC pool over a price range.",
    route: BUY_ROUTES.position,
    whoPays: "People who swap in this pool pay a fee. Part of it goes to positions whose range holds the current price.",
    howLose: "When the price moves through your range you end up holding more of the coin that fell. Fees can be too small to make up for it.",
    takeOut: "Yes, close it any time. You get a mix of SOL and USDC at that day's prices, and the rent comes back.",
  },
  {
    id: "close",
    title: "Close a pool position",
    line: "Take everything out of a position you opened, with its fees and rent.",
    route: BUY_ROUTES.close,
    whoPays: "Nobody. Closing returns what the position holds, the fees it earned and its rent.",
    howLose: "You get the mix the position holds now, which can be worth less than what you put in.",
    takeOut: "This is the taking out. The rent goes back to your wallet.",
  },
] as BuyAction[]);

export interface SwapChoice {
  from: TradeToken;
  to: TradeToken;
  label: string;
}

/** The pairs the server and the guard accept, in the same order. */
export const SWAP_CHOICES: readonly SwapChoice[] = Object.freeze(
  SWAP_PAIRS.map(([from, to]) => ({ from, to, label: `${from} to ${to}` })),
);

// ---- amounts ------------------------------------------------------------------------------

/** Same arithmetic as the server's toAtomic, so the amount the phone asked for is the quote's. */
export function toAtomicAmount(amountUi: number, decimals: number): bigint {
  if (!Number.isFinite(amountUi) || amountUi <= 0) return 0n;
  return BigInt(Math.floor(amountUi * 10 ** decimals + 1e-6));
}

export type AmountCheck = { ok: boolean; reason: string | null; valueUsd: number | null };

/** Money going in is capped at $50; SOL is valued at the price the phone read itself. */
export function swapAmountCheck(input: { from: TradeToken; amountUi: number; solPriceUsd: number | null }, t?: Tr): AmountCheck {
  const { from, amountUi, solPriceUsd } = input;
  const words = buyWords(t).amount;
  if (!Number.isFinite(amountUi) || amountUi <= 0) return { ok: false, reason: words.aboveZero, valueUsd: null };
  if (toAtomicAmount(amountUi, TRADE_TOKENS[from].decimals) <= 0n) {
    return { ok: false, reason: words.tooSmall, valueUsd: null };
  }
  const price = from === "USDC" ? 1 : solPriceUsd;
  if (price === null || !Number.isFinite(price) || price <= 0) {
    return { ok: false, reason: words.needPrice, valueUsd: null };
  }
  const valueUsd = amountUi * price;
  if (overCap(valueUsd, DEFAULT_TRADE_MAX_USD)) {
    return { ok: false, reason: words.cap(dollars(DEFAULT_TRADE_MAX_USD, t)), valueUsd };
  }
  return { ok: true, reason: null, valueUsd };
}

function formatUnits(atomic: bigint, decimals: number): string {
  const negative = atomic < 0n;
  const value = negative ? -atomic : atomic;
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? `.${fraction}` : ""}`;
}

/** "1234.5" as "1,234.5" (en) or "1.234,5" (pt-BR, es), every decimal kept: coin amounts are exact. */
export function localizeDecimal(text: string, locale: Locale): string {
  const negative = text.startsWith("-");
  const [whole, fraction] = (negative ? text.slice(1) : text).split(".");
  const group = locale === "en" ? "," : ".";
  const mark = locale === "en" ? "." : ",";
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? "-" : ""}${grouped}${fraction ? `${mark}${fraction}` : ""}`;
}

/** "0.000005 SOL"; with `t`, the language's decimal mark ("0,000005 SOL"). */
export function formatLamports(lamports: bigint, t?: Tr): string {
  const units = formatUnits(lamports, 9);
  return `${t ? localizeDecimal(units, t.locale) : units} SOL`;
}

/** "12.5 USDC"; with `t`, the language's decimal mark ("12,5 USDC"). */
export function formatUsdcAtomic(atomic: bigint, t?: Tr): string {
  const units = formatUnits(atomic, 6);
  return `${t ? localizeDecimal(units, t.locale) : units} USDC`;
}

/**
 * The open's rent for new price-range accounts, which never comes back, in plain words; null
 * when the open creates none. The count comes from the message this phone compiled.
 */
export function lostRentLine(binArrayInits: number, solPriceUsd: number | null, t?: Tr): string | null {
  if (!Number.isInteger(binArrayInits) || binArrayInits <= 0) return null;
  const sol = (binArrayInits * BIN_ARRAY_RENT_LAMPORTS) / 1e9;
  const usd = solPriceUsd !== null && Number.isFinite(solPriceUsd) ? dollars(sol * solPriceUsd, t, 2) : null;
  const solText = t ? localizeDecimal(sol.toFixed(3), t.locale) : sol.toFixed(3);
  return buyWords(t).lostRent(binArrayInits, solText, usd, dollars(DEFAULT_TRADE_MAX_USD, t));
}

function tokenOf(mint: string): { symbol: string; decimals: number } | null {
  const entry = Object.entries(TRADE_TOKENS).find(([, token]) => token.mint === mint);
  return entry ? { symbol: entry[0], decimals: entry[1].decimals } : null;
}

function formatMintAmount(atomic: string, mint: string): string {
  const token = tokenOf(mint);
  if (!token || !/^\d+$/.test(atomic)) return "Can't tell";
  return `${formatUnits(BigInt(atomic), token.decimals)} ${token.symbol}`;
}

export type QuoteLines = { expectedOut: string; minimumOut: string; venues: string; priceImpact: string };

export function quoteLines(quote: SwapQuoteSummary): QuoteLines {
  const impact = Number(quote.priceImpactPct);
  return {
    expectedOut: formatMintAmount(quote.outAmount, quote.outputMint),
    minimumOut: formatMintAmount(quote.otherAmountThreshold, quote.outputMint),
    venues: quote.routeLabels.length > 0 ? quote.routeLabels.join(", ") : "Can't tell",
    // Jupiter reports price impact as a fraction (0.0012 = 0.12%).
    priceImpact: Number.isFinite(impact) ? `${Number((impact * 100).toFixed(4))}%` : "Can't tell",
  };
}

// ---- positions ----------------------------------------------------------------------------

/** 69 bins: the width the drop lessons replay, inside the one-transaction limit of 70. */
export const DEFAULT_WIDTH = 69;
export const DEFAULT_BIN_STEP = 10;

export function rangePrices(range: { minBinId: number; maxBinId: number }, binStep: number): { min: number; max: number } {
  return { min: binPrice(range.minBinId, binStep), max: binPrice(range.maxBinId, binStep) };
}

/** The drop lesson that replays a shape on real past prices. */
export function lessonForShape(shape: LiquidityShape): string {
  return shape === "BidAsk" ? "drop-bidask" : "drop-pool";
}

export function explorerUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}`;
}

// ---- funding ------------------------------------------------------------------------------

/**
 * What the wallet must hold. `rentLamports` is the part of `lamports` that opens new token
 * accounts in the wallet (it comes back if the account is ever closed); absent when none.
 */
export type FundingNeeds = { lamports: bigint; usdcAtomic: bigint; rentLamports?: bigint };

function atomicOrZero(value: string | null | undefined): bigint {
  return value && /^\d+$/.test(value) ? BigInt(value) : 0n;
}

/**
 * The token a swap delivers into an account of its own (USDC or JitoSOL), or null when it pays
 * out SOL. The phone checks whether the wallet already has that account: a first swap into a
 * token opens it, and its rent belongs in the funding check.
 */
export function swapOutputAccountMint(prepared: TradePreparation): string | null {
  if (prepared.action !== "swap" || !prepared.quote) return null;
  return prepared.quote.outputMint === TRADE_TOKENS.SOL.mint ? null : prepared.quote.outputMint;
}

/**
 * A vault deposit or withdraw: the simulated fees, the rent of the account it opens (the share
 * account on a first deposit, the USDC account on a withdraw into a wallet without one, read
 * from the server's simulation) and, for a deposit, the USDC going in.
 */
export function vaultFundingNeeds(prepared: VaultPreparation): FundingNeeds {
  const usdcNeed = prepared.action === "deposit" ? atomicOrZero(prepared.atomic) : 0n;
  // Plunko's Kora pays the fee (and a deposit's share account): the saver needs only the USDC.
  if (prepared.relayPaid) return { lamports: 0n, usdcAtomic: usdcNeed };
  const fees = prepared.groups.reduce((sum, group) => sum + BigInt(group.simulation?.feeLamports ?? 0), 0n);
  const rent = Number.isSafeInteger(prepared.rentLamports) && prepared.rentLamports > 0 ? BigInt(prepared.rentLamports) : 0n;
  const usdcAtomic = prepared.action === "deposit" ? atomicOrZero(prepared.atomic) : 0n;
  return rent > 0n ? { lamports: fees + rent, usdcAtomic, rentLamports: rent } : { lamports: fees, usdcAtomic };
}

/**
 * What the wallet must hold: what goes in, every rent line, and the simulated network fees.
 * `newTokenAccounts` is how many token accounts this transaction opens that the wallet does not
 * have yet (the phone reads that); each adds a token account's rent.
 */
export function fundingNeeds(prepared: TradePreparation, opts: { newTokenAccounts?: number } = {}): FundingNeeds {
  let lamports = prepared.groups.reduce((sum, group) => sum + BigInt(group.simulation?.feeLamports ?? 0), 0n);
  let usdcAtomic = 0n;
  if (prepared.action === "swap" && prepared.quote) {
    const amount = atomicOrZero(prepared.quote.inAmount);
    if (prepared.quote.inputMint === TRADE_TOKENS.SOL.mint) lamports += amount;
    if (prepared.quote.inputMint === TRADE_TOKENS.USDC.mint) usdcAtomic += amount;
  }
  if (prepared.action === "open") {
    lamports += atomicOrZero(prepared.amountX);
    usdcAtomic += atomicOrZero(prepared.amountY);
    lamports += prepared.rent.reduce((sum, line) => sum + BigInt(line.lamports), 0n);
  }
  const opens = Math.max(0, Math.floor(opts.newTokenAccounts ?? 0));
  if (opens > 0) {
    const rentLamports = BigInt(opens) * BigInt(TOKEN_ACCOUNT_RENT_LAMPORTS);
    return { lamports: lamports + rentLamports, usdcAtomic, rentLamports };
  }
  return { lamports, usdcAtomic };
}

/**
 * What goes in or comes out of a vault move, from the preparation and the device's own record.
 * Costs (network fee, account rent, the Plunko fee) are the review's cost rows: `reviewCostRows`.
 */
export function vaultReviewRows(
  request: VaultRequest,
  prepared: VaultPreparation,
  sharesExpected: bigint | null,
  t?: Tr,
): { label: string; value: string }[] {
  const words = buyWords(t);
  const rows: { label: string; value: string }[] = [];
  const shares = (value: bigint) => (t ? localizeDecimal(formatShares(value), t.locale) : formatShares(value));
  if (prepared.action === "deposit" && request.action === "deposit") {
    rows.push({ label: words.rows.putIn, value: formatUsdcAtomic(BigInt(request.atomic), t) });
    rows.push({ label: words.rows.sharesExpected, value: sharesExpected !== null ? words.rows.about(shares(sharesExpected)) : words.rows.readAfter });
  }
  if (prepared.action === "withdraw") {
    rows.push({ label: words.rows.sharesLeave, value: prepared.shares ? shares(BigInt(prepared.shares)) : words.cantTell });
    rows.push({
      label: words.rows.usdcBack,
      value: prepared.expectedAtomic ? words.rows.about(formatUsdcAtomic(BigInt(prepared.expectedAtomic), t)) : words.cantTell,
    });
    if (prepared.all) rows.push({ label: words.rows.whatLeft, value: words.rows.nothingLeft });
    // Plunko's fee on earnings, with its amount, before the wallet opens (founder, 13 Dec 2026).
    // The amount is the one the phone's vault check holds the transfer instruction to.
    const fee = withdrawFeeAtomic(prepared);
    if (fee > 0n) rows.push(earningsFeeRow(feeDollars(fee, t), t));
    else {
      const trust = t?.copy.home.trust ?? TRUST_WORDS;
      rows.push({ label: trust.feeLabel, value: trust.zeroFeeValue });
    }
    if (prepared.expectedAtomic) {
      const receive = BigInt(prepared.expectedAtomic) - fee;
      rows.push({ label: words.rows.youReceive, value: words.rows.about(feeDollars(receive > 0n ? receive : 0n, t)) });
    }
  }
  return rows;
}

/** The earnings fee a withdrawal's bytes carry, atomic; 0 for a deposit or a withdrawal without one. */
export function withdrawFeeAtomic(prepared: VaultPreparation): bigint {
  if (prepared.action !== "withdraw" || !prepared.plunkoFee) return 0n;
  const text = prepared.plunkoFee.atomic;
  return /^\d{1,20}$/.test(text) ? BigInt(text) : 0n;
}

/** Digital dollars as the review writes them: "$0.46", "US$ 0,46"; under a cent, four decimals. */
function feeDollars(atomic: bigint, t?: Tr): string {
  const usd = Number(atomic) / 1e6;
  const decimals = usd > 0 && usd < 0.01 ? 4 : 2;
  return t ? formatMoney(usd, "USD", t.locale, { decimals }) : `$${usd.toFixed(decimals)}`;
}

/**
 * The signer line's fee for a vault review: a withdrawal's "Plunko fee: 10% of what it earned =
 * $0.46" (or the $0 line when it carries none); undefined for a deposit, which keeps the compiled
 * $0 line.
 */
export function withdrawFeeLine(prepared: VaultPreparation, t?: Tr): string | null | undefined {
  if (prepared.action !== "withdraw") return undefined;
  const fee = withdrawFeeAtomic(prepared);
  if (fee > 0n) return earningsFeeLine(feeDollars(fee, t), t);
  return (t?.copy.home.trust ?? TRUST_WORDS).zeroFee;
}

/** Rent for accounts a move opens: the total, and how much of it comes back when they close. */
export type AccountCost = { lamports: bigint; refundable: bigint };

/** A vault move opens at most one account (the share account, or a USDC account on withdraw); its rent comes back. */
export function vaultAccountCost(prepared: VaultPreparation): AccountCost {
  const rent = Number.isSafeInteger(prepared.rentLamports) && prepared.rentLamports > 0 ? BigInt(prepared.rentLamports) : 0n;
  return { lamports: rent, refundable: rent };
}

/**
 * A trade's account rent: one token account per `newTokenAccounts` (refundable), plus an open's
 * own rent lines (the position comes back on close; a new price-range account does not).
 */
export function tradeAccountCost(prepared: TradePreparation, opts: { newTokenAccounts?: number } = {}): AccountCost {
  const opens = BigInt(Math.max(0, Math.floor(opts.newTokenAccounts ?? 0)));
  let lamports = opens * BigInt(TOKEN_ACCOUNT_RENT_LAMPORTS);
  let refundable = lamports;
  if (prepared.action === "open") {
    for (const line of prepared.rent) {
      lamports += BigInt(line.lamports);
      if (line.refundable) refundable += BigInt(line.lamports);
    }
  }
  return { lamports, refundable };
}

export const COST_LABELS = { network: "Network fee", account: "One-time account cost" } as const;
export const RELAY_PAID_FEE = "Paid by Plunko";

/**
 * The cost rows every signing review shows before the wallet opens: the network fee this phone
 * computed from the compiled bytes and the one-time account cost (rent). The Plunko fee sits on
 * the SignerLine right under them, from the compiled fee. `undefined` means still being read.
 */
export function reviewCostRows(input: {
  networkFee: bigint | null | undefined;
  accountCost: AccountCost | null | undefined;
  /** Plunko's Kora pays the fee and any share-account rent: the saver pays neither and gets no rent back. */
  relayPaid?: boolean;
}, t?: Tr): { label: string; value: string }[] {
  const words = buyWords(t);
  const costs = words.costs;
  if (input.relayPaid) return [{ label: costs.network, value: costs.relayPaid }];
  const { networkFee, accountCost } = input;
  const sol = (lamports: bigint) => formatLamports(lamports, t);
  const network = networkFee === undefined ? costs.checking : networkFee === null ? words.cantTell : sol(networkFee);
  let account: string;
  if (accountCost === undefined) account = costs.checking;
  else if (accountCost === null) account = words.cantTell;
  else if (accountCost.lamports === 0n) account = costs.none;
  else if (accountCost.refundable >= accountCost.lamports) account = costs.back(sol(accountCost.lamports));
  else if (accountCost.refundable === 0n) account = costs.noBack(sol(accountCost.lamports));
  else account = costs.partBack(sol(accountCost.lamports), sol(accountCost.refundable));
  return [
    { label: costs.network, value: network },
    { label: costs.account, value: account },
  ];
}

export type FundingResult = {
  ok: boolean;
  shortLamports: bigint;
  shortUsdcAtomic: bigint;
  /** The part of the SOL shortfall that opens a new account (it comes back); 0n when none. */
  shortRentLamports?: bigint;
  lines: string[];
};

/** The shortfall sentences for a funding result, in the screen's language with `t`. */
export function fundingLines(result: Pick<FundingResult, "shortLamports" | "shortUsdcAtomic" | "shortRentLamports">, t?: Tr): string[] {
  const words = buyWords(t).funding;
  const lines: string[] = [];
  const rent = result.shortRentLamports ?? 0n;
  // Research note 04 section 2: say how much of the shortfall opens an account, and that it comes back.
  if (result.shortLamports > 0n && rent > 0n) lines.push(words.needWithRent(formatLamports(result.shortLamports, t), formatLamports(rent, t)));
  else if (result.shortLamports > 0n) lines.push(words.needSol(formatLamports(result.shortLamports, t)));
  if (result.shortUsdcAtomic > 0n) lines.push(words.needUsdc(formatUsdcAtomic(result.shortUsdcAtomic, t)));
  return lines;
}

export function fundingCheck(funds: { lamports: bigint; usdcAtomic: bigint }, needs: FundingNeeds): FundingResult {
  const shortLamports = needs.lamports > funds.lamports ? needs.lamports - funds.lamports : 0n;
  const shortUsdcAtomic = needs.usdcAtomic > funds.usdcAtomic ? needs.usdcAtomic - funds.usdcAtomic : 0n;
  const shortRentLamports =
    shortLamports > 0n && needs.rentLamports && needs.rentLamports > 0n ? (needs.rentLamports < shortLamports ? needs.rentLamports : shortLamports) : 0n;
  const lines = fundingLines({ shortLamports, shortUsdcAtomic, shortRentLamports });
  return { ok: lines.length === 0, shortLamports, shortUsdcAtomic, shortRentLamports, lines };
}

// ---- sending ------------------------------------------------------------------------------

export type SendInputs = {
  mode: "wallet" | "preview";
  connected: string | null;
  owner: string | null;
  simulationsOk: boolean;
  guardOk: boolean;
  fundingOk: boolean;
  sending: boolean;
};

/** The claim screen's rule for trades: every condition must hold, or nothing is sent. */
export function sendReadiness(input: SendInputs, t?: Tr): { canSend: boolean; reason: string | null } {
  const words = buyWords(t).readiness;
  if (input.mode !== "wallet") return { canSend: false, reason: words.preview };
  if (!input.connected) return { canSend: false, reason: words.connect };
  if (!input.owner || input.connected !== input.owner) return { canSend: false, reason: words.otherWallet };
  if (!input.simulationsOk) return { canSend: false, reason: words.simulations };
  if (!input.guardOk) return { canSend: false, reason: words.guard };
  if (!input.fundingOk) return { canSend: false, reason: words.funding };
  if (input.sending) return { canSend: false, reason: null };
  return { canSend: true, reason: null };
}

// ---- closing ------------------------------------------------------------------------------

/** Positions Plunko can close: DLMM, in a pool it lists. Order kept as read. */
export function closablePositions<T extends { protocol: string; poolAddress: string }>(positions: readonly T[]): T[] {
  return positions.filter((position) => position.protocol === "DLMM" && tradePool(position.poolAddress) !== null);
}

export function closeHref(pool: string, position: string) {
  return { pathname: BUY_ROUTES.close, params: { pool, position } } as const;
}

/**
 * Where a drop lesson's result leads when the user wants to do it for real: the weekly-buying
 * lesson to a swap, the pool lessons to a position, any other drop lesson to the action list.
 * Lessons outside the drop track lead nowhere.
 */
export function buyRouteForLesson(lessonId: string): (typeof BUY_ROUTES)[keyof typeof BUY_ROUTES] | null {
  if (!lessonId.startsWith("drop-")) return null;
  if (lessonId === "drop-weekly") return BUY_ROUTES.swap;
  if (lessonId === "drop-pool" || lessonId === "drop-bidask") return BUY_ROUTES.position;
  return BUY_ROUTES.index;
}
