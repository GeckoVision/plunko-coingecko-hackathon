// The path (Plunko, 9 Dec 2026 evening): Goal -> Profile -> Sign, with Track as the Goal tab's
// progress view. Pure rules the path screens share, so each can be tested without React: which
// card leads, the backtest request built from a split, the start-date rule, each part's verdict and
// plain-English checks, the "instant now" line, and how a first deposit splits across parts.
import { creditsFromUrls, dataCreditLine, type DataSourceId } from "./attribution";
import type { BacktestInput, BacktestResult } from "./backtest";
import { CDI_LAST_12M, bestFit, cdbNetPct, planPart, riskiestPartId, type FitInput, type PlanPart, type PlanPartId, type Split } from "./best-fit";
import { DATE_WORDS, addMonths, dayLabel, formatMoney, monthlyAmount, monthsLeft, stampLabel, type Currency, type GoalKind, type OptionSource } from "./goals";
import { hasDeposit, trialOnly, vaultHolds, type LastReading, type Receipt } from "./memory";
import { MONEY_ROUTES } from "./money";
import { TOKEN_ACCOUNT_RENT_LAMPORTS, VAULT_TOTAL_DEFAULT_USD } from "./trade";
import type { Verdict } from "./trust-copy";
import { PROFILES, PROFILE_IDS, chosenProfile, profileSplit, type ChosenProfile, type ProfileId } from "./profiles";
import { HIGHER_LOW_READING, INSTANT_SCARCE_PCT, QUEUE_WAITS, SHARE_ACCOUNT_RENT_LAMPORTS, type VaultInstant, type VaultRates } from "./vault";
import { formatAmount, formatMoney as formatLocal, formatNumber, formatPercent } from "./i18n/format";
import type { Tr } from "./i18n/catalog";

/**
 * The path's routes. /plan is the profile screen. Backtest and Check became the profile detail
 * (/profile/[id]); their old routes still open and redirect to /plan, so old links do not break.
 */
export const PLAN_ROUTES = {
  plan: "/plan",
  sign: "/plan/sign",
  track: "/plan/track",
} as const;

/** The routes that only redirect now: kept so a shared or bookmarked link still lands somewhere. */
export const REDIRECTED_ROUTES = Object.freeze(["/plan/backtest", "/plan/check"] as const);

/** A basket's page (one plan part). */
export function basketHref(id: PlanPartId | "cdb"): string {
  return `/basket/${id}`;
}

/** A profile's detail page. */
export function profileHref(id: ProfileId): string {
  return `/profile/${id}`;
}

/**
 * The stages the user sees, in order (founder, 9 Dec 2026 evening: 3 steps). The quickstart is the
 * Goal; Connect is a card on Sign, not a stage of its own; Track is the Goal tab's progress view.
 * PathStep counts from this list, so "Step 2 of 3 · Plan" can never disagree with the path.
 */
export const PATH_STAGES = Object.freeze(["Goal", "Plan", "Sign"] as const);
export type PathStage = (typeof PATH_STAGES)[number];

/** "Step 2 of 3 · Plan" ("Etapa 2 de 3 · Plano" with `t`). */
export function pathStepLabel(stage: PathStage, t?: Tr): string {
  const words = t?.copy.plan ?? PLAN_COPY;
  return words.step(PATH_STAGES.indexOf(stage) + 1, PATH_STAGES.length, words.stages[stage]);
}

/** The Goal step's own screens after the welcome: where you save, what for, amount and date. */
export const GOAL_SCREENS = 3;

/** "Step 1 of 3 · Goal · 2 of 3": the quickstart screen (1 to 3) inside the Goal step. */
export function goalSubStepLabel(screen: 1 | 2 | 3, t?: Tr): string {
  const words = t?.copy.plan ?? PLAN_COPY;
  return `${pathStepLabel("Goal", t)} · ${words.subStep(screen, GOAL_SCREENS)}`;
}

/** Short names for the parts, used as the first words of every row on the path. */
export const PART_LABEL: Record<PlanPartId, string> = {
  keep: "Ready dollars",
  steady: "Steady dollars",
  higher: "Higher yield",
  jitosol: "Growth in SOL",
};

/**
 * The path's words in English: the step header, the part names, Sign's first-step lines, the Goal
 * tab's button, and the plan screen's own text. The catalog collects them (en.plan); every other
 * language writes its own. Helpers here take an optional Tr and speak this English without it.
 */
export const PLAN_COPY = {
  stages: { Goal: "Goal", Plan: "Plan", Sign: "Sign" } as Record<PathStage, string>,
  /** "Step 2 of 3 · Plan". */
  step: (index: number, total: number, stage: string) => `Step ${index} of ${total} · ${stage}`,
  /** The Goal step's own screen: "2 of 3". */
  subStep: (screen: number, total: number) => `${screen} of ${total}`,
  partLabel: PART_LABEL,
  comingSoon: (part: string) => `${part} (coming soon)`,
  /** "Today: 2.8%. It changes every day; past rates are not a promise." */
  today: (pct: string) => `Today: ${pct}. It changes every day; past rates are not a promise.`,
  firstStepCap: (cap: string) => `Up to ${cap} in total while Plunko is new.`,
  firstStepToward: (amount: string, target: string, cap: string) => `A first step of ${amount} toward your ${target}. ${cap}`,
  firstStepNotWhole: (amount: string, cap: string) => `A first step of ${amount}, not your whole goal. ${cap}`,
  goesTo: (amount: string, part: string) => `${amount} goes to ${part}.`,
  staysAs: (amount: string, part: string) => `${amount} stays as USDC (${part}).`,
  heldFor: (amount: string, part: string) => `${amount} for ${part} stays as USDC in your wallet for now.`,
  /** The Goal tab's buttons and links (goalStep, homePrimary, app/(tabs)/index.tsx). */
  home: {
    setGoal: "Start with my goal",
    seeProgress: "See my progress",
    /** "Add December's $84". */
    addMonth: (month: string, amount: string) => `Add ${month}'s ${amount}`,
    addToPlan: "Add to my plan",
    seePlan: "See my plan",
    addMoney: "Add money",
    putToWork: (amount: string) => `Put my ${amount} to work`,
    firstDeposit: "Make my first deposit",
    myProgress: "My progress",
    editGoal: "Edit goal",
    takeOut: "Take it out",
  },
  /** The plan screen (app/plan/index.tsx): the CDB card for a goal in reais, and the lines around the cards. */
  screen: {
    cdbEyebrow: "Plunko's best fit for this goal",
    cdbTitle: "A CDB at your bank fits better",
    /** "a year after tax, at 100% of CDI (Dec 2025 to Nov 2026). You know in advance what you'll have in reais." */
    cdbAfterTax: (window: string) => `a year after tax, at 100% of CDI (${window}). You know in advance what you'll have in reais.`,
    cdbDollarAnyway: "See the dollar profiles anyway",
    /** "14.9% a year before tax, over the same months." */
    cdbBeforeTax: (pct: string) => `${pct} a year before tax, over the same months.`,
    why: "Why",
    howLose: "How could you lose it?",
    cdbWhere: "At your bank (Nubank, Inter, Mercado Pago, PicPay and others). Plunko can't buy it for you.",
    higherA11y: "Higher-return profiles",
    trust: "Plunko suggests Steady dollars for every goal, so your money is ready on your date. Balanced and Aggressive are your choice.",
  },
};

