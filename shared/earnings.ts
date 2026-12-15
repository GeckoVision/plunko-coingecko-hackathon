// The Earnings tab (founder, 11 Dec 2026): what each part of the saver's money is worth now, what
// they put in, and what it earned or lost, with Plunko's plain read of it. Put in and earned come
// from Kamino's own per-user record (cost basis and PnL); the value now is read from Solana. Every
// rate is Kamino's past figure, never a promise. Pure, no React.
import { formatMoney } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatAmount, formatMoney as formatLocal, formatNumber } from "./i18n/format";
import { PART_LABEL } from "./plan";
import type { VaultPart } from "./vault";

/** What Kamino says about one saver in one vault, in USDC (read as dollars 1:1, like "Worth now"). */
export type VaultPnl =
  | { ok: true; part: VaultPart; costBasisUsd: number; pnlUsd: number; queuedUsd: number; readAt: string; source: "Kamino API" }
  | { ok: false; reason: string };

export type PartInput = {
  part: VaultPart;
  /** Read from Solana; null while reading or when the read failed. */
  valueUsd: number | null;
  pnl: VaultPnl | null;
  /** Kamino's last-90-days rate for the vault, in percent; null when unknown. */
  rate90dPct: number | null;
};

export type Tone = "gain" | "loss" | "flat";

export type PartRow = {
  part: VaultPart;
  name: string;
  valueUsd: number | null;
  putInUsd: number | null;
  earnedUsd: number | null;
  /** Earned over put in, in percent; null when nothing was put in. */
  returnPct: number | null;
  tone: Tone;
  /** Money asked for but still waiting in the vault's queue (the saver reads "waiting line"). */
  queuedUsd: number;
  rate90dPct: number | null;
};

export type EarningsSummary = {
  rows: PartRow[];
  valueUsd: number | null;
  putInUsd: number | null;
  earnedUsd: number | null;
  returnPct: number | null;
  tone: Tone;
  /** USDC in the wallet, not in any vault: earns nothing. */
  idleUsd: number | null;
  /** True when no vault holds anything and nothing was ever put in. */
  empty: boolean;
};

// Under half a cent reads as nothing either way.
const FLAT_USD = 0.005;
// A gain or loss under one cent is "about even": rounding and share-price ticks, never a loss story.
const EVEN_USD = 0.01;

export function toneOf(earned: number | null): Tone {
  if (earned === null || Math.abs(earned) < EVEN_USD) return "flat";
  return earned > 0 ? "gain" : "loss";
}

function sum(values: (number | null)[]): number | null {
  if (values.length === 0 || values.some((v) => v === null)) return null;
  return (values as number[]).reduce((a, b) => a + b, 0);
}

function pctOf(earned: number | null, putIn: number | null): number | null {
  if (earned === null || putIn === null || !(putIn > 0)) return null;
  return (earned / putIn) * 100;
}

export function partRow(input: PartInput, t?: Tr): PartRow {
  const pnl = input.pnl?.ok ? input.pnl : null;
  const putInUsd = pnl ? pnl.costBasisUsd : null;
  const earnedUsd = pnl ? pnl.pnlUsd : null;
  return {
    part: input.part,
    name: t ? t.copy.plan.partLabel[input.part] : PART_LABEL[input.part],
    valueUsd: input.valueUsd,
    putInUsd,
    earnedUsd,
    returnPct: pctOf(earnedUsd, putInUsd),
    tone: toneOf(earnedUsd),
    queuedUsd: pnl ? pnl.queuedUsd : 0,
    rate90dPct: input.rate90dPct,
  };
}

export function earningsSummary(input: { parts: PartInput[]; idleUsd: number | null }, t?: Tr): EarningsSummary {
  const rows = input.parts.map((part) => partRow(part, t));
  const putInUsd = sum(rows.map((r) => r.putInUsd));
  const earnedUsd = sum(rows.map((r) => r.earnedUsd));
  const valueUsd = sum(rows.map((r) => r.valueUsd));
  // Empty only when Kamino confirms nothing was put in and nothing sits in either vault.
  const empty = rows.every((r) => r.putInUsd !== null && r.putInUsd < FLAT_USD && (r.valueUsd ?? 0) < FLAT_USD);
  return { rows, valueUsd, putInUsd, earnedUsd, returnPct: pctOf(earnedUsd, putInUsd), tone: toneOf(earnedUsd), idleUsd: input.idleUsd, empty };
}

/** An amount as the screen writes it: "$1,234.5" rules from goals.formatMoney, or the locale's. */
function usd(amount: number, t?: Tr): string {
  return t ? formatAmount(amount, "USD", t.locale) : formatMoney(amount, "USD");
}

