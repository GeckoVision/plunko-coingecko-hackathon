// What Track, Sign and the Goal tab say as the goal moves (warm copy, 9 Dec 2026): the first
// deposit, a month's add, the four milestones, a month with no deposit, a withdrawal's effect on
// the date, and coming back after a gap. Pure text selection, so every line can be tested.
// Rules: the goal's own name wherever it has one; every month and amount counts only what was
// put in; no praise for size, no blame for a gap, no exclamation marks.
import { addMonths, formatMoney, monthLabel, monthlyAmount, monthsLeft, monthsToGoal, type Currency } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatAmount, formatMoney as formatLocal } from "./i18n/format";

/** Track's lines and the goal's moments, in English; collected as en.moneyMove.track. */
export const TRACK_LINES = {
  months: (n: number) => `${n} ${n === 1 ? "month" : "months"}`,
  monthsLeft: (months: string) => `${months} left.`,
  quarter: (part: string, target: string, phrase: string) => `A quarter of ${phrase} is saved: ${part} of ${target}.`,
  half: (part: string, target: string, phrase: string) => `Half of ${phrase} is saved: ${part} of ${target}.`,
  threeQuarters: (left: string, phrase: string) => `Three quarters saved. ${left} left for ${phrase}.`,
  threeQuartersNext: "Planning to use it soon? Start the higher part's withdrawal early. It can wait in a queue.",
  whole: (phraseCap: string, target: string) => `${phraseCap} is saved. ${target}, in dollars.`,
  wholeIn: (phraseCap: string, target: string, months: string) => `${phraseCap} is saved. ${target}, in dollars, in ${months}.`,
  wholeNext: "Take it out when you are ready.",
  wholeNextQueue: "Take it out when you are ready. The higher part can wait in a queue.",
  missedFact: (month: string) => `No deposit through Plunko in ${month}. What you saved is still there.`,
  missedWays: (fact: string, catchUp: string, goalMonth: string, same: string, phrase: string, moved: string) =>
    `${fact} ${catchUp} a month keeps ${goalMonth}. Or keep ${same}, and ${phrase} moves to ${moved}.`,
  keepMonth: (month: string) => `Keep ${month}`,
  moveDate: "Move the date",
  started: (phrase: string) => `You started saving for ${phrase}.`,
  startedSaved: (phrase: string, saved: string, target: string) => `You started saving for ${phrase}. ${saved} of ${target} is saved in dollars.`,
  landedSteady: (amount: string) => `Done. ${amount} is in the steady part.`,
  landedHigher: (amount: string) => `Done. ${amount} is in the higher part.`,
  monthDone: (month: string) => `${month[0].toUpperCase()}${month.slice(1)} is done.`,
  monthDoneLeft: (done: string, months: string, phrase: string) => `${done} ${months} left to ${phrase}.`,
  addToPlan: "Add to my plan",
  addMonth: (month: string, amount: string) => `Add ${month[0].toUpperCase()}${month.slice(1)}'s ${amount}`,
  withdrawMoves: (amount: string, phraseCap: string, month: string) => `Taking out ${amount} now moves ${phraseCap} to about ${month}.`,
  welcomeBack: (phraseCap: string) => `Welcome back. ${phraseCap} is where you left it.`,
  welcomeBackCounted: (phraseCap: string, saved: string, target: string) => `Welcome back. ${phraseCap} is where you left it: ${saved} of ${target}.`,
} as const;

function money(value: number, currency: Currency, t?: Tr): string {
  return t ? formatAmount(value, currency, t.locale) : formatMoney(value, currency);
}

export const MILESTONES = Object.freeze([25, 50, 75, 100] as const);
export type Milestone = (typeof MILESTONES)[number];

/** The highest milestone the saved amount has reached (0 when none, or with no target). */
export function milestoneReached(saved: number, target: number | null): Milestone | 0 {
  if (target === null || !(target > 0) || !Number.isFinite(saved)) return 0;
  const pct = (saved / target) * 100;
  let reached: Milestone | 0 = 0;
  for (const m of MILESTONES) if (pct >= m) reached = m;
  return reached;
}

export interface MilestoneText {
  milestone: Milestone;
  line: string;
  /** A second, quieter line: what to think about next. */
  next: string | null;
}

function words(t?: Tr) {
  return t?.copy.moneyMove.track ?? TRACK_LINES;
}

