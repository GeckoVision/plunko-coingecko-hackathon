// Goal-based saving, pure. The saving options here are shown in a fixed order: nothing here ranks
// or reorders them, and nothing a user answers changes which exist (Plunko's suggestion lives in
// shared/best-fit.ts).
// Goal arithmetic assumes no return at all: rates change every day, so a projection would be
// a forecast. Practice replays pretend money over real past windows and says which window.
import { SOL_USDC_SERIES } from "./kobby";
import { peakLentOut, type JitoDay, type KaminoDay, type SavingRates } from "./saving-rates";

// ---- the goal -----------------------------------------------------------------------------

export type GoalKind = "school" | "yearend" | "housing" | "reserve" | "trip" | "phone" | "own";
export type Currency = "BRL" | "USD" | "EUR";
export type GoalPicture = "plane" | "phone" | "home" | "study" | "gift" | "bike" | "heart" | "music" | "shield";

/**
 * The goals the chips offer, dated ones first (control story, 10 Dec 2026): school costs, the
 * December costs (gifts, the holidays) saved month by month, a housing deposit, an emergency reserve. The
 * trip stays; "A phone" left the chips but stays a valid goal (GOAL_KIND_IDS), so a goal saved
 * before keeps its kind.
 */
export const GOAL_KINDS: readonly { id: GoalKind; label: string; picture: GoalPicture }[] = Object.freeze([
  { id: "school", label: "School costs", picture: "study" },
  { id: "yearend", label: "Year-end costs", picture: "gift" },
  { id: "housing", label: "Housing deposit", picture: "home" },
  { id: "reserve", label: "A reserve", picture: "shield" },
  { id: "trip", label: "A trip", picture: "plane" },
  { id: "own", label: "My own", picture: "heart" },
]);

/** Every goal kind a stored goal may hold: the chips plus the ones that left them. */
export const GOAL_KIND_IDS: readonly GoalKind[] = Object.freeze([...GOAL_KINDS.map((k) => k.id), "phone" as const]);

/** A goal kind's chip label, including the kinds that left the chips. */
export function goalKindLabel(kind: GoalKind | null): string | null {
  if (kind === "phone") return "A phone";
  return GOAL_KINDS.find((k) => k.id === kind)?.label ?? null;
}

/** Each goal kind mid-sentence, when the goal has no name of its own; `own` is the plain "your goal". */
export const GOAL_PHRASE: Readonly<Record<GoalKind, string>> = Object.freeze({
  school: "your school costs",
  yearend: "your year-end costs",
  housing: "your housing deposit",
  reserve: "your reserve",
  trip: "your trip",
  phone: "your phone",
  own: "your goal",
});

/**
 * The goal as it reads mid-sentence: the user's own name for it, else "your trip" / "your phone"
 * / "your reserve" / "your goal". Never the chip label ("A trip"), which is capitalised for a button.
 * `phrases` is the screen's language (useCopy().goalPhrase); English when left out.
 */
export function goalPhrase(goal: GoalKind | null, goalName: string | null | undefined, phrases: Readonly<Record<GoalKind, string>> = GOAL_PHRASE): string {
  const name = goalName?.trim();
  if (name) return name;
  return phrases[goal ?? "own"] ?? phrases.own;
}

