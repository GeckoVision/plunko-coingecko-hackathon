// What the app remembers about the user's own moves, on the phone only: one receipt per deposit or
// withdrawal that landed and matched what Plunko checked, and the last reading of the savings.
// From those two it writes the landed moment, the return card on the Goal tab and the receipts
// list on Track. Pure: no React, no storage, no network. Nothing here leaves the phone.
//
// Rules: only the user's own confirmed move writes a receipt (never interest, never a return
// address, never an unverified send). Every past number carries its date. A change smaller than
// one cent is never shown.
import { dayLabel, formatMoney, type Currency } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatAmount, formatMoney as formatLocal } from "./i18n/format";
import { VAULT_PARTS, type VaultPart } from "./vault";

export const RECEIPT_KINDS = ["deposit", "withdraw"] as const;
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];

export interface Receipt {
  kind: ReceiptKind;
  part: VaultPart;
  /** Dollars moved; null when a "withdraw all" could not say. */
  usd: number | null;
  /** When it landed, ISO. */
  at: string;
  /** The transaction's signature: public chain data, kept so the user can open it again. */
  signature: string;
  /** True for the "$1 to try" deposit. */
  trial?: true;
}

/** The newest receipts kept; older ones stay on chain, where they always were. */
export const MAX_RECEIPTS = 200;

const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** The receipt, or null when a field holds a value it cannot have. */
export function sanitizeReceipt(value: unknown): Receipt | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (!RECEIPT_KINDS.includes(r.kind as ReceiptKind) || !VAULT_PARTS.includes(r.part as VaultPart)) return null;
  if (typeof r.signature !== "string" || !SIGNATURE.test(r.signature)) return null;
  if (typeof r.at !== "string" || !Number.isFinite(Date.parse(r.at))) return null;
  const usd = typeof r.usd === "number" && Number.isFinite(r.usd) && r.usd >= 0 ? Math.round(r.usd * 100) / 100 : null;
  if (r.usd !== null && r.usd !== undefined && usd === null) return null;
  const receipt: Receipt = { kind: r.kind as ReceiptKind, part: r.part as VaultPart, usd, at: r.at, signature: r.signature };
  if (r.trial === true && receipt.kind === "deposit") receipt.trial = true;
  return receipt;
}

/** A stored list, cleaned: bad entries dropped, one receipt per signature, the newest kept. */
export function sanitizeReceipts(value: unknown): Receipt[] {
  if (!Array.isArray(value)) return [];
  const kept: Receipt[] = [];
  for (const item of value) {
    const receipt = sanitizeReceipt(item);
    if (receipt && !kept.some((r) => r.signature === receipt.signature)) kept.push(receipt);
  }
  return kept.slice(-MAX_RECEIPTS);
}

/** The list with one more receipt. The same signature is never written twice. */
export function appendReceipt(receipts: readonly Receipt[], next: Receipt): Receipt[] {
  const receipt = sanitizeReceipt(next);
  if (!receipt || receipts.some((r) => r.signature === receipt.signature)) return [...receipts];
  return [...receipts, receipt].slice(-MAX_RECEIPTS);
}

export function hasDeposit(receipts: readonly Receipt[]): boolean {
  return receipts.some((r) => r.kind === "deposit");
}

/**
 * A vault position worth at least a cent, read from Solana: a deposit even when this phone holds no
 * receipt for it (a restored session, a re-run onboarding). Earnings counts the same money.
 */
export function vaultHolds(vaultUsd: number | null | undefined): boolean {
  return vaultUsd != null && vaultUsd >= 0.01;
}

/** True when every deposit so far was the "$1 to try": the full first step is still ahead. */
export function trialOnly(receipts: readonly Receipt[]): boolean {
  const deposits = receipts.filter((r) => r.kind === "deposit");
  return deposits.length > 0 && deposits.every((r) => r.trial === true);
}

export type TrialStage = "none" | "in" | "out";

/**
 * Where the "$1 to try" stands: not made, in the vault, or taken back out (a withdrawal from the
 * steady part after it). "in" is when Track offers "Take the $1 back out".
 */