// ---- which card leads --------------------------------------------------------------------

export interface PlanLead {
  /** "cdb": a goal in reais that a CDB fits better; the dollar plan waits behind a button. */
  lead: "cdb" | "split";
  split: Split;
  /** The CDB's yearly after-tax rate for this goal's hold, when the lead is the CDB. */
  cdbNetPct: number | null;
  /** The CDB card's reasons (bestFit); only the CDB card shows them. */
  why: string[];
  /** The split's reasons: bestSplit.why, then one line per part, in the split's order. */
  splitWhy: string[];
  /** The reasons tied to the user's answers (currency and date), worded for the split. */
  goalWhy: string[];
  /** Plunko's suggested profile's split. `split` is the one every screen uses. */
  suggested: Split;
  /** The profile in use: the user's own choice, or Plunko's suggestion. */
  profile: ChosenProfile;
}

/**
 * One line per part, the same facts the part rows show: what it earns from and whether it can
 * come out the same day. The RWA vault cannot take deposits yet, so its line says so.
 */
export const PART_WHY: Record<PlanPartId, string> = {
  keep: "Ready dollars: USDC in your own wallet, out any time. It does not grow.",
  steady: "Steady dollars: borrowers pay interest, and you can usually take it out the same day.",
  higher: "Higher yield: it has paid more, and a withdrawal can wait in a queue until loans are repaid.",
  jitosol: "Growth in SOL: it earns in SOL, so its dollar value moves with SOL's price, down as well as up.",
};

type PartItemWords = { title: string; rate: string; whoPays: string; howLose: string; takeOut: string };

function partItemWords(id: PlanPartId): PartItemWords {
  const { title, rate, whoPays, howLose, takeOut } = planPart(id);
  return { title, rate, whoPays, howLose, takeOut };
}

/**
 * The plan parts' sentences in English: each part's prose (from PLAN_PARTS, so it cannot drift),
 * its rate line, verdict, three answers and "instant now" lines, the profile's reasons and who
 * wrote the explanation. The catalog collects them (en.parts); the helpers below take an optional
 * Tr and speak this English without it. Who runs each vault is en.review.runBy.
 */
export const PART_WORDS = {
  items: {
    keep: partItemWords("keep"),
    steady: partItemWords("steady"),
    higher: partItemWords("higher"),
    jitosol: partItemWords("jitosol"),
  } as Record<PlanPartId, PartItemWords>,
  why: PART_WHY,
  rate: {
    /** "About 4.1% a year over the last 12 months. A fixed reading from 9 Dec 2026: the live rate could not be read." */
    fixedReading: (fixed: string, day: string) => `${fixed}. A fixed reading from ${day}: the live rate could not be read.`,
    about90: (pct: string) => `About ${pct} a year over the last 90 days.`,
  },
  verdict: {
    fits: "Fits your goal",
    fitsCatch: "Fits, with a catch",
    body: {
      keep: "It stays a dollar in your own wallet. It does not grow.",
      steady: "Lent to people who borrow against SOL and BTC. It has not had a withdrawal queue in 617 days.",
      higher: "It has paid more, from loans against real-world assets, and a withdrawal can wait in a queue.",
      jitosol: "It earns in SOL, so its dollar value moves with SOL's price, down as well as up.",
    } as Record<PlanPartId, string>,
  },
  outcomes: {
    pays: "Who pays you?",
    lose: "Can you lose money?",
    out: "Can you take it out today?",
    nobody: "Nobody",
    network: "The network",
    borrowers: "Borrowers",
    yes: "Yes",
    notAlways: "Not always",
  },
  instant: {
    steadyThen:
      "On 9 Dec 2026, about $9.2M of this vault (69%) could come out instantly; anything above waited in line. Other savers share this cash, so it can be lower when you withdraw.",
    higherThen: `On 9 Dec 2026, about $942 of this vault's $22.6M could come out instantly. Almost nothing can come out instantly, so ${QUEUE_WAITS}.`,
    jitosol: "No line to wait in: you swap it back to USDC at that day's price.",
    keep: "It is USDC in your own wallet.",
    yoursAllThen: (amount: string) => `Your ${amount}: all of it could come out then.`,
    yoursAtPrice: (amount: string) => `Your ${amount}: all of it, at that price.`,
    yoursAnyTime: (amount: string) => `Your ${amount}: all of it, any time.`,
    scarce: (instant: string, tvl: string) => `About ${instant} of this vault's ${tvl} can come out instantly now. Almost nothing can come out instantly, so ${QUEUE_WAITS}.`,
    higherNow: (instant: string, pct: string, low: string) =>
      `About ${instant} can come out instantly now (${pct}% of the vault). That can fall to almost nothing (${low}), and then ${QUEUE_WAITS}.`,
    steadyNow: (instant: string, pct: string) =>
      `About ${instant} can come out instantly now (${pct}% of the vault). Other savers share this cash, so it can be lower when you withdraw.`,
    yoursScarce: (amount: string) => `Your ${amount}: it could come out now, but every saver shares that same small amount.`,
    yoursWait: (amount: string) => `Your ${amount}: it could come out now. Plan for it to wait.`,
    yoursAll: (amount: string) => `Your ${amount}: all of it could come out now.`,
    yoursSome: (amount: string, instant: string) => `Your ${amount}: about ${instant} could come out now; the rest would wait in line.`,
    /** "Last good reading, 9 Dec 2026, 04:31 UTC". */
    stale: (stamp: string) => `Last good reading, ${stamp}`,
  },
  goal: {
    money: { USD: "dollars", EUR: "euros", BRL: "reais" } as Record<Currency, string>,
    noDate: (money: string) => `Your goal is in ${money} and has no date yet.`,
    away: (money: string, months: number) => `Your goal is in ${money} and is ${months} ${months === 1 ? "month" : "months"} away.`,
    higherWaits: "Part of it is in the higher-yield vault, so plan for that part to wait when you withdraw.",
    euro: "USDC follows the dollar, so in euros it also moves with the euro-dollar rate.",
  },
  explain: {
    ai: "Written by Plunko AI from your plan and its backtest",
    rules: "Plunko's rule",
  },
};

/** One plan part with its prose in the screen's language; English (PLAN_PARTS) without `t`. */
export function localPart(id: PlanPartId, t?: Tr): PlanPart {
  const part = planPart(id);
  if (!t) return part;
  const runBy = id === "steady" || id === "higher" ? t.copy.review.runBy[id] : null;
  return { ...part, ...t.copy.parts.items[id], runBy };
}