/** The same phrase at the start of a sentence or a title: "Lisbon", "Your trip". */
export function goalPhraseCap(goal: GoalKind | null, goalName: string | null | undefined, phrases: Readonly<Record<GoalKind, string>> = GOAL_PHRASE): string {
  const phrase = goalPhrase(goal, goalName, phrases);
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

export const GOAL_PICTURES: readonly GoalPicture[] = Object.freeze([
  "plane",
  "phone",
  "home",
  "study",
  "gift",
  "bike",
  "heart",
  "music",
  "shield",
]);

export const CURRENCIES: readonly { id: Currency; label: string; symbol: string }[] = Object.freeze([
  { id: "BRL", label: "Reais", symbol: "R$" },
  { id: "USD", label: "Dollars", symbol: "$" },
  { id: "EUR", label: "Euros", symbol: "€" },
]);

/**
 * Every currency Plunko may show NEXT TO a dollar amount (founder, 11 Dec 2026: the onboarding's
 * country step). A goal is still kept in one of CURRENCIES; these are display only, converted at a
 * dated CoinGecko rate when one exists, else left out with a line that says so.
 */
export type LocalCurrency = Currency | "BOB" | "PYG" | "ARS";

export const LOCAL_CURRENCIES: readonly { id: LocalCurrency; label: string; symbol: string }[] = Object.freeze([
  ...CURRENCIES,
  { id: "BOB", label: "Bolivianos", symbol: "Bs" },
  { id: "PYG", label: "Guaraníes", symbol: "₲" },
  { id: "ARS", label: "Argentine pesos", symbol: "AR$" },
]);

const MINUS = "−";

/** An amount in the goal's own currency. Plunko has no dated exchange rate, so it never converts. */
export function formatMoney(amount: number | null | undefined, currency: Currency): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "Can't tell";
  const symbol = CURRENCIES.find((c) => c.id === currency)?.symbol ?? "";
  const whole = Math.abs(amount) % 1 === 0;
  const body = Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
  return `${amount < 0 ? MINUS : ""}${symbol}${body}`;
}

function parseMonth(value: string | null): { y: number; m: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return { y: Number(match[1]), m };
}