/**
 * The line for a milestone. `phrase` is the goal mid-sentence ("Lisbon", "your trip") and
 * `phraseCap` the same at the start of a sentence. The queue reminder shows only when money sits
 * in the higher-yield part.
 */
export function milestoneText(input: {
  milestone: Milestone | 0;
  phrase: string;
  phraseCap: string;
  saved: number;
  target: number;
  monthsLeft: number | null;
  /** Whole months since the first deposit from this app; null when unknown. */
  monthsSaving: number | null;
  holdsHigher: boolean;
}, t?: Tr): MilestoneText | null {
  const { milestone, phrase, phraseCap, saved, target } = input;
  if (milestone === 0) return null;
  const w = words(t);
  const usd = (v: number) => money(Math.round(v * 100) / 100, "USD", t);
  const left = input.monthsLeft !== null && input.monthsLeft > 0 ? ` ${w.monthsLeft(w.months(input.monthsLeft))}` : "";
  switch (milestone) {
    case 25:
      return { milestone, line: w.quarter(usd(target * 0.25), usd(target), phrase), next: null };
    case 50:
      return { milestone, line: `${w.half(usd(target * 0.5), usd(target), phrase)}${left}`, next: null };
    case 75:
      return {
        milestone,
        line: w.threeQuarters(usd(Math.max(0, target - saved)), phrase),
        next: input.holdsHigher ? w.threeQuartersNext : null,
      };
    case 100: {
      const took = input.monthsSaving !== null && input.monthsSaving >= 1;
      return {
        milestone,
        line: took ? w.wholeIn(phraseCap, usd(target), w.months(input.monthsSaving as number)) : w.whole(phraseCap, usd(target)),
        next: input.holdsHigher ? w.wholeNextQueue : w.wholeNext,
      };
    }
  }
}

/** The fish celebrates half and the whole, the first time each is reached; a quarter and three quarters stay calm. */
export function milestoneCelebrates(milestone: Milestone | 0): boolean {
  return milestone === 50 || milestone === 100;
}

/** The id under which a milestone's first showing is kept in KobbyState.moments. */
export function milestoneMoment(milestone: Milestone | 0): string {
  return `milestone-${milestone}`;
}

// ---- months -------------------------------------------------------------------------------

/** "YYYY-MM" of a local date. */
export function monthKey(date: Date): string {
  return addMonths(date, 0);
}

/** "YYYY-MM" shifted by `n` months. Null for a value that is not a month. */
export function shiftMonth(month: string, n: number): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  return addMonths(new Date(Number(match[1]), Number(match[2]) - 1, 15), n);
}

/** "November" from "2026-11". */
export function monthName(month: string, t?: Tr): string {
  return monthLabel(month, t?.copy.dates).split(" ")[0];
}

/** Whole months from the first deposit's month to now; null when there was none. */
export function monthsSaving(firstDepositDay: string | null, now: Date): number | null {
  if (!firstDepositDay) return null;
  const gone = monthsLeft(monthKey(now), new Date(`${firstDepositDay.slice(0, 7)}-15T12:00:00`));
  return gone === null ? null : gone;
}

/** A landed deposit recorded as plain facts: the month it landed in, and the first day ever. */
export function recordDeposit(
  state: { depositMonths: readonly string[]; firstDepositDay: string | null },
  today: string,
): { depositMonths: string[]; firstDepositDay: string } {
  const month = today.slice(0, 7);
  return {
    depositMonths: state.depositMonths.includes(month) ? [...state.depositMonths] : [...state.depositMonths, month],
    firstDepositDay: state.firstDepositDay ?? today,
  };
}

/**
 * Last month, when it passed with no deposit from this app and the user has not answered the
 * note yet. Null before the first deposit, in the first deposit's own month and the one after
 * it started, once this month has a deposit, and once the note was answered.
 */
export function missedMonth(input: { now: Date; firstDepositDay: string | null; depositMonths: readonly string[]; missedAck: string | null }): string | null {
  if (!input.firstDepositDay) return null;
  const current = monthKey(input.now);
  const previous = addMonths(input.now, -1);
  if (input.firstDepositDay.slice(0, 7) >= previous) return null;
  if (input.depositMonths.includes(previous) || input.depositMonths.includes(current)) return null;
  if (input.missedAck === previous) return null;
  return previous;
}

export interface MissedMonthText {
  line: string;
  /** "Keep June 2027": nothing changes. Null when there is no date to keep. */
  keepLabel: string | null;
  /** "Move the date": the goal month moves to `movedGoalBy`. */
  moveLabel: string | null;
  movedGoalBy: string | null;
}

