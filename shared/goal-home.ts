// The Goal home (R1-b, founder 11 Dec 2026; Figma "6a Goal home"): the goal's name with a plain
// pill, the dollars saved with the same amount in the saver's own money, a bar, and three facts
// (days left, next deposit, plan). Pure, no React. Every rule here is a straight line on purpose:
// it says where the saver is against an even monthly plan, never a forecast.
import { PLUNKO_EARNINGS_FEE_PCT } from "./earnings-fee";
import { formatIn } from "./country";
import { LOCAL_CURRENCIES, dayLabel, formatMoney, type GoalPicture, type LocalCurrency } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatAmount, formatMoney as formatLocal, formatNumber, formatPercent } from "./i18n/format";
import { vaultHolds } from "./memory";
import type { ProfileId } from "./profiles";

export type GoalPill = "On track" | "Behind" | "Just started";

function monthIndex(month: string): number | null {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) return null;
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

function nowIndex(now: Date): number {
  return now.getFullYear() * 12 + now.getMonth();
}

/**
 * Where the saver stands against an even plan from the month of the first deposit to the goal
 * month. "Just started" before a first deposit and during its month; then "On track" when the
 * dollars counted reach the straight line for the months gone (the current month included),
 * otherwise "Behind". Null when there is nothing to measure (no target, no date, no reading).
 */
export function goalPill(input: {
  savedUsd: number | null;
  targetUsd: number | null;
  goalBy: string | null;
  firstDepositDay: string | null;
  now: Date;
}): GoalPill | null {
  const { savedUsd, targetUsd, goalBy, firstDepositDay, now } = input;
  if (targetUsd === null || !(targetUsd > 0) || !goalBy) return null;
  const end = monthIndex(goalBy);
  if (end === null) return null;
  if (!firstDepositDay) return "Just started";
  const start = monthIndex(firstDepositDay);
  if (start === null) return "Just started";
  const current = nowIndex(now);
  if (current <= start) return "Just started";
  if (savedUsd === null) return null;
  if (savedUsd >= targetUsd) return "On track";
  const total = Math.max(1, end - start + 1);
  const gone = Math.min(total, current - start + 1);
  const expected = (targetUsd * gone) / total;
  return savedUsd >= expected ? "On track" : "Behind";
}

/** The last day of a "YYYY-MM" month, as a local date at noon (no time-zone edge). */
function lastDayOf(month: string): Date | null {
  const index = monthIndex(month);
  if (index === null) return null;
  const y = Math.floor(index / 12);
  const m = index % 12;
  return new Date(y, m + 1, 0, 12);
}