/**
 * A part's rate as Plan's Details shows it, and where it was read. The two dollar vaults use
 * Kamino's live figures (kobby.vaultRates), the same ones the mix chooser shows, so the two never
 * disagree. Only when those cannot be read does the part fall back to its fixed reading, and
 * then the line says so with that reading's date. Kept USDC and JitoSOL have no live rate here.
 */
export function partRateLine(
  id: PlanPartId,
  rates: VaultRates | null | undefined,
  t?: Tr,
): { text: string; today: string | null; live: boolean; source: OptionSource } {
  const part = localPart(id, t);
  const words = t?.copy.parts ?? PART_WORDS;
  const fixed = part.rate.charAt(0).toUpperCase() + part.rate.slice(1);
  if (id !== "steady" && id !== "higher") return { text: `${fixed}.`, today: null, live: false, source: part.source };
  const rate = rates && rates.ok ? rates.parts[id] : null;
  if (!rates || !rates.ok || !rate || !Number.isFinite(rate.last90dPct) || !Number.isFinite(rate.todayPct)) {
    return { text: words.rate.fixedReading(fixed, dayLabel(part.source.at, true, t?.copy.dates)), today: null, live: false, source: part.source };
  }
  // UX review, 11 Dec 2026: the 90-day rate is the headline; today's rate is its own second line,
  // never in parentheses beside it, where a higher "today" reads like bait.
  return {
    text: words.rate.about90(t ? formatPercent(rate.last90dPct, t.locale) : `${rate.last90dPct.toFixed(1)}%`),
    today: todayLine(rate.todayPct, t),
    live: true,
    source: { ...part.source, at: rates.readAt },
  };
}

/** "Today: 2.8%. It changes every day; past rates are not a promise." */
export function todayLine(todayPct: number, t?: Tr): string {
  if (t) return t.copy.plan.today(formatPercent(todayPct, t.locale));
  return PLAN_COPY.today(`${todayPct.toFixed(1)}%`);
}

/** Part labels as the path shows them. A part that takes no deposits would say "(coming soon)"; none does today. */
export function partLabel(id: PlanPartId, t?: Tr): string {
  const words = t?.copy.plan ?? PLAN_COPY;
  return signKind(id) === "vault" ? words.comingSoon(words.partLabel[id]) : words.partLabel[id];
}

/** "Why this mix fits you": the split's own reason, then one line per part. */
export function splitReasons(split: Split, t?: Tr): string[] {
  if (!t) return [split.why, ...split.parts.map((p) => PART_WHY[p.id])];
  // A profile's split carries its English line as the reason; the catalog has each profile's own.
  const profile = PROFILE_IDS.find((id) => PROFILES[id].line === split.why);
  const why = profile ? t.copy.plan.profiles.lines[profile] : split.why;
  return [why, ...split.parts.map((p) => t.copy.parts.why[p.id])];
}

/** The reasons tied to the user's answers, worded for the split (never for a single option). */
export function goalReasons(input: FitInput, split: Split, t?: Tr): string[] {
  const words = (t?.copy.parts ?? PART_WORDS).goal;
  const money = words.money[input.currency] ?? words.money.BRL;
  const reasons = [input.months === null ? words.noDate(money) : words.away(money, input.months)];
  if (split.parts.some((p) => p.id === "higher")) reasons.push(words.higherWaits);
  if (input.currency === "EUR") reasons.push(words.euro);
  return reasons;
}

/**
 * Founder ruling, 9 Dec 2026: for a goal in reais where a CDB fits better, the plan says so
 * FIRST, with its after-tax rate, and only then offers the dollar profiles. A path that hid its own
 * best fit would break "Plunko advises". The split is the profile's: the user's own choice
 * (KobbyState.profile), or Plunko's suggestion for the goal's length.
 */
export function planLead(input: FitInput, profile: ProfileId | null = null, t?: Tr): PlanLead {
  const fit = bestFit(input);
  const chosen = chosenProfile(profile, input.months);
  const split = profileSplit(chosen.id);
  const reasons = { splitWhy: splitReasons(split, t), goalWhy: goalReasons(input, split, t), suggested: profileSplit(chosen.suggested), profile: chosen };
  if (input.currency === "BRL" && fit.pick === "cdb") {
    return { lead: "cdb", split, cdbNetPct: cdbNetPct(input.months ?? 6), why: fit.why, ...reasons };
  }
  return { lead: "split", split, cdbNetPct: null, why: fit.why, ...reasons };
}

export const CDB_WINDOW = CDI_LAST_12M.window;

// ---- the backtest request ------------------------------------------------------------------

/**
 * The first day each part has history, or null when it reaches back further than any window we
 * ask for. From each vault's creationTimestamp on the Kamino API (research note 24, 9 Dec 2026);
 * one day is added so the first row is a full day.
 */
export const PART_HISTORY_START: Record<PlanPartId, string | null> = {
  keep: null,
  steady: "2025-04-03",
  higher: "2026-01-14",
  jitosol: null,
};

/** The longest window the path asks for: a year of real days. */
export const BACKTEST_WINDOW_DAYS = 365;
/** Without a dollar target the backtest is indexed to $100, the same as the shared card. */
export const BACKTEST_INDEX_USD = 100;
/** A dollar target above this still backtests this much: the point is the shape, not a sum. */
export const BACKTEST_MAX_USD = 1_000;

const DAY_MS = 86_400_000;

