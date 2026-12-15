// Taking money out of a goal (R1-e, Figma "7 · Take the money out"): the before-the-date card, the
// amount the saver asks for, the "back in your wallet" line, and the once-per-goal "You kept your
// date." screen. Pure: the screens read the wallet and the vaults, these only decide what to say.
import { formatMoney, monthLabel, monthsLeft } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatAmount } from "./i18n/format";
import { monthKey } from "./track-copy";
import type { VaultPart } from "./vault";
import { PLUNKO_EARNINGS_FEE_PCT, earningsFee, type EarningsRecord } from "./earnings-fee";

/** Where the money comes back to, under the amount. */
export const TAKE_OUT_COMES_BACK = "Your wallet, as USDC";

/**
 * Taking money out carries no penalty, only Plunko's fee on earnings (founder, 13 Dec 2026), and
 * the phone shows that fee and the exact amount the simulation says will arrive before the wallet
 * signs. We do not promise more than that.
 */
export const NO_PENALTY_LINE = `There is no penalty; Plunko keeps ${PLUNKO_EARNINGS_FEE_PCT}% of what it earned. You see the exact amount before you sign.`;

/** The wallet line under "Take it out": what Plunko charges when money comes out of the savings. */
export const TAKE_OUT_WALLET_LINE = `Your wallet signs. Plunko never holds your money. Saving is free; Plunko keeps ${PLUNKO_EARNINGS_FEE_PCT}% of earnings when you withdraw.`;

/** Take money out (7a), It's in your wallet (7b) and You kept your date (7c), in English; collected as en.moneyMove.takeOut. */
export const TAKE_OUT_COPY = {
  comesBack: TAKE_OUT_COMES_BACK,
  noPenalty: NO_PENALTY_LINE,
  walletLine: TAKE_OUT_WALLET_LINE,
  keepsEarned: `What it earned so far stays yours, less Plunko's ${PLUNKO_EARNINGS_FEE_PCT}%`,
  stopsEarning: "It stops earning",
  queueBullet: "It can wait in line to come out; Plunko can't say for how long",
  heading: (month: string) => `Your date is ${month}. If you take it out now:`,
  nothingIn: "Nothing is in this savings fund to take out.",
  tooMuch: (held: string) => `About ${held} is in this savings fund. Type that or less.`,
  arrives: (amount: string) => `You get about ${amount} USDC`,
  back: (amount: string) => `${amount} is back in your wallet, as USDC.`,
  backPlain: "Your money is back in your wallet, as USDC.",
  options: {
    keep: { title: "Keep it as dollars", line: "It stays in your wallet. Send it anywhere, any time.", tag: "No fee" },
    send: { title: "Send it", line: "To another Solana wallet, in USDC or SOL." },
    goal: { title: "Start a new goal", line: "Set a new date and amount. Your wallet stays the same." },
  },
  reachedLine: (amount: string, goal: string) => `${amount} for ${goal}. Still in dollars, and still yours.`,
  reachedLineBy: (amount: string, goal: string, month: string) => `${amount} for ${goal}, saved by ${month}. Still in dollars, and still yours.`,
  saved: "Saved",
  earned: "Earned",
  monthsKept: "Months kept",
  monthsOf: (kept: number, total: number) => `${kept} of ${total}`,
  /** The screens. */
  title: "Take money out",
  connectFirst: "Connect your wallet first. Plunko reads your savings funds from there.",
  connectButton: "Connect wallet",
  readingVaults: "Reading your savings…",
  nothingInVaults: "Nothing is in your savings funds right now. What is in your wallet is already yours to send.",
  sendMoney: "Send money",
  fromWhich: "From which part?",
  allOfIt: "All of it",
  partOfIt: "Part of it",
  howMuch: "How much?",
  inVaultNow: (amount: string, vault: string) => `About ${amount} is in ${vault} now.`,
  onlyNow: "Plunko prepares only what can come out now.",
  comesBackTo: "Comes back to",
  exactBefore: "The exact amount shows before you sign.",
  takeItOut: "Take it out",
  doneTitle: "It's in your wallet",
  continue: "Continue",
  reachedTitle: "You kept your date.",
  yourGoal: "Your goal",
  nextGoal: "Start the next goal",
  keepSaving: "Keep saving",
} as const;