function dayString(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

/** The Goal home's words, in English (collected as en.home.goal). */
export const GOAL_HOME_COPY = {
  pills: { "On track": "On track", Behind: "Behind", "Just started": "Just started" } as Record<GoalPill, string>,
  daysLeft: "Days left",
  nextDeposit: "Next deposit",
  plan: "Plan",
  stillTitle: "Still a dollar",
  freezeTitle: "Who can freeze this?",
  addAmount: "Add an amount to see your monthly step",
  /** "$300 of $600" on Me's plan card. */
  savedOf: (saved: string, target: string) => `${saved} of ${target}`,
  /** "$300 by 31 Dec". */
  dueBy: (amount: string, day: string) => `${amount} by ${day}`,
  planNames: { conservative: "Steady dollars", balanced: "Half Steady, half Higher yield", aggressive: "Higher yield" } as Record<ProfileId, string>,
  /** "Steady dollars · about 4.4%". */
  planRate: (name: string, pct: string) => `${name} · about ${pct}`,
  /** "of $600". */
  of: (target: string) => `of ${target}`,
  walletOnly: (amount: string) => `${amount} is in your wallet, not in your plan yet. Your first deposit puts it to work.`,
  /** After a deposit: "$1.50 of this is in your wallet, not in your plan yet." */
  walletPart: (amount: string) => `${amount} more is in your wallet, not in your plan yet.`,
  walletLine: `Your wallet signs. Plunko never holds your money. Saving is free; Plunko keeps ${PLUNKO_EARNINGS_FEE_PCT}% of earnings when you withdraw.`,
  officialRate: "official rate",
} as const;

/** "52 · 28 Feb 2027": whole days to the goal month's last day, and that day. Null without a date. */
export function daysLeftLine(goalBy: string | null, now: Date, t?: Tr): string | null {
  if (!goalBy) return null;
  const end = lastDayOf(goalBy);
  if (!end) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.max(0, Math.round((end.getTime() - today.getTime()) / 86_400_000));
  return `${days} · ${dayLabel(dayString(end), true, t?.copy.dates)}`;
}

/**
 * "$300 by 31 Dec": this month's even step, due by the month's last day; once this month's deposit
 * landed, next month's step and its last day. Null without an amount to put aside.
 */
export function nextDepositLine(input: { monthlyUsd: number | null; monthKept: boolean; now: Date }, t?: Tr): string | null {
  const { monthlyUsd, monthKept, now } = input;
  if (monthlyUsd === null || !(monthlyUsd > 0)) return null;
  const due = new Date(now.getFullYear(), now.getMonth() + (monthKept ? 2 : 1), 0, 12);
  const words = t?.copy.home.goal ?? GOAL_HOME_COPY;
  const amount = t ? formatAmount(Math.ceil(monthlyUsd), "USD", t.locale) : formatMoney(Math.ceil(monthlyUsd), "USD");
  return words.dueBy(amount, dayLabel(dayString(due), false, t?.copy.dates));
}

/** "Steady dollars · about 4.4%"; the rate is left out until Kamino answers. */
export function planRowLine(profile: ProfileId, ratePct: number | null, t?: Tr): string {
  const words = t?.copy.home.goal ?? GOAL_HOME_COPY;
  const name = words.planNames[profile];
  if (ratePct === null || !Number.isFinite(ratePct)) return name;
  return words.planRate(name, t ? formatPercent(ratePct, t.locale) : `${ratePct.toFixed(1)}%`);
}

/** A local amount, whole: "Bs 2,985" in English, "Bs 2.985" in Portuguese and Spanish. */
function inLocal(amount: number, local: LocalCurrency, t?: Tr): string {
  return t ? formatLocal(Math.round(amount), local, t.locale) : formatIn(amount, local);
}

/**
 * "of $600 · Bs 2,985 of Bs 6,000": the target in dollars, then saved and target in the saver's own
 * money at the dated rate. Dollars only when the local money is dollars or there is no rate.
 */
export function savedOfLine(input: {
  savedUsd: number | null;
  targetUsd: number;
  local: LocalCurrency;
  perDollar: number | null;
}, t?: Tr): string {
  const { savedUsd, targetUsd, local, perDollar } = input;
  const words = t?.copy.home.goal ?? GOAL_HOME_COPY;
  const base = words.of(t ? formatAmount(targetUsd, "USD", t.locale) : formatMoney(targetUsd, "USD"));
  if (local === "USD" || perDollar === null || !(perDollar > 0)) return base;
  const target = targetUsd * perDollar;
  const saved = savedUsd === null ? null : savedUsd * perDollar;
  return saved === null ? `${base} · ${inLocal(target, local, t)}` : `${base} · ${words.savedOf(inLocal(saved, local, t), inLocal(target, local, t))}`;
}

/**
 * The wallet's loose dollars, on their own line: the goal counts only the savings fund
 * (goalSavedUsd), so this line says how much more sits in the wallet, outside the plan. Before the
 * first deposit it adds that the deposit puts it to work. Null with nothing in the wallet.
 * `savedUsd` is kept for callers; the line reads only the wallet.
 */
export function walletOnlyLine(
  input: { savedUsd: number | null; firstDepositDay: string | null; vaultUsd?: number | null; walletUsd?: number | null },
  t?: Tr,
): string | null {
  const { firstDepositDay, vaultUsd, walletUsd } = input;
  const words = t?.copy.home.goal ?? GOAL_HOME_COPY;
  if (walletUsd == null || !(walletUsd >= 0.01)) return null;
  const cents = Math.floor(Math.round(walletUsd * 1e6) / 1e4) / 100;
  const amount = t ? formatAmount(cents, "USD", t.locale) : formatMoney(cents, "USD");
  return firstDepositDay || vaultHolds(vaultUsd) ? words.walletPart(amount) : words.walletOnly(amount);
}

/** The wallet line under the two buttons: putting money in is free; the fee is on earnings, at withdrawal. */
export const GOAL_WALLET_LINE = GOAL_HOME_COPY.walletLine;

function clock(at: string): string | null {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * The "Still a dollar" card's line: "1 USDC = Bs 12.16 · CoinGecko, 14:02" in the saver's own
 * money, or "1 USDC = $0.9998 · CoinGecko, 14:02" for dollars. Null with nothing read.
 */
export function stillDollarLine(input: {
  local: LocalCurrency;
  localRate: { rate: number; readAt: string; official: boolean } | null;
  usd: { price: number; readAt: string } | null;
}, t?: Tr): string | null {
  const { local, localRate, usd } = input;
  if (local !== "USD" && localRate && localRate.rate > 0) {
    const at = clock(localRate.readAt);
    const official = (t?.copy.home.goal ?? GOAL_HOME_COPY).officialRate;
    const source = `${localRate.official ? `${official} · ` : ""}CoinGecko${at ? `, ${at}` : ""}`;
    if (t) return `1 USDC = ${formatLocal(localRate.rate, local, t.locale, { decimals: 2 })} · ${source}`;
    const symbol = LOCAL_CURRENCIES.find((c) => c.id === local)?.symbol ?? "";
    const sep = /^[A-Za-z]+$/.test(symbol) ? " " : "";
    return `1 USDC = ${symbol}${sep}${formatNumber(localRate.rate, "en", { decimals: 2 })} · ${source}`;
  }
  if (usd && usd.price > 0) {
    const at = clock(usd.readAt);
    const price = t ? formatLocal(usd.price, "USD", t.locale, { decimals: 4 }) : `$${usd.price.toFixed(4)}`;
    return `1 USDC = ${price} · CoinGecko${at ? `, ${at}` : ""}`;
  }
  return null;
}

/** Each goal picture's name, for a screen reader and the picture chooser. */
export const PICTURE_LABEL: Record<GoalPicture, string> = {
  plane: "Plane",
  phone: "Phone",
  home: "Home",
  study: "Study",
  gift: "Gift",
  bike: "Bike",
  heart: "Heart",
  music: "Music",
  shield: "Shield",
};

/** The goal pieces' words (components/kobby/goal-ui.tsx), in English (collected as en.home.goalUi). */
export const GOAL_UI_COPY = {
  yourGoal: "Your goal",
  pictures: PICTURE_LABEL,
  pictureA11y: (picture: string) => `Goal picture: ${picture}`,
  noPicture: "No goal picture yet",
  /** "of $600" after the saved amount. */
  of: (target: string) => `of ${target}`,
  addAmountHint: "add an amount to see how far",
  barA11y: "Savings counted toward the goal",
  sourceA11y: (source: string, at: string) => `${source}, read ${at}. Opens the source.`,
  read: (at: string) => `read ${at}`,
  liveRead: (at: string) => `Live read · ${at}. Rates change every day.`,
  snapshot: (at: string) => `Snapshot · ${at}. Rates change every day.`,
  pretendTitle: "Add pretend money",
  pretendBody: "Nothing real moves. This only fills your goal bar.",
  pretendAdd: (amount: string) => `Add ${amount}`,
  close: "Close",
} as const;
