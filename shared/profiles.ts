// The three profiles (founder rulings, 9 Dec 2026 evening). One choice replaces the long path and
// the 0/30/50 mix: Conservative = all in the steady vault, Balanced = half and half, Aggressive =
// all in the higher-yield vault. JitoSOL is in no profile; its swap stays under Learn -> Advanced.
// Plunko suggests Conservative for every goal (control story, 10 Dec 2026): money saved for a date
// must not sit where it can wait in a queue when the date comes. Balanced and Aggressive are the
// user's own choice, with the queue said on their cards. Every rate is Kamino's own last-90-days figure, read live and dated,
// and every figure built from it is a past rate, not a promise. Pure, no React.
import { formatMoney, monthLabel } from "./goals";
import { formatAmount, formatPercent } from "./i18n/format";
import type { Tr } from "./i18n/catalog";
import type { PlanPartId, Split } from "./best-fit";
import { splitRate90dPct } from "./dream";
import type { VaultRates } from "./vault";

export const PROFILE_IDS = Object.freeze(["conservative", "balanced", "aggressive"] as const);
export type ProfileId = (typeof PROFILE_IDS)[number];

export interface Profile {
  id: ProfileId;
  name: string;
  /** The share of the money in the higher-yield vault. */
  higherPct: 0 | 50 | 100;
  /** One line under the name, about 12 words. */
  line: string;
  /** A tiny icon for the card and the chart's legend. */
  icon: "leaf-outline" | "git-compare-outline" | "trending-up-outline";
}

export const PROFILES: Readonly<Record<ProfileId, Profile>> = Object.freeze({
  conservative: {
    id: "conservative",
    name: "Conservative",
    higherPct: 0,
    line: "All in Steady dollars. It usually comes out the same day.",
    icon: "leaf-outline",
  },
  balanced: {
    id: "balanced",
    name: "Balanced",
    higherPct: 50,
    line: "Half Steady dollars, half Higher yield. That half can wait to come out.",
    icon: "git-compare-outline",
  },
  aggressive: {
    id: "aggressive",
    name: "Aggressive",
    higherPct: 100,
    line: "All in Higher yield. Taking it out can wait in a queue.",
    icon: "trending-up-outline",
  },
});

export function isProfileId(value: unknown): value is ProfileId {
  return PROFILE_IDS.includes(value as ProfileId);
}

/** The profile's split, in the same shape every path rule reads (steady first, then higher). */
export function profileSplit(id: ProfileId): Split {
  const higher = PROFILES[id].higherPct;
  const parts: Split["parts"] = [];
  if (higher < 100) parts.push({ id: "steady", pct: 100 - higher });
  if (higher > 0) parts.push({ id: "higher", pct: higher });
  return { parts, why: PROFILES[id].line };
}

/** True when the profile holds the higher-yield vault: its queue line shows and Sign asks for the tick. */
export function holdsHigher(id: ProfileId): boolean {
  return PROFILES[id].higherPct > 0;
}

/** The parts a profile holds, steady first. */
export function profileParts(id: ProfileId): PlanPartId[] {
  return profileSplit(id).parts.map((p) => p.id);
}

/**
 * Plunko's suggestion: Conservative, whatever the date. Money saved for a date should be ready on
 * the date, and the higher-yield vault can make a withdrawal wait in a queue. The months stay in
 * the signature so callers keep passing the goal's length if the rule ever depends on it again.
 */
export function suggestedProfile(_months: number | null): ProfileId {
  return "conservative";
}

/**
 * The profile a record saved before profiles had: its higher-yield share. 0 was "All steady"; 30
 * and 50 were the two mixes with a higher part, and both become Balanced. Anything else (no
 * choice, an unknown share) is null: Plunko's suggestion.
 */
export function profileFromHigherPct(value: unknown): ProfileId | null {
  if (value === 0) return "conservative";
  if (value === 30 || value === 50) return "balanced";
  return null;
}

export interface ChosenProfile {
  id: ProfileId;
  suggested: ProfileId;
  /** True while the user has not chosen a profile of their own. */
  isSuggestion: boolean;
}

/** The profile every screen uses: the user's own choice, else Plunko's suggestion for the goal's length. */
export function chosenProfile(stored: ProfileId | null | undefined, months: number | null): ChosenProfile {
  const suggested = suggestedProfile(months);
  const own = isProfileId(stored) ? stored : null;
  return { id: own ?? suggested, suggested, isSuggestion: own === null || own === suggested };
}

/** The profile's yearly rate over the last 90 days, from Kamino's own figures; null when unread. */
export function profileRatePct(id: ProfileId, rates: VaultRates | null | undefined): number | null {
  return splitRate90dPct(profileSplit(id), rates);
}

/** "About 4.4% a year" or, before Kamino answers, null. */
export function aboutRateLine(pct: number | null, t?: Tr): string | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  return t ? t.copy.plan.profiles.aboutRate(formatPercent(pct, t.locale)) : PROFILE_LINES.aboutRate(`${pct.toFixed(1)}%`);
}

/**
 * The plan screen's sentences with a number or a date in them, in English. The catalog collects
 * them (en.plan.profiles) next to PLAN_SCREEN_COPY's fixed words.
 */