/** "+$1.24", "−$0.30", "$0.00": earnings always carry their sign. */
export function signedMoney(amount: number | null, t?: Tr): string {
  if (amount === null || !Number.isFinite(amount)) return t ? t.copy.home.earnings.cantTell : EARNINGS_LINES.cantTell;
  if (Math.abs(amount) < EVEN_USD) return t ? formatLocal(0, "USD", t.locale, { decimals: 2 }) : "$0.00";
  const text = usd(Math.abs(amount), t);
  return amount > 0 ? `+${text}` : `−${text}`;
}

/** "+0.42%": two decimals, because savings returns are small. */
export function signedPct(pct: number | null, t?: Tr): string {
  if (pct === null || !Number.isFinite(pct)) return "";
  const digits = (value: number) => (t ? formatNumber(value, t.locale, { decimals: 2 }) : value.toFixed(2));
  if (Math.abs(pct) < 0.005) return `${digits(0)}%`;
  return `${pct > 0 ? "+" : "−"}${digits(Math.abs(pct))}%`;
}

/** What one dollar amount would earn in a month at a yearly rate (simple, rate / 12). */
export function monthAtRate(amountUsd: number, ratePct: number): number {
  return (amountUsd * ratePct) / 100 / 12;
}

export const EARNINGS_COPY = {
  title: "Earnings",
  lead: "What your savings earned, part by part. Read live from the savings fund; Plunko never holds your money.",
  valueNow: "Worth now",
  putIn: "You put in",
  earned: "Earned",
  lost: "Lost",
  partsTitle: "Part by part",
  waiting: (amount: string) => `${amount} asked for and waiting in line to come out.`,
  rate: (pct: string) => `Last 90 days: ${pct} a year. A past rate, not a promise.`,
  readTitle: "Plunko's read",
  idle: (amount: string) => `${amount} sits in your wallet and earns nothing. Add it to your plan to put it to work.`,
  emptyTitle: "Nothing earning yet",
  emptyBody: "Once you put dollars in your plan, this shows what each part earns, every day.",
  emptyButton: "Start my plan",
  idleButton: "Add to my plan",
  connectTitle: "Sign in to see your earnings",
  connectBody: "Your earnings are read from your own wallet. Sign in or connect a wallet first.",
  error: "Plunko couldn't read your earnings right now. Pull down to try again.",
  loading: "Reading your account…",
  source: "Source: Kamino (what you put in and earned) and Solana (worth now).",
  foot: "Plunko suggests; you decide.",
} as const;

/** Plunko's read and the other sentences with a number in them, in English (collected as en.home.earnings). */
export const EARNINGS_LINES = {
  cantTell: "Can't tell",
  readGain: (earned: string, putIn: string, pct: string) => `Your money earned ${earned} on ${putIn} put in (${pct}).`,
  readLoss: (lost: string, pct: string) =>
    `Your savings are ${lost} below what you put in (${pct}). In a lending fund this usually means a loan went unpaid or the share price dipped.`,
  readEven: "About even with what you put in so far. Interest shows up as the days pass.",
  readMonth: (part: string, month: string, value: string) => `At its last-90-days rate, ${part} would add about ${month} a month on ${value}. A past rate, not a promise.`,
  readQueued: (amount: string) => `${amount} is waiting in line to come out of Higher yield. It comes out as loans are repaid.`,
} as const;

/**
 * Plunko's read: two or three plain sentences about the numbers above, never a forecast. A loss is
 * named as a loss; a gain is not praised.
 */
export function plunkoRead(summary: EarningsSummary, t?: Tr): string[] {
  const words = t?.copy.home.earnings ?? EARNINGS_LINES;
  const lines: string[] = [];
  if (summary.empty) return lines;
  const earned = summary.earnedUsd;
  if (earned !== null && summary.putInUsd !== null) {
    if (summary.tone === "gain") lines.push(words.readGain(signedMoney(earned, t).slice(1), usd(summary.putInUsd, t), signedPct(summary.returnPct, t)));
    else if (summary.tone === "loss") lines.push(words.readLoss(signedMoney(earned, t).slice(1), signedPct(summary.returnPct, t)));
    else lines.push(words.readEven);
  }
  const best = summary.rows
    .filter((r) => r.valueUsd !== null && r.valueUsd >= 1 && r.rate90dPct !== null)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))[0];
  if (best && best.valueUsd !== null && best.rate90dPct !== null) {
    const month = monthAtRate(best.valueUsd, best.rate90dPct);
    lines.push(words.readMonth(best.name, usd(month, t), usd(best.valueUsd, t)));
  }
  const queued = summary.rows.reduce((a, r) => a + r.queuedUsd, 0);
  if (queued >= FLAT_USD) lines.push(words.readQueued(usd(queued, t)));
  return lines;
}