export function trialStage(receipts: readonly Receipt[]): TrialStage {
  const index = receipts.findIndex((r) => r.kind === "deposit" && r.trial === true);
  if (index < 0) return "none";
  return receipts.slice(index + 1).some((r) => r.kind === "withdraw" && r.part === "steady") ? "out" : "in";
}

/** Dollars put in through Plunko less dollars taken out, never below zero; null with no receipts. */
export function putInUsd(receipts: readonly Receipt[]): number | null {
  if (receipts.length === 0) return null;
  let cents = 0;
  for (const r of receipts) cents += Math.round((r.usd ?? 0) * 100) * (r.kind === "deposit" ? 1 : -1);
  return Math.max(0, cents) / 100;
}

/** The local calendar day of a receipt, "YYYY-MM-DD". */
export function receiptDay(receipt: Pick<Receipt, "at">): string {
  const date = new Date(receipt.at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** First 4 and last 4 characters: the same rule as a wallet address. */
export function shortSignature(signature: string): string {
  return signature.length <= 9 ? signature : `${signature.slice(0, 4)}…${signature.slice(-4)}`;
}

/** The sentences with a number or a date in them, in English (collected as en.home.memory). */
export const MEMORY_LINES = {
  trialDeposit: "$1 to try",
  deposit: "deposit",
  withdrawal: "withdrawal",
  allOfIt: "all of it",
  allOfItCap: "All of it",
  receiptsSummary: (n: number) => `${n} ${n === 1 ? "move" : "moves"} through Plunko, kept on this phone only.`,
  stillThere: (amount: string, day: string) => `Still there. ${amount} in your own wallet and vault, read ${day}.`,
  monthStep: (month: string, amount: string) => `${month}'s step is ${amount}. The button below adds it.`,
  change: (before: string, beforeDay: string, now: string, nowDay: string) => `${before} on ${beforeDay}. ${now} on ${nowDay}.`,
  changeSub: "Both read from your own wallet and vault. Connect your wallet to refresh.",
  refresh: "Connect your wallet to refresh.",
  outAll: "At that reading, all of it could come out.",
  outAbout: (amount: string) => `At that reading, about ${amount} of it could come out.`,
  steadyPart: "the steady part",
  higherPart: "the higher part",
  isIn: (amount: string, where: string) => `${amount} is in ${where}.`,
  isBack: (amount: string) => `${amount} is back in your own wallet.`,
  trialIn: "You can take it back out now.",
  trialOut: "The way out works.",
  saved: (saved: string, target: string, pct: number, phrase: string) => `${saved} of ${target} saved, ${pct}% of ${phrase}.`,
  /** The moment card's eyebrow. */
  landed: "It landed",
  back: "It is back",
  transactionA11y: (signature: string) => `Transaction ${signature}`,
} as const;

function cents(usd: number, t?: Tr): string {
  return t ? formatLocal(usd, "USD", t.locale, { decimals: 2 }) : `$${usd.toFixed(2)}`;
}

function money(usd: number, t?: Tr): string {
  return t ? formatAmount(usd, "USD", t.locale) : formatMoney(usd, "USD");
}

/** "9 Dec 2026, deposit, Steady dollars, $35.00". `partLabels` is PART_LABEL from shared/plan.ts. */
export function receiptLine(receipt: Receipt, partLabels: Readonly<Record<VaultPart, string>>, t?: Tr): string {
  const words = t?.copy.home.memory ?? MEMORY_LINES;
  const what = receipt.kind === "deposit" ? (receipt.trial ? words.trialDeposit : words.deposit) : words.withdrawal;
  const amount = receipt.usd === null ? words.allOfIt : cents(receipt.usd, t);
  return `${dayLabel(receiptDay(receipt), true, t?.copy.dates)}, ${what}, ${partLabels[receipt.part]}, ${amount}`;
}

/** "3 moves through Plunko, kept on this phone only." */
export function receiptsSummary(receipts: readonly Receipt[], t?: Tr): string {
  return (t?.copy.home.memory ?? MEMORY_LINES).receiptsSummary(receipts.length);
}

// ---- the last reading ----------------------------------------------------------------------

export interface LastReading {
  /** What Track counted: USDC in the wallet plus the vault values, dollars. */
  savedUsd: number;
  /** The vault values alone, dollars; null when they were not read. */
  vaultUsd: number | null;
  /** The steady vault's share price at that reading; null when not read. */
  tokensPerShare: string | null;
  /** What could come out at that reading, dollars; null when it could not be worked out. */
  outNowUsd: number | null;
  /** The local day of the reading, "YYYY-MM-DD". */
  day: string;
  /** The reading before it, from an earlier day: what "since" compares with. */
  since: { savedUsd: number; day: string } | null;
}

const money2 = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null);

export function sanitizeReading(value: unknown): LastReading | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const savedUsd = money2(r.savedUsd);
  if (savedUsd === null || typeof r.day !== "string" || !DAY.test(r.day)) return null;
  const s = r.since && typeof r.since === "object" ? (r.since as Record<string, unknown>) : null;
  const sinceSaved = s ? money2(s.savedUsd) : null;
  const since = s && sinceSaved !== null && typeof s.day === "string" && DAY.test(s.day) && s.day < r.day ? { savedUsd: sinceSaved, day: s.day } : null;
  return {
    savedUsd,
    vaultUsd: money2(r.vaultUsd),
    tokensPerShare: typeof r.tokensPerShare === "string" && /^\d+(\.\d+)?$/.test(r.tokensPerShare) ? r.tokensPerShare.slice(0, 40) : null,
    outNowUsd: money2(r.outNowUsd),
    day: r.day,
    since,
  };
}