/**
 * The note for a month with no deposit. It states the fact, says the savings are still there,
 * and gives the two ways on: a larger monthly step that keeps the date, or the same step and a
 * date one month later. No blame, and nothing about a streak.
 */
export function missedMonthText(input: {
  month: string;
  phrase: string;
  saved: number;
  target: number | null;
  currency: Currency;
  goalBy: string | null;
  now: Date;
}, t?: Tr): MissedMonthText {
  const w = words(t);
  const dates = t?.copy.dates;
  const fact = w.missedFact(monthName(input.month, t));
  const plain: MissedMonthText = { line: fact, keepLabel: null, moveLabel: null, movedGoalBy: null };
  const months = monthsLeft(input.goalBy, input.now);
  if (input.goalBy === null || months === null || months < 1 || input.target === null) return plain;
  const catchUp = monthlyAmount(input.target, input.saved, months);
  const same = monthlyAmount(input.target, input.saved, months + 1);
  const moved = shiftMonth(input.goalBy, 1);
  if (catchUp === null || same === null || moved === null || catchUp <= same) return plain;
  const amount = (v: number) => money(v, input.currency, t);
  return {
    line: w.missedWays(fact, amount(catchUp), monthLabel(input.goalBy, dates), amount(same), input.phrase, monthLabel(moved, dates)),
    keepLabel: w.keepMonth(monthLabel(input.goalBy, dates)),
    moveLabel: w.moveDate,
    movedGoalBy: moved,
  };
}

// ---- deposits and withdrawals -------------------------------------------------------------

/**
 * "You started saving for Lisbon. $50 of $1,500 is saved in dollars." Takes the mid-sentence
 * phrase ("your school costs"), so a plural goal name never reads "has started".
 */
export function firstDepositLine(phrase: string, saved: number | null, target: number | null, t?: Tr): string {
  const w = words(t);
  if (saved === null || target === null || !(target > 0)) return w.started(phrase);
  return w.startedSaved(phrase, money(saved, "USD", t), money(target, "USD", t));
}

/** Under a landed vault deposit: "Done. $35.00 is in the steady part. You started saving for Lisbon." */
export function depositLandedLine(input: { usd: number; part: "steady" | "higher"; first: boolean; phrase: string }, t?: Tr): string {
  const w = words(t);
  const amount = t ? formatLocal(input.usd, "USD", t.locale, { decimals: 2 }) : `$${input.usd.toFixed(2)}`;
  return `${input.part === "steady" ? w.landedSteady(amount) : w.landedHigher(amount)}${input.first ? ` ${w.started(input.phrase)}` : ""}`;
}

/** "December is done. 17 months left to Lisbon." */
export function monthDoneLine(input: { now: Date; monthsLeft: number | null; phrase: string }, t?: Tr): string {
  const w = words(t);
  const done = w.monthDone(monthName(monthKey(input.now), t));
  return input.monthsLeft !== null && input.monthsLeft > 0 ? w.monthDoneLeft(done, w.months(input.monthsLeft), input.phrase) : done;
}

/** Track's button: "Add December's $84", or "Add to my plan" when there is no monthly step. */
export function addLabel(input: { now: Date; monthly: number | null; currency: Currency }, t?: Tr): string {
  const w = words(t);
  if (input.monthly === null || !(input.monthly > 0)) return w.addToPlan;
  return w.addMonth(monthName(monthKey(input.now), t), money(input.monthly, input.currency, t));
}

/**
 * "Taking out $200 now moves Lisbon to about September 2027." Null when it cannot be worked out,
 * or when the goal month would not move. Counts only what is put in, at the current monthly step.
 */
export function withdrawMoveLine(input: {
  amountUsd: number;
  saved: number;
  target: number | null;
  currency: Currency;
  goalBy: string | null;
  now: Date;
  phraseCap: string;
}, t?: Tr): string | null {
  if (input.currency !== "USD" || input.target === null || input.goalBy === null) return null;
  if (!Number.isFinite(input.amountUsd) || !(input.amountUsd > 0)) return null;
  const months = monthsLeft(input.goalBy, input.now);
  const monthly = monthlyAmount(input.target, input.saved, months);
  if (months === null || monthly === null || !(monthly > 0)) return null;
  const needed = monthsToGoal(input.target, Math.max(0, input.saved - input.amountUsd), monthly);
  if (needed === null || needed <= months) return null;
  return words(t).withdrawMoves(money(Math.round(input.amountUsd * 100) / 100, "USD", t), input.phraseCap, monthLabel(addMonths(input.now, needed), t?.copy.dates));
}