function usd(amount: number, t?: Tr): string {
  return t ? formatAmount(amount, "USD", t.locale) : formatMoney(amount, "USD");
}

export type BeforeDateCard = { heading: string; bullets: string[]; queue: boolean };

/**
 * The card before the goal date: what taking it out now means. Null on or after the goal's month,
 * and for a goal with no date. The higher-yield vault can make a withdrawal wait in a queue, so its
 * card says that instead of the no-penalty line; the screen adds the live queue sentence in amber.
 */
export function beforeDateCard(input: { goalBy: string | null; now: Date; part: VaultPart }, t?: Tr): BeforeDateCard | null {
  const { goalBy, now, part } = input;
  if (!goalBy || !/^\d{4}-\d{2}$/.test(goalBy)) return null;
  if (monthKey(now) >= goalBy) return null;
  const words = t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY;
  const bullets: string[] = [words.keepsEarned, words.stopsEarning];
  const queue = part === "higher";
  bullets.push(queue ? words.queueBullet : words.noPenalty);
  return { heading: words.heading(monthLabel(goalBy, t?.copy.dates)), bullets, queue };
}

export type TakeOutChoice = "all" | "part";

export type TakeOutAsk = { ok: true; all: true; usd: number } | { ok: true; all: false; usd: number } | { ok: false; problem: string | null };

/**
 * What the saver asks for. "All of it" takes the whole vault (no dust left behind); "Part of it"
 * takes the typed dollars, refused above what the vault holds. `problem` is null while nothing
 * has been typed yet, so the screen shows no error before the saver starts.
 */
export function takeOutAsk(input: { choice: TakeOutChoice; typed: number; heldUsd: number | null }, t?: Tr): TakeOutAsk {
  const { choice, typed, heldUsd } = input;
  const words = t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY;
  if (heldUsd === null || !(heldUsd > 0)) return { ok: false, problem: words.nothingIn };
  if (choice === "all") return { ok: true, all: true, usd: Math.floor(heldUsd * 100) / 100 };
  if (!Number.isFinite(typed) || typed <= 0) return { ok: false, problem: null };
  if (typed > heldUsd + 0.005) return { ok: false, problem: words.tooMuch(usd(heldUsd, t)) };
  // A part within a cent of everything is everything: it leaves no dust.
  if (heldUsd - typed < 0.01) return { ok: true, all: true, usd: Math.floor(heldUsd * 100) / 100 };
  return { ok: true, all: false, usd: Math.round(typed * 100) / 100 };
}

/** Dollars as USDC base units, rounded down; 0 for anything unreadable. */
function atomicOf(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) return 0n;
  return BigInt(Math.floor(Math.round(usd * 1e8) / 100));
}

/**
 * The first estimate on Take money out: what comes back after Plunko's earnings fee, by the same
 * rule the server charges and the review prints (shared/earnings-fee.ts). The vault's value stands
 * in for the position; the review then shows the simulated figure. A record that is not read yet
 * or unreadable is no fee, as the server's own fallback is.
 */
export function takeOutEstimate(input: { askedUsd: number; heldUsd: number; record: EarningsRecord | null }): { feeUsd: number; arrivesUsd: number } {
  const withdrawnAtomic = atomicOf(input.askedUsd);
  const { feeAtomic } = earningsFee({ withdrawnAtomic, positionAtomic: atomicOf(input.heldUsd), record: input.record });
  const arrives = withdrawnAtomic > feeAtomic ? withdrawnAtomic - feeAtomic : 0n;
  return { feeUsd: Number(feeAtomic) / 1e6, arrivesUsd: Number(arrives) / 1e6 };
}

/** "You get about $298.50 USDC". The exact figure comes from the simulation, shown in the review. */
export function arrivesLine(amountUsd: number, t?: Tr): string {
  return (t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY).arrives(usd(amountUsd, t));
}

/** 7b's headline: "$301.12 is back in your wallet, as USDC." */
export function backInWalletLine(amountUsd: number | null, t?: Tr): string {
  const words = t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY;
  return amountUsd !== null && amountUsd > 0 ? words.back(usd(amountUsd, t)) : words.backPlain;
}