/** "YYYY-MM", `n` months after the local month of `from`. */
export function addMonths(from: Date, n: number): string {
  const index = from.getFullYear() * 12 + from.getMonth() + n;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Whole months from this month to the goal month; 0 once it has arrived or passed. */
export function monthsLeft(goalBy: string | null, now: Date): number | null {
  const by = parseMonth(goalBy);
  if (!by) return null;
  const diff = by.y * 12 + (by.m - 1) - (now.getFullYear() * 12 + now.getMonth());
  return Math.max(0, diff);
}

/** "March 2027" ("março de 2027", "marzo de 2027" with the screen's DateWords), or "No date yet". */
export function monthLabel(goalBy: string | null, dates: DateWords = DATE_WORDS): string {
  const by = parseMonth(goalBy);
  if (!by) return dates.noDate;
  return dates.monthYear(dates.months[by.m - 1] ?? String(by.m), by.y);
}

/** What is left, split into equal months and rounded up to a whole unit. At 0% return. */
export function monthlyAmount(target: number | null, saved: number, months: number | null): number | null {
  if (target === null || months === null || months <= 0) return null;
  const left = Math.max(0, target - saved);
  return Math.ceil(left / months);
}

/** Months a fixed monthly amount needs to reach the target. At 0% return. */
export function monthsToGoal(target: number | null, saved: number, monthly: number): number | null {
  if (target === null) return null;
  const left = Math.max(0, target - saved);
  if (left === 0) return 0;
  if (!(monthly > 0)) return null;
  return Math.ceil(left / monthly);
}

// ---- where money can wait -----------------------------------------------------------------

export type SavingOptionId = "keep" | "lend" | "sol" | "pools";

export interface SavingOption {
  id: SavingOptionId;
  title: string;
  /** The plain risk words shown under the title. Never a rank. */
  riskWords: string;
  whoPays: string;
  howLose: string;
  takeOut: string;
  attribution: readonly string[];
}

/**
 * The fixed order. Screens render this array as it is: never sorted by rate, never with one
 * card styled differently, never reordered by onboarding answers.
 */
export const SAVING_OPTIONS: readonly SavingOption[] = Object.freeze([
  {
    id: "keep",
    title: "Keep it",
    riskWords: "Earns nothing",
    whoPays: "Nobody. It earns 0%.",
    howLose: "It does not grow, so rising prices slowly make it buy less.",
    takeOut: "Yes, any time.",
    attribution: [],
  },
  {
    id: "lend",
    title: "Lend your dollars",
    riskWords: "Lower risk, earns less",
    whoPays: "People who borrow dollars pay interest. The lending app keeps a share of it.",
    howLose: "A hack, loans that are never paid back, or USDC losing its link to the dollar.",
    takeOut: "Usually, up to what is not lent out. Withdrawals can pause when almost everything is lent out.",
    attribution: ["Data provided by Kamino", "Powered by Jupiter"],
  },
  {
    id: "sol",
    title: "Grow with SOL",
    riskWords: "Riskier, could earn more",
    whoPays: "Solana pays new SOL to people who stake it to help run the network, plus extra fees from traders.",
    howLose: "Its dollar value follows SOL's price, which can fall a lot. The yield is paid in SOL, not dollars.",
    takeOut: "You can swap it back any time at that day's price, which may be lower. Unstaking directly takes about 2 days.",
    attribution: ["Data provided by Jito"],
  },
  {
    id: "pools",
    title: "Pools",
    riskWords: "For learners",
    whoPays: "People who swap coins pay a small fee to the pool.",
    howLose: "The two coins' prices move apart, fees can be too small to matter, and one coin can be a fake.",
    takeOut: "Usually, but you get back a mix of both coins at that day's prices.",
    attribution: [],
  },
] as SavingOption[]);

export function savingOption(id: string | null | undefined): SavingOption | null {
  return SAVING_OPTIONS.find((o) => o.id === id) ?? null;
}

export const PRACTICE_DISCLAIMER = "Pretend money. Real past rates and prices. Past numbers are not a promise.";

/** "3.0%". Plunko shows one decimal for rates; null stays "Can't tell". */
export function pctText(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  return `${value.toFixed(digits)}%`;
}

/** Today's lending rate as a range across the two venues, e.g. "3.0% to 3.3%". */
export function lendTodayRange(rates: SavingRates): string {
  const known = [rates.kamino.interestApyPct, rates.jupiter.totalApyPct].filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  if (known.length === 0) return "Can't tell";
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  return lo.toFixed(1) === hi.toFixed(1) ? `about ${pctText(lo)}` : `${pctText(lo)} to ${pctText(hi)}`;
}

/** The dated "withdrawals can pause" fact, read from the series itself. */
export function pauseFact(days: KaminoDay[]): string | null {
  const peak = peakLentOut(days);
  if (!peak || peak.lentOutPct === null) return null;
  const rate = peak.supplyApyPct === null ? "" : ` and the rate jumped to ${Math.round(peak.supplyApyPct)}%`;
  return `On ${dayLabel(peak.day, true)}, ${Math.round(peak.lentOutPct)}% of Kamino's USDC was lent out${rate}. That is when taking money out is hardest.`;
}

export interface OptionSource {
  label: string;
  url: string;
  /** ISO time the number was read. */
  at: string;
}

export interface OptionToday {
  /** Today's rate as words: a range or "variable", never a promise. */
  rate: string;
  /** Interest versus rewards, or what the rate is paid in. null when it does not apply. */
  split: string | null;
  sources: OptionSource[];
}

/** The line each card shows under its title, built only from the rates it is given. */
export function optionToday(id: SavingOptionId, rates: SavingRates): OptionToday {
  if (id === "keep") return { rate: "0%", split: null, sources: [] };
  if (id === "pools") return { rate: "Changes with every trade", split: null, sources: [] };
  if (id === "lend") {
    const k = rates.kamino;
    const j = rates.jupiter;
    const range = lendTodayRange(rates);
    const kRewards = k.rewardsAsOf ? ` (rewards as of ${dayLabel(k.rewardsAsOf)})` : "";
    return {
      rate: range === "Can't tell" ? range : `${range} a year`,
      split: `Kamino ${pctText(k.interestApyPct)} interest + ${pctText(k.rewardsApyPct)} rewards${kRewards}. Jupiter Lend ${pctText(j.interestApyPct)} interest + ${pctText(j.rewardsApyPct)} rewards.`,
      sources: [
        { label: "Data provided by Kamino", url: k.sourceUrl, at: k.fetchedAt },
        { label: "Powered by Jupiter", url: j.sourceUrl, at: j.fetchedAt },
      ],
    };
  }
  const apy = rates.jito.apyPct;
  return {
    rate: apy === null ? "Can't tell" : `about ${pctText(apy)} a year, paid in SOL`,
    split: "All of it is staking rewards, paid in SOL. Its dollar value moves with SOL's price.",
    sources: [{ label: "Data provided by Jito", url: rates.jito.sourceUrl, at: rates.jito.fetchedAt }],
  };
}

/** "6 Dec 2026, 07:52 UTC" from an ISO time. */
export function stampLabel(iso: string | null | undefined, dates: DateWords = DATE_WORDS): string {
  if (!iso) return dates.timeUnknown;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return match ? `${dayLabel(match[1], true, dates)}, ${match[2]}:${match[3]} UTC` : dates.timeUnknown;
}

// ---- dates --------------------------------------------------------------------------------

/**
 * Month names and how a date is put together, per language. English is the source here; the
 * catalog collects it (en.dates) and every other language writes its own (pt-BR.ts, es.ts), so no
 * screen hand-writes a month name or asks the engine's Intl for one (Hermes and browsers differ).
 */
export interface DateWords {
  /** January to December. */
  months: readonly string[];
  /** Jan to Dec. */
  monthsShort: readonly string[];
  monthYear: (month: string, year: number) => string;
  dayMonth: (day: number, month: string) => string;
  dayMonthYear: (day: number, month: string, year: number) => string;
  noDate: string;
  unknownDay: string;
  timeUnknown: string;
}

export const DATE_WORDS: DateWords = Object.freeze({
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  monthsShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  monthYear: (month: string, year: number) => `${month} ${year}`,
  dayMonth: (day: number, month: string) => `${day} ${month}`,
  dayMonthYear: (day: number, month: string, year: number) => `${day} ${month} ${year}`,
  noDate: "No date yet",
  unknownDay: "an unknown day",
  timeUnknown: "time unknown",
});

/** "7 Sep" or "7 Sep 2026" from a YYYY-MM-DD day ("7 de set. de 2026" style with the screen's DateWords). */
export function dayLabel(day: string, withYear = false, dates: DateWords = DATE_WORDS): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return dates.unknownDay;
  const month = dates.monthsShort[Number(match[2]) - 1] ?? "?";
  return withYear ? dates.dayMonthYear(Number(match[3]), month, Number(match[1])) : dates.dayMonth(Number(match[3]), month);
}