export const PROFILE_LINES = {
  /** The three profiles' names and their one line, as the cards say them. */
  names: { conservative: PROFILES.conservative.name, balanced: PROFILES.balanced.name, aggressive: PROFILES.aggressive.name } as Record<ProfileId, string>,
  lines: { conservative: PROFILES.conservative.line, balanced: PROFILES.balanced.line, aggressive: PROFILES.aggressive.line } as Record<ProfileId, string>,
  aboutRate: (pct: string) => `About ${pct} a year`,
  /** "Plunko suggests one plan for your dollars until March 2027. You decide." */
  intro: (date: string) => `Plunko suggests one plan for your dollars until ${date}. You decide.`,
  yourDate: "your date",
  /** "$1,000 for 12 months → about $1,044". */
  lump: (amount: string, months: number, end: string) => `${amount} for ${months} ${months === 1 ? "month" : "months"} → about ${end}`,
  /** "Your $167/month → about $3,1xx by June 2027". */
  monthly: (amount: string, end: string, when: string) => `Your ${amount}/month → about ${end} ${when}`,
  byMonth: (month: string) => `by ${month}`,
  inMonths: (months: number) => `in ${months} ${months === 1 ? "month" : "months"}`,
} as const;

/** The label every rate figure carries. */
export const PAST_RATES_LABEL = "Past rates, not a promise";

/** The plan screen's words (Figma wireframes, 11 Dec 2026; heading from the UX review the same day). */
export const PLAN_SCREEN_COPY = Object.freeze({
  step: "Choose a plan",
  heading: "Choose how your money is saved",
  footer: `${PAST_RATES_LABEL}.`,
});

/** "Plunko suggests one plan for your dollars until March 2027. You decide." or, with no date yet, "until your date". */
export function planIntro(dateLabel: string | null, t?: Tr): string {
  const words = t?.copy.plan.profiles ?? PROFILE_LINES;
  return words.intro(dateLabel ?? words.yourDate);
}

// ---- the example every screen gives -------------------------------------------------------

/** When the goal gives no monthly amount, the example is $1,000 held for 12 months. */
export const EXAMPLE_LUMP_USD = 1_000;
export const EXAMPLE_MONTHS = 12;

export type Example =
  /** The user's own monthly step over their own months, deposited at each month's end. */
  | { kind: "monthly"; monthly: number; months: number }
  /** A sum put in once and held. */
  | { kind: "lump"; amount: number; months: number };

/**
 * The example for a screen: the user's own monthly amount and months when both are known and the
 * goal is in dollars (the rates are rates on dollars), else $1,000 for 12 months.
 */
export function exampleFor(input: { currency: string; monthly: number | null; months: number | null }): Example {
  const { monthly, months } = input;
  if (input.currency === "USD" && monthly !== null && monthly > 0 && months !== null && months >= 1) {
    return { kind: "monthly", monthly, months: Math.min(600, Math.round(months)) };
  }
  return { kind: "lump", amount: EXAMPLE_LUMP_USD, months: EXAMPLE_MONTHS };
}

/** What a sum held `months` at a yearly rate earns, simple interest (rate / 12 a month). */
export function lumpInterest(amount: number, months: number, yearlyPct: number): number {
  if (![amount, months, yearlyPct].every(Number.isFinite) || amount <= 0 || months <= 0 || yearlyPct <= 0) return 0;
  return amount * (yearlyPct / 100 / 12) * months;
}

/** "$1,044": whole dollars from $100 up, cents below. */
export function roundMoney(value: number, t?: Tr): string {
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
  return t ? formatAmount(rounded, "USD", t.locale) : formatMoney(rounded, "USD");
}

/**
 * The example as one line: "Your $167/month → about $3,1xx by June 2027" or "$1,000 for 12
 * months → about $1,044". Null until the rate is read, so no screen shows a number Plunko made up.
 */
export function exampleLine(example: Example, yearlyPct: number | null, goalBy: string | null = null, t?: Tr): string | null {
  if (yearlyPct === null || !Number.isFinite(yearlyPct)) return null;
  const words = t?.copy.plan.profiles ?? PROFILE_LINES;
  if (example.kind === "lump") {
    const end = example.amount + lumpInterest(example.amount, example.months, yearlyPct);
    return words.lump(roundMoney(example.amount, t), example.months, roundMoney(end, t));
  }
  const end = projectedEnd(example.monthly, example.months, yearlyPct);
  const when = goalBy ? words.byMonth(monthLabel(goalBy, t?.copy.dates)) : words.inMonths(example.months);
  return words.monthly(roundMoney(example.monthly, t), roundMoney(end, t), when);
}

/** The last value of the monthly projection (shared/dream.ts projectSeries' rule, closed form). */
function projectedEnd(monthly: number, months: number, yearlyPct: number): number {
  return monthly * months + (monthly * (yearlyPct / 100 / 12) * months * (months - 1)) / 2;
}

/** "+$44": what the example earns, on its own. */
export function exampleGain(example: Example, yearlyPct: number | null): number | null {
  if (yearlyPct === null || !Number.isFinite(yearlyPct)) return null;
  if (example.kind === "lump") return lumpInterest(example.amount, example.months, yearlyPct);
  return projectedEnd(example.monthly, example.months, yearlyPct) - example.monthly * example.months;
}