// ---- small moments ------------------------------------------------------------------------

/** Days away after which the Goal tab says "Welcome back". */
export const WELCOME_BACK_DAYS = 14;

/** "Welcome back. Lisbon is where you left it: $340 of $1,500." Null inside the gap. */
export function welcomeBackLine(input: { lastOpenDay: string | null; today: string; phraseCap: string; saved: number | null; target: number | null }, t?: Tr): string | null {
  if (!input.lastOpenDay) return null;
  const gap = Math.round((Date.parse(`${input.today}T00:00:00Z`) - Date.parse(`${input.lastOpenDay}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(gap) || gap < WELCOME_BACK_DAYS) return null;
  const w = words(t);
  return input.saved !== null && input.target !== null && input.target > 0
    ? w.welcomeBackCounted(input.phraseCap, money(input.saved, "USD", t), money(input.target, "USD", t))
    : w.welcomeBack(input.phraseCap);
}

export const MOMENT_COPY = {
  /** The first time a backtest is seen. The second sentence shows only when the chart marks a worst day. */
  backtestSeen: "This is your mix on real past days.",
  backtestWorst: "The worst day is on the chart too.",
} as const;

/** The ids kept in KobbyState.moments. */
export const MOMENTS = Object.freeze({
  backtestSeen: "backtest-seen",
  firstSignature: "first-signature",
  firstDeposit: "first-deposit",
} as const);

/** Track's own screen words (app/plan/track.tsx), in English; collected as en.moneyMove.trackScreen. */
export const TRACK_SCREEN_COPY = {
  commitmentEyebrow: "Your commitment",
  commitmentMissing: (phrase: string) => `Give ${phrase} an amount and a date. Then sign a short promise to yourself. It moves no money.`,
  editGoal: "Edit my goal",
  withdrawFrom: (vault: string) => `Withdraw from the ${vault} vault`,
  onlyNow: "Plunko prepares only what can come out now.",
  howMuch: "How much",
  inVault: (amount: string) => `About ${amount} is in the vault now.`,
  withdrawThis: "Withdraw this",
  withdrawAll: "Withdraw all",
  countedAfter: "Counted after you connect",
  notRead: "Not read yet",
  noneYet: "None yet",
  about: (amount: string) => `about ${amount}`,
  usdcAmount: (amount: string) => `${amount} USDC`,
  eyebrow: "Goal · progress",
  title: "Your progress",
  lastRead: (day: string, connect: string) => `Last read ${day}. ${connect}.`,
  maybePart: "You may already be part of the way. Connect your wallet and Plunko counts the dollars you hold.",
  readingWallet: "Reading your wallet…",
  readAt: (time: string) => `Read ${time}.`,
  nothingCounted: (time: string) => `Nothing counted yet, read ${time}. Your first deposit starts the count.`,
  otherCurrency: (currency: string) => `Your goal is in ${currency}. Plunko shows your dollars below and never converts them for you.`,
  counts: (list: string) => `Counts ${list}.`,
  and: " and ",
  /** What trackTotals counts, by the English it returns. */
  countedWhat: {
    usdc: "the USDC in your wallet",
    steady: "your Steakhouse vault savings",
    higher: "your higher-yield vault savings",
  },
  jitoNotCounted: "JitoSOL is shown below and not counted: its dollar value moves with SOL.",
  ok: "OK",
  partsEyebrow: "Your plan's parts",
  usdcNow: (amount: string) => `USDC in your wallet now: ${amount}.`,
  jitoPrice: "JitoSOL valued at CoinGecko's price, read on this phone.",
  priceRead: (time: string) => `price read ${time}`,
  higherOut: (amount: string) => `Higher-yield vault, no longer in your mix: ${amount}.`,
} as const;

/** trackTotals' English "counted" phrases in the screen's language; an unknown phrase stays as it is. */
export function countedPhrases(counted: readonly string[], t?: Tr): string[] {
  if (!t) return [...counted];
  const english = TRACK_SCREEN_COPY.countedWhat;
  const local = t.copy.moneyMove.trackScreen.countedWhat;
  return counted.map((phrase) => {
    const key = (Object.keys(english) as (keyof typeof english)[]).find((k) => english[k] === phrase);
    return key ? local[key] : phrase;
  });
}