export interface Window {
  start: string;
  end: string;
  days: number;
}

/** "last 90 days (7 Sep to 5 Dec 2026)": the real length and dates, never a rounder period. */
export function windowLabel(w: Window): string {
  const sameYear = w.start.slice(0, 4) === w.end.slice(0, 4);
  return `last ${w.days} days (${dayLabel(w.start, !sameYear)} to ${dayLabel(w.end, true)})`;
}

function windowOf(days: string[]): Window {
  return { start: days[0] ?? "", end: days[days.length - 1] ?? "", days: days.length };
}

// ---- practice replays ---------------------------------------------------------------------

/** One day's growth factor at a yearly rate in percent, compounded daily. */
function dailyFactor(apyPct: number): number {
  return (1 + apyPct / 100) ** (1 / 365);
}

export interface ReplayPoint {
  day: string;
  value: number;
}

export interface LendingReplay {
  window: Window;
  path: (ReplayPoint & { rateApyPct: number | null; lentOutPct: number | null })[];
  end: number;
  earned: number;
  /** The day the largest share was lent out. */
  worst: { day: string; lentOutPct: number | null; rateApyPct: number | null; index: number } | null;
  /** Days with no rate: no growth is added for them, and the screen says how many. */
  unknownDays: number;
}

/** Pretend dollars lent from the first day of the series, growing at each day's real rate. */
export function replayLending(amount: number, days: KaminoDay[]): LendingReplay {
  const path: LendingReplay["path"] = [];
  let value = amount;
  let unknownDays = 0;
  days.forEach((d, i) => {
    path.push({ day: d.day, value, rateApyPct: d.supplyApyPct, lentOutPct: d.lentOutPct });
    if (i === days.length - 1) return;
    if (d.supplyApyPct === null) unknownDays += 1;
    else value *= dailyFactor(d.supplyApyPct);
  });
  const peak = peakLentOut(days);
  const end = path.length ? path[path.length - 1].value : amount;
  return {
    window: windowOf(days.map((d) => d.day)),
    path,
    end,
    earned: end - amount,
    worst: peak
      ? { day: peak.day, lentOutPct: peak.lentOutPct, rateApyPct: peak.supplyApyPct, index: days.indexOf(peak) }
      : null,
    unknownDays,
  };
}

export interface SolClose {
  day: string;
  closeUsd: number;
}

export interface SolReplay {
  window: Window;
  path: (ReplayPoint & { sol: number; priceUsd: number })[];
  end: number;
  earned: number;
  /** The lowest value, and how far below the starting amount it was. */
  worst: { day: string; value: number; fallPct: number; index: number } | null;
  unknownDays: number;
}