/** 7b's three ways on. No cash-out route is offered until one is wired and confirmed. */
export const AFTER_TAKE_OUT_OPTIONS = Object.freeze([
  { id: "keep", ...TAKE_OUT_COPY.options.keep },
  { id: "send", ...TAKE_OUT_COPY.options.send, tag: null },
  { id: "goal", ...TAKE_OUT_COPY.options.goal, tag: null },
] as const);

export type AfterTakeOutId = (typeof AFTER_TAKE_OUT_OPTIONS)[number]["id"];

/** The three ways on, in the screen's language. */
export function afterTakeOutOptions(t?: Tr): { id: AfterTakeOutId; title: string; line: string; tag: string | null }[] {
  if (!t) return AFTER_TAKE_OUT_OPTIONS.map((o) => ({ ...o }));
  const o = t.copy.moneyMove.takeOut.options;
  return [
    { id: "keep", title: o.keep.title, line: o.keep.line, tag: o.keep.tag },
    { id: "send", title: o.send.title, line: o.send.line, tag: null },
    { id: "goal", title: o.goal.title, line: o.goal.line, tag: null },
  ];
}

/** One goal, one celebration: the key changes when the goal, its amount or its date changes. */
export function goalReachedKey(input: { goal: string | null; goalName: string | null; target: number | null; goalBy: string | null }): string | null {
  const { goal, goalName, target, goalBy } = input;
  if (!goal || target === null || !(target > 0)) return null;
  return [goal, goalName ?? "", target, goalBy ?? ""].join("|");
}

/** True once saved reaches the target in dollars, if this goal has not been celebrated yet. */
export function goalReachedDue(input: { savedUsd: number | null; targetUsd: number | null; currency: string; key: string | null; seenKey: string | null }): boolean {
  const { savedUsd, targetUsd, currency, key, seenKey } = input;
  if (currency !== "USD" || key === null || key === seenKey) return false;
  if (savedUsd === null || targetUsd === null || !(targetUsd > 0)) return false;
  return savedUsd + 0.005 >= targetUsd;
}

/** "Bs 6,000 for School costs, saved by February 2027. Still in dollars, and still yours." */
export function goalReachedLine(input: { amountLabel: string; goalTitle: string; goalBy: string | null }, t?: Tr): string {
  const words = t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY;
  return input.goalBy
    ? words.reachedLineBy(input.amountLabel, input.goalTitle, monthLabel(input.goalBy, t?.copy.dates))
    : words.reachedLine(input.amountLabel, input.goalTitle);
}

/**
 * 7c's rows. Earned is what the wallet and vaults hold above what went in through Plunko; it shows
 * only when both are known and positive. Months kept counts the months with a deposit, of the months
 * from the first deposit to the goal's month.
 */
export function goalReachedRows(input: {
  savedUsd: number;
  putInUsd: number | null;
  depositMonths: readonly string[];
  firstDepositDay: string | null;
  goalBy: string | null;
}, t?: Tr): { label: string; value: string }[] {
  const words = t?.copy.moneyMove.takeOut ?? TAKE_OUT_COPY;
  const rows = [{ label: words.saved, value: usd(input.savedUsd, t) }];
  if (input.putInUsd !== null && input.savedUsd - input.putInUsd >= 0.01) {
    rows.push({ label: words.earned, value: usd(input.savedUsd - input.putInUsd, t) });
  }
  if (input.firstDepositDay && input.goalBy) {
    const span = monthsLeft(input.goalBy, new Date(`${input.firstDepositDay.slice(0, 7)}-15T12:00:00`));
    const total = span === null ? null : span + 1;
    if (total !== null && total > 0) rows.push({ label: words.monthsKept, value: words.monthsOf(Math.min(input.depositMonths.length, total), total) });
  }
  return rows;
}

/**
 * Whether Home offers "Take it out": a goal, and anything counted as saved or ever put in. It does
 * not wait for the monthly step. A saver whose only deposit is the "$1 to try" still has a dollar
 * in the vault and must be able to take it out (seen on a Seeker, 15 Dec 2026: the button was
 * hidden for exactly that saver).
 */
export function homeShowsTakeOut(input: { hasGoal: boolean; savedUsd: number | null; receipts: number }): boolean {
  return input.hasGoal && ((input.savedUsd ?? 0) > 0 || input.receipts > 0);
}

export const TAKE_OUT_ROUTES = { takeOut: "/take-out", done: "/take-out-done", reached: "/goal-reached" } as const;