export type ReadingInput = Pick<LastReading, "savedUsd" | "vaultUsd" | "tokensPerShare" | "outNowUsd">;

/**
 * The reading to store after Track read the wallet. A reading on a later day keeps the one before
 * it as `since`; a second reading on the same day replaces the first and keeps its `since`.
 */
export function nextReading(previous: LastReading | null, reading: ReadingInput, day: string): LastReading {
  const since = !previous ? null : previous.day < day ? { savedUsd: previous.savedUsd, day: previous.day } : previous.since;
  return {
    savedUsd: Math.round(reading.savedUsd * 100) / 100,
    vaultUsd: reading.vaultUsd === null ? null : Math.round(reading.vaultUsd * 100) / 100,
    tokensPerShare: reading.tokensPerShare,
    outNowUsd: reading.outNowUsd === null ? null : Math.round(reading.outNowUsd * 100) / 100,
    day,
    since,
  };
}

export function sameReading(a: LastReading | null, b: LastReading | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * What could come out now: the USDC in the wallet (all of it) plus, for each vault that holds
 * money, the smaller of its value and the vault's free cash. Null when a vault that holds money
 * has no reading of its free cash, so the figure is never a guess.
 */
export function outNowUsd(input: {
  usdc: number | null;
  steadyUsd: number | null;
  higherUsd: number | null;
  steadyFreeUsd: number | null;
  higherFreeUsd: number | null;
}): number | null {
  if (input.usdc === null) return null;
  let total = input.usdc;
  for (const [held, free] of [
    [input.steadyUsd, input.steadyFreeUsd],
    [input.higherUsd, input.higherFreeUsd],
  ] as const) {
    if (held === null || !(held > 0)) continue;
    if (free === null || !Number.isFinite(free)) return null;
    total += Math.min(held, Math.max(0, free));
  }
  return Math.round(total * 100) / 100;
}

// ---- the return card on the Goal tab -------------------------------------------------------

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Whole days from a "YYYY-MM-DD" day to another; NaN when the first is missing. */
export function daysSince(from: string | null, today: string): number {
  return from ? daysBetween(from, today) : Number.NaN;
}

export const RETURN_DAYS = Object.freeze({ still: 1, change: 6, month: 29 });

export type ReturnCardKind = "still" | "change" | "month";

export interface ReturnCard {
  kind: ReturnCardKind;
  line: string;
  sub: string | null;
}

/** "Still there. $50.07 in your own wallet and vault, read 9 Dec 2026." */
export function stillThereLine(reading: Pick<LastReading, "savedUsd" | "day">, t?: Tr): string {
  return (t?.copy.home.memory ?? MEMORY_LINES).stillThere(money(reading.savedUsd, t), dayLabel(reading.day, true, t?.copy.dates));
}

/**
 * The card a saver sees on coming back, from the last reading and the receipts only (no wallet,
 * no network). The day after the first deposit and later: what is still there, with its date,
 * and what could come out at that reading. A week on: the change since the reading before, as
 * two dated totals, and never when it is under a cent. A month on, with this month's deposit
 * not made: the month's step, which the button below adds in one tap. Null before any deposit,
 * on the deposit's own day, with no reading, and for a goal that is not in dollars.
 */
export function returnCard(input: {
  today: string;
  firstDepositDay: string | null;
  receipts: readonly Receipt[];
  lastReading: LastReading | null;
  currency: Currency;
  /** This month's step in dollars; null when the goal has no amount or date. */
  monthly: number | null;
  /** True when a deposit from this app already landed this month. */
  monthKept: boolean;
  /** "December". */
  monthName: string;
}, t?: Tr): ReturnCard | null {
  const words = t?.copy.home.memory ?? MEMORY_LINES;
  const day = (d: string) => dayLabel(d, true, t?.copy.dates);
  const { lastReading } = input;
  if (input.currency !== "USD" || !lastReading) return null;
  const firstReceipt = input.receipts.find((r) => r.kind === "deposit");
  const first = input.firstDepositDay ?? (firstReceipt ? receiptDay(firstReceipt) : null);
  if (!first) return null;
  const days = daysBetween(first, input.today);
  if (!Number.isFinite(days) || days < RETURN_DAYS.still) return null;
  const still = stillThereLine(lastReading, t);

  if (days >= RETURN_DAYS.month && !input.monthKept && input.monthly !== null && input.monthly > 0) {
    return { kind: "month", line: still, sub: words.monthStep(input.monthName, money(input.monthly, t)) };
  }
  const since = lastReading.since;
  if (days >= RETURN_DAYS.change && since && Math.abs(lastReading.savedUsd - since.savedUsd) >= 0.01) {
    return {
      kind: "change",
      line: words.change(money(since.savedUsd, t), day(since.day), money(lastReading.savedUsd, t), day(lastReading.day)),
      sub: words.changeSub,
    };
  }
  const out = lastReading.outNowUsd;
  const sub =
    out === null
      ? words.refresh
      : out + 0.005 >= lastReading.savedUsd
        ? words.outAll
        : words.outAbout(money(out, t));
  return { kind: "still", line: still, sub };
}

// ---- the landed moment ---------------------------------------------------------------------

export interface MomentText {
  /** What moved, in one line. */
  line: string;
  /** The saved amount and its share of the goal; null until the wallet was read. */
  saved: string | null;
}

/**
 * The words on the moment card after the user's own deposit or withdrawal landed and matched.
 * The saved line counts what Track counts, so a deposit that moved USDC from the wallet into a
 * vault shows the same total it had: the money changed place, not amount.
 */
export function momentText(input: {
  kind: ReceiptKind;
  part: VaultPart;
  usd: number | null;
  trial?: boolean;
  saved: number | null;
  target: number | null;
  pct: number | null;
  phrase: string;
}, t?: Tr): MomentText {
  const words = t?.copy.home.memory ?? MEMORY_LINES;
  const where = input.part === "steady" ? words.steadyPart : words.higherPart;
  const amount = input.usd === null ? words.allOfItCap : cents(input.usd, t);
  const line =
    input.kind === "deposit"
      ? `${words.isIn(amount, where)}${input.trial ? ` ${words.trialIn}` : ""}`
      : `${words.isBack(amount)}${input.trial ? ` ${words.trialOut}` : ""}`;
  const saved =
    input.saved === null || input.target === null || !(input.target > 0) || input.pct === null
      ? null
      : words.saved(money(input.saved, t), money(input.target, t), input.pct, input.phrase);
  return { line, saved };
}

export const MEMORY_COPY = {
  receiptsTitle: "Your receipts",
  receiptsEmpty: "No receipts yet. A deposit or a withdrawal you sign here is kept on this phone.",
  momentDetails: "This receipt is kept on this phone only. The transaction is public on Solana, like every transaction.",
  viewTransaction: "View the transaction on Solscan",
  takeTrialOut: "Take the $1 back out",
  takeTrialOutLine: "Your $1 is in the steady part. Take it back out to see the way out work.",
  fullStep: "Now make my first deposit",
  connectToRefresh: "Connect your wallet to refresh",
} as const;