/**
 * Pretend dollars turned into SOL at the first close, earning staking SOL each day at that
 * day's real JitoSOL rate, valued at each real close. Approximates staked SOL as SOL × yield;
 * it ignores swap costs and the stake-pool exchange rate.
 */
export function replayStakedSol(amount: number, closes: SolClose[], apy: JitoDay[]): SolReplay {
  const apyByDay = new Map(apy.map((a) => [a.day, a.apyPct]));
  const path: SolReplay["path"] = [];
  let unknownDays = 0;
  let sol = closes.length && closes[0].closeUsd > 0 ? amount / closes[0].closeUsd : 0;
  closes.forEach((c, i) => {
    if (i > 0) {
      const rate = apyByDay.get(closes[i - 1].day) ?? null;
      if (rate === null) unknownDays += 1;
      else sol *= dailyFactor(rate);
    }
    path.push({ day: c.day, sol, priceUsd: c.closeUsd, value: sol * c.closeUsd });
  });
  let worst: SolReplay["worst"] = null;
  path.forEach((p, index) => {
    if (p.value < amount && (!worst || p.value < worst.value)) {
      worst = { day: p.day, value: p.value, fallPct: (1 - p.value / amount) * 100, index };
    }
  });
  const end = path.length ? path[path.length - 1].value : amount;
  return { window: windowOf(closes.map((c) => c.day)), path, end, earned: end - amount, worst, unknownDays };
}

export function replayKeep(amount: number, days: string[]): { window: Window; path: ReplayPoint[]; end: number; earned: number } {
  return { window: windowOf(days), path: days.map((day) => ({ day, value: amount })), end: amount, earned: 0 };
}

/**
 * Practice-mode "this month": what the last 30 days of real lending rates would have added to
 * pretend savings. Returns the share in percent and the amount in the same units as `saved`.
 */
export function lendingMonthGain(
  saved: number,
  days: KaminoDay[],
): { pct: number; amount: number; days: number; start: string; end: string } | null {
  const known = days.filter((d) => d.supplyApyPct !== null);
  if (known.length === 0) return null;
  const last = known.slice(-30);
  const factor = last.reduce((f, d) => f * dailyFactor(d.supplyApyPct as number), 1);
  return {
    pct: (factor - 1) * 100,
    amount: Math.max(0, saved) * (factor - 1),
    days: last.length,
    start: last[0].day,
    end: last[last.length - 1].day,
  };
}

// ---- real SOL closes ----------------------------------------------------------------------

/** Daily SOL closes in USD from the bundled dataset (GeckoTerminal on-chain data, SOL/USDC pool). */
export const SOL_CLOSES: SolClose[] = SOL_USDC_SERIES.candles
  .filter((c) => c.close !== null && c.close > 0)
  .map((c) => ({ day: c.day, closeUsd: c.close as number }));

export const SOL_CLOSES_SOURCE = {
  label: "GeckoTerminal on-chain daily closes (SOL/USDC pool), bundled by Plunko",
  /** The endpoint as the dataset records it. */
  endpoint: SOL_USDC_SERIES.sources.close_usd?.source ?? null,
  fetchedAt: SOL_USDC_SERIES.sources.close_usd?.fetched_at ?? SOL_USDC_SERIES.builtAt,
  pool: SOL_USDC_SERIES.poolName,
};

// ---- lookalikes seen in our own read ------------------------------------------------------

/**
 * A token calling itself USDC, seen in a Meteora DAMM v2 pool list ("USDC-USDT") read on
 * 6 Dec 2026. Its real name is "UpSide Down Cat". Kept here so the Check step can show it.
 */
export const SEEN_FAKE_USDC = {
  mint: "6We2unR6HXgEdHFvb4d29XUr77sZzXk8paQaZxU9pump",
  symbol: "USDC",
  realName: "UpSide Down Cat",
  pool: "9RVdpPD2nF1ora3oHMW6xvGqtzrmnHMLtKp3RGrB6yw4",
  source: "Meteora DAMM v2 pool list, search USDC-USDT",
  fetchedAt: "2026-12-06T07:52:48Z",
} as const;