function dayIndex(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

function dayFromIndex(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

/** Today as YYYY-MM-DD in UTC, the calendar the backtest service uses. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The youngest part decides the start: a year back, or the first day the youngest part has
 * history, whichever is later. Returns the day and the part that set it (null for a full year).
 */
export function planStart(parts: readonly { id: PlanPartId }[], today: string): { start: string; limitedBy: PlanPartId | null } {
  let start = dayIndex(today) - BACKTEST_WINDOW_DAYS;
  let limitedBy: PlanPartId | null = null;
  for (const part of parts) {
    const first = PART_HISTORY_START[part.id];
    if (first !== null && dayIndex(first) > start) {
      start = dayIndex(first);
      limitedBy = part.id;
    }
  }
  // A part younger than a day still needs one day of history to compare against.
  start = Math.min(start, dayIndex(today) - 1);
  return { start: dayFromIndex(start), limitedBy };
}

/** The backtest service speaks dollars and reais. Euro goals see the dollar plan in dollars. */
export function backtestCurrency(currency: Currency): "USD" | "BRL" {
  return currency === "BRL" ? "BRL" : "USD";
}

/** A dollar goal backtests its own target, capped; anything else is indexed to $100. */
export function backtestAmount(currency: Currency, target: number | null): number {
  if (currency !== "USD" || target === null || !Number.isFinite(target) || target <= 0) return BACKTEST_INDEX_USD;
  return Math.max(1, Math.min(BACKTEST_MAX_USD, Math.round(target)));
}

/**
 * kobby.backtest's input for a split: the parts' backtest ids, the amount, the start rule. With
 * `reais` (a saver in Brazil with a goal that is not in reais) a dollar run also asks for the
 * "in reais" lines; a goal in reais already runs in reais and never sets it.
 */
export function backtestRequest(split: Split, goal: { currency: Currency; target: number | null }, today: string, opts: { reais?: boolean } = {}): BacktestInput {
  const currency = backtestCurrency(goal.currency);
  return {
    parts: split.parts.map((p) => ({ id: planPart(p.id).backtestId, pct: p.pct })),
    amountUsd: backtestAmount(goal.currency, goal.target),
    start: planStart(split.parts, today).start,
    currency,
    ...(opts.reais && currency === "USD" ? { reais: true } : {}),
  };
}

/** "RWA USDC vault (Kamino) has history from 14 Jan 2026, so this starts then." */
export function startReason(limitedBy: PlanPartId | null): string {
  if (limitedBy === null) return "This uses the last 12 months of real days.";
  const first = PART_HISTORY_START[limitedBy];
  return `${planPart(limitedBy).title} has history only from ${first ? dayLabel(first, true) : "recently"}, so this starts then.`;
}

/** Every source a backtest may read. A result credits only the ones it used (backtestCredits). */
export const BACKTEST_SOURCES: readonly DataSourceId[] = Object.freeze(["coingecko", "kamino", "bcb"]);

/** The same set as words (for a screen reader and the tests). */
export const BACKTEST_SOURCES_LINE = dataCreditLine(BACKTEST_SOURCES);

/**
 * The credit one backtest earns: the providers whose data it actually used, in BACKTEST_SOURCES
 * order. A dollar run never credits Banco Central; a vault-only run never credits CoinGecko.
 */
export function backtestCredits(result: Pick<BacktestResult, "sources">): DataSourceId[] {
  const used = creditsFromUrls(result.sources.map((s) => s.url));
  return BACKTEST_SOURCES.filter((id) => used.includes(id));
}

/**
 * The dashed line on the Backtest chart and its label. A goal in reais compares with the CDB the
 * server computed from Banco Central's CDI on the same days (never called "savings"). Otherwise
 * the honest line is the same money kept, earning nothing: "Kept as dollars" for a dollar run, and
 * "Kept in reais" for a reais run whose CDI series did not answer.
 */
export function backtestComparison(result: Pick<BacktestResult, "cdb" | "path" | "startValue" | "currency"> & { kept?: BacktestResult["kept"] }): {
  legend: string;
  values: number[];
  note: string | null;
} {
  if (result.cdb) {
    return { legend: "A CDB at 100% of CDI (Banco Central), after income tax", values: result.cdb.path.map((p) => p.value), note: null };
  }
  // The same money held as USDC at CoinGecko's daily price (founder, 9 Dec 2026): a depeg would show.
  if (result.kept && result.kept.length === result.path.length) {
    return {
      legend: result.currency === "BRL" ? "Kept as USDC, in reais at CoinGecko's price" : "Kept as dollars (USDC at CoinGecko's price)",
      values: result.kept.map((p) => p.value),
      note: "The dashed line is the same money kept as USDC, earning nothing, at CoinGecko's daily USDC price.",
    };
  }
  const kept = result.currency === "BRL" ? "Kept in reais" : "Kept as dollars";
  return {
    legend: `${kept}, no interest`,
    values: result.path.map(() => result.startValue),
    note: `The dashed line is the same ${result.currency === "BRL" ? "reais" : "dollars"} kept, earning nothing.`,
  };
}

/** "Reading real past days from Kamino and Banco Central…": only the sources this run reads. */
export function backtestReadingLine(input: Pick<BacktestInput, "parts" | "currency">): string {
  const names: string[] = [];
  const add = (name: string) => {
    if (!names.includes(name)) names.push(name);
  };
  for (const part of input.parts) {
    if (part.id.startsWith("kvault:")) add("Kamino");
  }
  // Every dollar is priced with CoinGecko (USDC's daily price), so CoinGecko is always read.
  add("CoinGecko");
  if (input.currency === "BRL") add("Banco Central");
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Reading real past days from ${list}…`;
}

/** Map a backtest result part (by backtest id) back to the plan part it came from. */
export function partForBacktestId(id: string): PlanPartId | null {
  for (const candidate of ["keep", "steady", "higher", "jitosol"] as const) {
    if (planPart(candidate).backtestId === id) return candidate;
  }
  return null;
}

// ---- check: verdict, plain checks, instant now ---------------------------------------------

/** Banner words: "Fits your goal" / "Fits, with a catch". Never a claim that money cannot be lost. */
export function partVerdict(id: PlanPartId, t?: Tr): Verdict {
  const words = (t?.copy.parts ?? PART_WORDS).verdict;
  const easy = id === "keep" || id === "steady";
  return { level: easy ? "conservative" : "moderate", title: easy ? words.fits : words.fitsCatch, body: words.body[id] };
}

export interface PlanOutcomeRow {
  key: string;
  question: string;
  answer: string;
  tone: "good" | "watch" | "info" | "unknown";
  detail: string;
}

/** The three questions every part answers, from PLAN_PARTS (the same words as the plan). */
export function partOutcomes(id: PlanPartId, t?: Tr): PlanOutcomeRow[] {
  const part = localPart(id, t);
  const words = (t?.copy.parts ?? PART_WORDS).outcomes;
  const canWait = id === "higher";
  const payer = id === "keep" ? words.nobody : id === "jitosol" ? words.network : words.borrowers;
  return [
    { key: "pays", question: words.pays, answer: payer, tone: "info", detail: part.whoPays },
    {
      key: "lose",
      question: words.lose,
      answer: words.yes,
      tone: id === "keep" || id === "steady" ? "info" : "watch",
      detail: part.howLose,
    },
    {
      key: "out",
      question: words.out,
      answer: canWait ? words.notAlways : words.yes,
      tone: canWait ? "watch" : "good",
      detail: part.takeOut,
    },
  ];
}

export interface InstantNow {
  line: string;
  /** The big line about the user's own amount, when a measurement supports it. */
  yours: string | null;
  source: OptionSource | null;
}

/** The amount research note 25 measured as instant in every vault (the old $50 cap, 9 Dec 2026). */
export const INSTANT_MEASURED_USD = 50;

/**
 * The "instant now" line, static until kobby.vaultInstant reaches main (PR feat/vault-deposit).
 * The Steakhouse figure is research note 25, measured 9 Dec 2026 04:31 UTC: about $9.2M (69%)
 * could leave at once, and at the $50 cap every vault measured was instant. The RWA vault was
 * not in that measurement, so it gets no number. "All of it could come out" is said only up to
 * the amount that was measured (INSTANT_MEASURED_USD), not up to today's savings cap.
 */
export function instantNow(id: PlanPartId, amountUsd: number, t?: Tr): InstantNow {
  const yours = cents(amountUsd, t);
  const words = (t?.copy.parts ?? PART_WORDS).instant;
  switch (id) {
    case "steady":
      return {
        line: words.steadyThen,
        yours: amountUsd <= INSTANT_MEASURED_USD ? words.yoursAllThen(yours) : null,
        source: {
          label: "Data provided by Kamino",
          url: "https://api.kamino.finance/kvaults/vaults/HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E/metrics",
          at: "2026-12-09T04:31:00Z",
        },
      };
    case "higher":
      return {
        line: words.higherThen,
        yours: null,
        source: {
          label: "Data provided by Kamino",
          url: "https://api.kamino.finance/kvaults/vaults/DWSXb18xZApz29vnQpgR2m6MynCT7PznaXt7Ut7M7KaP/metrics",
          at: "2026-12-09T17:00:00Z",
        },
      };
    case "jitosol":
      return { line: words.jitosol, yours: words.yoursAtPrice(yours), source: null };
    case "keep":
      return { line: words.keep, yours: words.yoursAnyTime(yours), source: null };
  }
}

/** "$12.50" ("US$ 12,50" with `t`): the user's own amount, to the cent. */
function cents(amountUsd: number, t?: Tr): string {
  return t && t.locale !== "en" ? formatLocal(amountUsd, "USD", t.locale, { decimals: 2 }) : `$${amountUsd.toFixed(2)}`;
}

/** "$9.2M", "$412.5k", "$38.10" ("US$ 9,2 mi" with `t`): a vault-sized dollar figure in few characters. */
export function compactUsd(value: number, t?: Tr): string {
  if (t && t.locale !== "en") {
    if (!Number.isFinite(value)) return "US$ ?";
    const units = t.copy.review.vault.units;
    const abs = Math.abs(value);
    if (abs >= 1e6) return `US$ ${formatAmountLocal(value / 1e6, t)}${units.million}`;
    if (abs >= 1e4) return `US$ ${formatAmountLocal(value / 1e3, t)}${units.thousand}`;
    return formatLocal(value, "USD", t.locale, { decimals: 2 });
  }
  if (!Number.isFinite(value)) return "$?";
  const abs = Math.abs(value);
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `$${(value / 1e3).toFixed(1)}k`;
  return `$${value.toFixed(2)}`;
}

function formatAmountLocal(value: number, t: Tr): string {
  return formatNumber(value, t.locale, { decimals: 1 });
}

export interface LiveInstantNow extends InstantNow {
  /** True when the figure came from kobby.vaultInstant; false when it is the dated static line. */
  live: boolean;
  /** The server served its last good reading (up to 15 min old) because a fresh one failed. */
  stale: boolean;
  /** "Last good reading, 9 Dec 2026, 04:31 UTC" when stale; null otherwise. */
  staleLabel: string | null;
}

const KAMINO_METRICS_URL = (vault: string) => `https://api.kamino.finance/kvaults/vaults/${vault}/metrics`;

/**
 * The "instant now" line from kobby.vaultInstant when it answers, else the dated static line.
 * Both vaults have a live figure. The higher-yield vault's line says plainly that almost nothing
 * can come out instantly while less than INSTANT_SCARCE_PCT of it is free; with more free it
 * still says the figure can fall to almost nothing, with the lowest reading Plunko measured.
 */
export function liveInstantNow(id: PlanPartId, amountUsd: number, reading: VaultInstant | null | undefined, t?: Tr): LiveInstantNow {
  if ((id !== "steady" && id !== "higher") || !reading || !reading.ok || reading.part !== id) {
    return { ...instantNow(id, amountUsd, t), live: false, stale: false, staleLabel: null };
  }
  const words = (t?.copy.parts ?? PART_WORDS).instant;
  const yours = cents(amountUsd, t);
  const free = compactUsd(reading.instantUsd, t);
  const pct = String(Math.round(reading.instantPct * 100));
  const scarce = reading.instantPct < INSTANT_SCARCE_PCT;
  const low = t ? t.copy.review.vault.lowReading : HIGHER_LOW_READING;
  const line = scarce ? words.scarce(free, compactUsd(reading.tvlUsd, t)) : id === "higher" ? words.higherNow(free, pct, low) : words.steadyNow(free, pct);
  return {
    line,
    yours:
      amountUsd <= reading.instantUsd
        ? scarce
          ? words.yoursScarce(yours)
          : id === "higher"
            ? words.yoursWait(yours)
            : words.yoursAll(yours)
        : words.yoursSome(yours, free),
    source: { label: "Data provided by Kamino", url: KAMINO_METRICS_URL(reading.vault), at: reading.asOf },
    live: true,
    stale: reading.stale,
    staleLabel: reading.stale ? words.stale(stampLabel(reading.readAt, t?.copy.dates)) : null,
  };
}

// ---- plan: "Why this mix fits you" ---------------------------------------------------------

/**
 * kobby.explainPlan's input, mirrored here so the app never imports server code. Pinned to the
 * server's zod schema by tests/plan.test.ts, the same way the backtest request is.
 */
export interface ExplainRequest {
  /** partId names the plan part, so the server reads its risk level and how it can lose from PLAN_PARTS. */
  parts: { id: string; partId?: PlanPartId; label?: string; pct: number; ratePct?: number }[];
  /** The plan's riskiest part, computed in code (riskiestPartId); the server checks it. */
  riskiestPartId?: PlanPartId;
  goal: { currency: Currency; months: number | null; feeling: "calm" | "curious" | "nervous" | null };
  backtest?: {
    returnPct: number;
    worstDrawdownPct: number;
    endValue: number;
    startValue?: number;
    days?: number;
    cdbEndValue?: number;
    cdbReturnPct?: number;
  };
}

/** The first percentage in a part's rate line ("about 4.1% a year ..." -> 4.1), or undefined. */
export function rateOf(rate: string): number | undefined {
  const match = /(-?\d+(?:\.\d+)?)%/.exec(rate);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * The explainer's input from the split, the goal and the backtest the screen already ran. The
 * backtest is left out until it has loaded, so the explanation never waits on, or invents, it.
 */
export function explainRequest(
  split: Split,
  goal: { currency: Currency; months: number | null; feeling: "calm" | "curious" | "nervous" | null },
  backtest: BacktestResult | null | undefined,
): ExplainRequest {
  const months = goal.months !== null && goal.months >= 1 ? Math.min(600, Math.round(goal.months)) : null;
  const request: ExplainRequest = {
    parts: split.parts.map((p) => {
      const ratePct = rateOf(planPart(p.id).rate);
      return { id: planPart(p.id).backtestId, partId: p.id, label: PART_LABEL[p.id], pct: p.pct, ...(ratePct === undefined ? {} : { ratePct }) };
    }),
    riskiestPartId: riskiestPartId(split.parts.map((p) => p.id)),
    goal: { currency: goal.currency, months, feeling: goal.feeling },
  };
  if (backtest) {
    request.backtest = {
      returnPct: backtest.returnPct,
      worstDrawdownPct: backtest.worst.drawdownPct,
      endValue: backtest.endValue,
      startValue: backtest.startValue,
      days: Math.max(1, Math.round(backtest.days)),
      ...(backtest.cdb ? { cdbEndValue: backtest.cdb.endValue, cdbReturnPct: backtest.cdb.returnPct } : {}),
    };
  }
  return request;
}

/** The small label under the explanation: who wrote it. */
export function explainLabel(source: "ai" | "rules", t?: Tr): string {
  const words = (t?.copy.parts ?? PART_WORDS).explain;
  return source === "ai" ? words.ai : words.rules;
}

// ---- sign: a first deposit across the parts ------------------------------------------------

/** The floor of a first deposit's default; the user can change it, up to the total cap. */
export const FIRST_DEPOSIT_USD = 20;

export interface FirstStepGoal {
  currency: Currency;
  target: number | null;
  /** Months left to the goal; null when the date is open. */
  months: number | null;
}

/**
 * The default first deposit, the same number on Check and on Sign: a first step toward the goal,
 * never the goal itself and never above the cap. A dollar goal with a target spreads it over the
 * months left (12 when the date is open) and takes one month's share, at least FIRST_DEPOSIT_USD,
 * at most the savings total cap (`capUsd`: the live KOBBY_VAULT_TOTAL_MAX_USD when the screen has
 * read it, else VAULT_TOTAL_DEFAULT_USD) and never more than the target. A goal in another
 * currency, or with no target, starts at FIRST_DEPOSIT_USD: Plunko never converts currencies
 * without a dated rate.
 */
export function firstStepUsd(goal: FirstStepGoal, capUsd: number = VAULT_TOTAL_DEFAULT_USD): number {
  const { currency, target } = goal;
  if (currency !== "USD" || target === null || !Number.isFinite(target) || target <= 0) return FIRST_DEPOSIT_USD;
  const months = goal.months !== null && goal.months > 0 ? goal.months : 12;
  return Math.min(capUsd, Math.max(FIRST_DEPOSIT_USD, Math.ceil(target / months)), Math.ceil(target));
}

/** "A first step of $20 toward your $1,000. Up to $500 in total while Plunko is new." */
export function firstStepLine(goal: FirstStepGoal, usd: number, t?: Tr, capUsd: number = VAULT_TOTAL_DEFAULT_USD): string {
  const words = t?.copy.plan ?? PLAN_COPY;
  const money = (value: number) => (t ? formatAmount(value, "USD", t.locale) : `$${Number.isInteger(value) ? value : value.toFixed(2)}`);
  // The total is written like the goal ("$2,000"), so a cap in the thousands keeps its separator.
  const cap = words.firstStepCap(t ? formatAmount(capUsd, "USD", t.locale) : formatMoney(capUsd, "USD"));
  const amount = money(usd);
  if (goal.currency === "USD" && goal.target !== null && goal.target > 0) {
    return words.firstStepToward(amount, t ? formatAmount(goal.target, "USD", t.locale) : formatMoney(goal.target, "USD"), cap);
  }
  return words.firstStepNotWhole(amount, cap);
}

/** Each part's dollars, in cents that add up to the total exactly (the last part takes the rest). */
export function splitAmounts(split: Split, totalUsd: number): { id: PlanPartId; usd: number }[] {
  const cents = Math.max(0, Math.round(totalUsd * 100));
  let left = cents;
  return split.parts.map((p, index) => {
    const share = index === split.parts.length - 1 ? left : Math.floor((cents * p.pct) / 100);
    left -= share;
    return { id: p.id, usd: share / 100 };
  });
}

export type SignKind = "swap-jitosol" | "vault-deposit" | "vault" | "keep";

/**
 * How each part is signed today. JitoSOL is a guarded USDC->JitoSOL swap. Steady dollars and
 * Higher yield are guarded Kamino vault deposits (kobby.vaultDepositPrepare + the phone's vault
 * check), each behind its own server switch. "vault" (a part with no guarded deposit, kept as
 * USDC) has no part today; the kind stays so a future part can never pretend to deposit.
 */
export function signKind(id: PlanPartId): SignKind {
  if (id === "jitosol") return "swap-jitosol";
  if (id === "keep") return "keep";
  return "vault-deposit";
}

/** The vault part behind a plan part, or null when the part is not a vault. */
export function vaultPartOf(id: PlanPartId): "steady" | "higher" | null {
  return id === "steady" || id === "higher" ? id : null;
}

/**
 * Sign's steps: only the parts a wallet can sign today, numbered among themselves. A part that
 * takes no deposits yet (the RWA vault) is never a step; it is listed in `held`, kept as USDC.
 */
export function signSteps(amounts: { id: PlanPartId; usd: number }[]): {
  steps: { id: PlanPartId; usd: number }[];
  held: { id: PlanPartId; usd: number }[];
} {
  return {
    steps: amounts.filter((a) => signKind(a.id) !== "vault"),
    held: amounts.filter((a) => signKind(a.id) === "vault"),
  };
}

/** Sign's summary of the first step: "$35.00 goes to Steady dollars. $15.00 for Higher yield (coming soon) stays as USDC in your wallet for now." */
export function signSummary(amounts: { id: PlanPartId; usd: number }[], t?: Tr): string {
  const words = t?.copy.plan ?? PLAN_COPY;
  const money = (usd: number) => (t ? formatLocal(usd, "USD", t.locale, { decimals: 2 }) : `$${usd.toFixed(2)}`);
  const { steps, held } = signSteps(amounts);
  const lines = steps.map((a) =>
    signKind(a.id) === "keep" ? words.staysAs(money(a.usd), words.partLabel[a.id]) : words.goesTo(money(a.usd), words.partLabel[a.id]),
  );
  for (const a of held) lines.push(words.heldFor(money(a.usd), partLabel(a.id, t)));
  return lines.join(" ");
}

/** Network costs from research note 04 §2: rent for a new token account and the fee ceiling. */
export const TOKEN_ACCOUNT_RENT_SOL = TOKEN_ACCOUNT_RENT_LAMPORTS / 1e9;
export const SHARE_ACCOUNT_RENT_SOL = SHARE_ACCOUNT_RENT_LAMPORTS / 1e9;
export const MAX_NETWORK_FEE_SOL = 0.000105;

/**
 * SOL to keep for fees and the accounts Sign opens, before anything is prepared: the USDC
 * account, a JitoSOL account when the plan holds JitoSOL, and the vault share account a first
 * Steakhouse deposit opens. Each opening is one transaction, so each also carries a fee.
 */
export function solNeeded(split: Split): number {
  return solNeededFor(split.parts.map((p) => p.id));
}

/** The same sum for a list of parts: the "$1 to try" signs the steady part alone. */
export function solNeededFor(ids: readonly PlanPartId[]): number {
  const tokenAccounts = 1 + ids.filter((id) => signKind(id) === "swap-jitosol").length;
  const shareAccounts = ids.filter((id) => signKind(id) === "vault-deposit").length;
  const sol = tokenAccounts * (TOKEN_ACCOUNT_RENT_SOL + MAX_NETWORK_FEE_SOL) + shareAccounts * (SHARE_ACCOUNT_RENT_SOL + MAX_NETWORK_FEE_SOL);
  return Math.round(sol * 1e6) / 1e6;
}

// ---- track: what the goal bar counts -------------------------------------------------------

export interface TrackReadings {
  currency: Currency;
  /** USDC in the connected wallet, dollars; null until read. */
  usdc: number | null;
  /** The steady part's value in the Steakhouse vault, dollars; null until read. */
  vaultUsd: number | null;
  /** The higher-yield part's value in the RWA USDC vault, dollars; null until read or not held. */
  higherUsd?: number | null;
  /** JitoSOL in the wallet, atomic (9 decimals); null until read or when it has none. */
  jitoAtomic: bigint | null;
  /** JitoSOL's dollar price, read on this phone; null when unread. */
  jitoPriceUsd: number | null;
}

/**
 * What Track shows: the goal bar counts the USDC in the wallet plus the vault's value (both
 * dollars), only for a dollar goal, because Plunko never converts between currencies. JitoSOL is
 * shown at its price but not counted: its dollar value moves with SOL's.
 */
export function trackTotals(r: TrackReadings): { saved: number; counted: string[]; jitoUsd: number | null } {
  const jitoUsd = r.jitoAtomic !== null && r.jitoPriceUsd !== null && Number.isFinite(r.jitoPriceUsd) ? (Number(r.jitoAtomic) / 1e9) * r.jitoPriceUsd : null;
  if (r.currency !== "USD") return { saved: 0, counted: [], jitoUsd };
  const counted: string[] = [];
  let saved = 0;
  if (r.usdc !== null) {
    saved += r.usdc;
    counted.push("the USDC in your wallet");
  }
  if (r.vaultUsd !== null && r.vaultUsd > 0) {
    saved += r.vaultUsd;
    counted.push("your Steakhouse vault savings");
  }
  if (r.higherUsd != null && r.higherUsd > 0) {
    saved += r.higherUsd;
    counted.push("your higher-yield vault savings");
  }
  return { saved: Math.round(saved * 100) / 100, counted, jitoUsd };
}

/**
 * What the goal counts as saved: the money in the savings fund (both vault parts). The loose USDC
 * in the wallet is not saved yet, so it never fills the ring; the card names it on its own line
 * (walletOnlyLine). Seen on a Seeker, 13 Dec 2026: a $1 deposit read as "$3 of $600 saved".
 */
export function goalSavedUsd(r: { currency: Currency; vaultUsd: number | null; higherUsd?: number | null }): number {
  if (r.currency !== "USD") return 0;
  const sum = (r.vaultUsd !== null && r.vaultUsd > 0 ? r.vaultUsd : 0) + (r.higherUsd != null && r.higherUsd > 0 ? r.higherUsd : 0);
  return Math.round(sum * 100) / 100;
}

/** The last reading as the ring counts it: its vault values when it read them, else what it counted. */
export function goalMemoryReading(last: LastReading | null): LastReading | null {
  if (!last || last.vaultUsd === null) return last;
  return { ...last, savedUsd: last.vaultUsd };
}

// ---- the Goal tab's progress ring ----------------------------------------------------------

export interface GoalProgress {
  /** 0 to 100 when counted (0 before a wallet is connected); null while reading or not countable. */
  pct: number | null;
  /** The dollars counted, when a wallet was read; null otherwise. */
  saved: number | null;
  /** The ring's centre: "42%", "0%", "Reading…" or "Not counted". Never "Can't tell". */
  label: string;
  detail: string;
  /** Dollars in the vaults, read from Solana; null until read. Set by the hook, not by goalProgress. */
  vaultUsd?: number | null;
  /** Dollars loose in the wallet, outside the plan; null until read. */
  walletUsd?: number | null;
}

/**
 * The ring on the Goal tab: what Track counts (USDC in the wallet plus the vault, dollar goals
 * only) against the target. Before a wallet is connected nothing has been counted yet, so the
 * ring says 0% and how to count it (founder, 9 Dec 2026). A wallet that is still being read, or
 * could not be read, or a goal in another currency, is "Reading…" or "Not counted", never 0%.
 */
/** The ring's words, in English; the catalog gathers them as `goalProgress`. */
export const GOAL_PROGRESS_WORDS = {
  addAmount: "Add an amount",
  addAmountDetail: "Add an amount and Plunko shows your monthly step.",
  notCounted: "Not counted",
  otherCurrency: (money: string) => `Your goal is in ${money}. Plunko shows your dollars next to it and never converts them for you.`,
  currencyNames: { BRL: "reais", EUR: "euros" },
  lastRead: (day: string, saved: string, target: string) => `Last read ${day}: ${saved} of ${target}.`,
  connectRefresh: (line: string) => `${line} Connect your wallet to refresh.`,
  putIn: (amount: string) => `You put in ${amount} through Plunko. Connect your wallet to refresh.`,
  ready: "Your plan is ready. Your first deposit starts the count.",
  reading: "Reading…",
  readingWallet: "Reading your wallet…",
  cantRead: "Plunko couldn't read your wallet right now.",
  counted: (saved: string, target: string) => `${saved} of ${target} counted.`,
};

export function goalProgress(
  input: {
    currency: Currency;
    target: number | null;
    owner: string | null;
    reading: "pending" | "error" | "ok";
    saved: number;
    /** What the phone remembers: the last reading, and the net dollars put in through Plunko. */
    memory?: { lastReading: LastReading | null; putInUsd: number | null };
  },
  tr?: Tr,
): GoalProgress {
  const w = tr?.copy.goalProgress ?? GOAL_PROGRESS_WORDS;
  const usd = (value: number) => (tr && tr.locale !== "en" ? formatLocal(value, "USD", tr.locale) : formatMoney(value, "USD"));
  const pctLabel = (pct: number) => (tr ? formatPercent(pct, tr.locale, 0) : `${pct}%`);
  if (input.target === null || !(input.target > 0)) return { pct: null, saved: null, label: w.addAmount, detail: w.addAmountDetail };
  if (input.currency !== "USD") {
    const money = input.currency === "BRL" ? w.currencyNames.BRL : w.currencyNames.EUR;
    return { pct: null, saved: null, label: w.notCounted, detail: w.otherCurrency(money) };
  }
  const target = input.target;
  const share = (saved: number) => Math.max(0, Math.min(100, Math.round((saved / target) * 100)));
  const last = input.memory?.lastReading ?? null;
  const lastLine = last ? w.lastRead(dayLabel(last.day, true, tr?.copy.dates ?? DATE_WORDS), usd(last.savedUsd), usd(target)) : null;
  if (!input.owner) {
    // A saver who has a reading or a receipt never sees "0%": the phone shows what it last knew, dated.
    if (last && lastLine) return { pct: share(last.savedUsd), saved: last.savedUsd, label: pctLabel(share(last.savedUsd)), detail: w.connectRefresh(lastLine) };
    const putIn = input.memory?.putInUsd ?? null;
    if (putIn !== null && putIn > 0) {
      return { pct: share(putIn), saved: putIn, label: pctLabel(share(putIn)), detail: w.putIn(usd(putIn)) };
    }
    return { pct: 0, saved: null, label: pctLabel(0), detail: w.ready };
  }
  if (input.reading === "pending") return { pct: null, saved: null, label: w.reading, detail: w.readingWallet };
  if (input.reading === "error") {
    return { pct: null, saved: null, label: w.notCounted, detail: lastLine ? `${w.cantRead} ${lastLine}` : w.cantRead };
  }
  const pct = share(input.saved);
  return { pct, saved: input.saved, label: pctLabel(pct), detail: w.counted(usd(input.saved), usd(target)) };
}

// ---- the Goal tab's one button -------------------------------------------------------------

export type GoalStepKind = "set-goal" | "see-plan" | "add-money" | "put-to-work" | "first-deposit" | "add-month" | "see-progress";

/** What the Goal tab's button needs to know. Every field after `target` is optional: a record saved before it reads as "not yet". */
export interface GoalStepState {
  goal: GoalKind | null;
  target: number | null;
  goalName?: string | null;
  goalBy?: string | null;
  currency?: Currency;
  /** Holds "first-signature" once the promise was signed. */
  moments?: readonly string[];
  receipts?: readonly Receipt[];
  firstDepositDay?: string | null;
  depositMonths?: readonly string[];
  lastReading?: LastReading | null;
  /** The profile chosen on Plan; choosing one counts as progress. */
  profile?: string | null;
  /** USDC in the connected wallet; null or absent while it is not read (or no wallet). */
  walletUsdc?: number | null;
  /** Dollars in the vaults, read from Solana; a position there is a deposit even with no receipt on this phone. */
  vaultUsd?: number | null;
}

/** "$12.50", "$30": the wallet's dollars rounded down to the cent. */
function walletDollars(usd: number, t?: Tr): { usd: number; label: string } {
  const cents = Math.floor(Math.round(usd * 1e6) / 1e4) / 100;
  return { usd: cents, label: t ? formatAmount(cents, "USD", t.locale) : `$${Number.isInteger(cents) ? cents : cents.toFixed(2)}` };
}

/** Sign, started at an amount: the wallet's dollars from Home. */
export function putToWorkHref(usd: number, add = false): string {
  return `${PLAN_ROUTES.sign}?${add ? "add=1&" : ""}usd=${usd}`;
}

/** The id of the signed-promise moment (MOMENTS.firstSignature in shared/track-copy.ts). */
const PROMISE_SIGNED = "first-signature";

/**
 * The Goal tab's one button follows what the user has really done:
 * no goal: set it. A goal and nothing chosen or signed: see the plan. A plan chosen (or the promise
 * signed) and no deposit (or only the "$1 to try"): an empty wallet adds money, a wallet with
 * dollars puts them to work, an unread one makes the first deposit. A deposit made: add this month's amount, or
 * see the progress once this month is kept. It never points back at the plan after a deposit.
 */
export function goalStep(state: GoalStepState, now: Date = new Date(), t?: Tr): { kind: GoalStepKind; label: string; href: string } {
  const words = (t?.copy.plan ?? PLAN_COPY).home;
  if (!state.goal) return { kind: "set-goal", label: words.setGoal, href: "/goal/edit" };
  const receipts = state.receipts ?? [];
  const deposited = (state.firstDepositDay ?? null) !== null || hasDeposit(receipts) || vaultHolds(state.vaultUsd);
  if (deposited && !trialOnly(receipts)) {
    if ((state.depositMonths ?? []).includes(addMonths(now, 0))) return { kind: "see-progress", label: words.seeProgress, href: PLAN_ROUTES.track };
    const currency = state.currency ?? "USD";
    const monthly = monthlyAmount(state.target, currency === "USD" ? (state.lastReading?.savedUsd ?? 0) : 0, monthsLeft(state.goalBy ?? null, now));
    const month = (t?.copy.dates ?? DATE_WORDS).months[now.getMonth()];
    const amount = monthly !== null && monthly > 0 ? (t ? formatAmount(monthly, currency, t.locale) : formatMoney(monthly, currency)) : null;
    const label = amount !== null ? words.addMonth(month, amount) : words.addToPlan;
    return { kind: "add-month", label, href: `${PLAN_ROUTES.sign}?add=1` };
  }
  const started = deposited || (state.moments ?? []).includes(PROMISE_SIGNED) || (state.profile ?? null) !== null;
  if (!started) return { kind: "see-plan", label: words.seePlan, href: PLAN_ROUTES.plan };
  // A plan is chosen: the wallet decides. Empty: add money. Dollars in it: put them to work.
  const wallet = state.walletUsdc ?? null;
  if (wallet !== null && wallet < 0.01) return { kind: "add-money", label: words.addMoney, href: MONEY_ROUTES.add };
  if (wallet !== null) {
    const dollars = walletDollars(wallet, t);
    return { kind: "put-to-work", label: words.putToWork(dollars.label), href: putToWorkHref(dollars.usd) };
  }
  return { kind: "first-deposit", label: words.firstDeposit, href: PLAN_ROUTES.sign };
}

/**
 * The Goal tab's primary button. Before saving has started it is goalStep's. Once it has, it is
 * "Put my $X to work" (Sign, at the wallet's dollars) while the wallet holds any, else "Add money",
 * which always opens Add money and never Sign (friction audit, 12 Dec 2026).
 */
export function homePrimary(state: GoalStepState, now: Date = new Date(), t?: Tr): { label: string; href: string } {
  const words = (t?.copy.plan ?? PLAN_COPY).home;
  const step = goalStep(state, now, t);
  if (step.kind !== "add-month" && step.kind !== "see-progress") return { label: step.label, href: step.href };
  const wallet = state.walletUsdc ?? null;
  if (wallet !== null && wallet >= 0.01) {
    const dollars = walletDollars(wallet, t);
    return { label: words.putToWork(dollars.label), href: putToWorkHref(dollars.usd, true) };
  }
  return { label: words.addMoney, href: MONEY_ROUTES.add };
}

export function nextStep(state: GoalStepState, now: Date = new Date()): { label: string; href: string } {
  const { label, href } = goalStep(state, now);
  return { label, href };
}
