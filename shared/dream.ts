// The dream preview and the goal's own sentences (warm copy, 9 Dec 2026). Pure, no React.
// Welcome and the empty Goal tab open on a dream the user taps, with its monthly step and what
// the suggested mix did on real past days, before any wallet. Every figure here counts only
// what the user puts in, except the one line that says what a PAST rate would have added, which
// carries its rate, its date and the words "not a promise".
import type { Split } from "./best-fit";
import { addMonths, dayLabel, formatMoney, goalPhrase, monthLabel, monthlyAmount, type Currency, type GoalKind } from "./goals";
import type { VaultRates } from "./vault";
import { formatAmount, formatPercent } from "./i18n/format";
import type { Tr } from "./i18n/catalog";

export interface DreamPreset {
  kind: GoalKind;
  /** Example target, in dollars. */
  target: number;
  /** Example length, in months. */
  months: number;
}

/** The example each dream chip fills the preview with. The user changes both on the next screen. */
export const DREAM_PRESETS: Readonly<Record<GoalKind, DreamPreset>> = Object.freeze({
  school: { kind: "school", target: 600, months: 3 },
  yearend: { kind: "yearend", target: 800, months: 12 },
  housing: { kind: "housing", target: 3000, months: 12 },
  trip: { kind: "trip", target: 1500, months: 18 },
  phone: { kind: "phone", target: 800, months: 12 },
  reserve: { kind: "reserve", target: 500, months: 6 },
  own: { kind: "own", target: 1500, months: 18 },
});

export const DREAM_COPY = {
  heading: "What are you saving for?",
  example: "Example · you change it next",
  contributionsOnly: "This counts only what you put in.",
  contributionsOnlyWhy: "This counts only what you put in. Interest is not counted, because rates change every day.",
  needAmount: "Add an amount and Plunko shows your monthly step.",
  needMonth: "Pick a month and Plunko shows your monthly step.",
  /** interestLine's sentence: the rate, the day it was read, and what it would add. */
  interest: (pct: string, read: string, amount: string) =>
    `At the last 90 days' rate (about ${pct} a year, read ${read}), interest would add about ${amount}. That is the past, not a promise.`,
} as const;

/** The goal's own name, trimmed, or null. */
function ownName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
}

/**
 * "$84 a month gets you to Lisbon by June 2027." The verb follows the dream; a goal with a name
 * uses the name. It says what the monthly step reaches counting only what is put in, so it is
 * arithmetic, not a forecast.
 */
export function dreamLine(input: { kind: GoalKind | null; name?: string | null; monthly: number; currency: Currency; goalBy: string }, t?: Tr): string {
  // Portuguese and Spanish say it one way for every goal ("US$ 84 por mês: a sua viagem até junho
  // de 2027."); English keeps its verbs per goal below.
  if (t && t.locale !== "en") {
    return t.copy.planCard.dreamReach(
      formatAmount(input.monthly, input.currency, t.locale),
      goalPhrase(input.kind, input.name, t.copy.goalPhrase),
      monthLabel(input.goalBy, t.copy.dates),
    );
  }
  const amount = formatMoney(input.monthly, input.currency);
  const by = monthLabel(input.goalBy);
  const name = ownName(input.name);
  if (name) {
    const verb = input.kind === "phone" ? "pays for" : "gets you to";
    return `${amount} a month ${verb} ${name} by ${by}.`;
  }
  switch (input.kind) {
    case "school":
      return `${amount} a month covers your school costs by ${by}.`;
    case "yearend":
      return `${amount} a month covers your year-end costs by ${by}.`;
    case "housing":
      return `${amount} a month builds your housing deposit by ${by}.`;
    case "trip":
      return `${amount} a month gets you to your trip by ${by}.`;
    case "phone":
      return `${amount} a month pays for your phone by ${by}.`;
    case "reserve":
      return `${amount} a month builds your reserve by ${by}.`;
    default:
      return `${amount} a month reaches your goal by ${by}.`;
  }
}

/** "$1,500 in 18 months. This counts only what you put in." */
export function dreamSubLine(target: number, currency: Currency, months: number): string {
  return `${formatMoney(target, currency)} in ${months} ${months === 1 ? "month" : "months"}. ${DREAM_COPY.contributionsOnly}`;
}

/**
 * A buy-once backtest scales in a straight line, so the bundled $1,000 snapshot can be shown for
 * any example amount. Rounded to cents.
 */
export function scaleBacktest(example: { startValue: number; endValue: number }, amount: number): { startValue: number; endValue: number } {
  if (!(example.startValue > 0) || !Number.isFinite(amount) || amount <= 0) return { startValue: example.startValue, endValue: example.endValue };
  return { startValue: amount, endValue: Math.round(((amount * example.endValue) / example.startValue) * 100) / 100 };
}

export interface DreamPreview {
  kind: GoalKind;
  target: number;
  months: number;
  /** "YYYY-MM". */
  goalBy: string;
  monthly: number;
  /** "$84 a month gets you to your trip by June 2027." */
  line: string;
  /** "$1,500 in 18 months. This counts only what you put in." */
  sub: string;
  /** The bundled snapshot scaled to the example target. */
  backtest: { startValue: number; endValue: number };
}

/** Everything the preview card shows for one dream, from the preset, today's month and the snapshot. */
export function dreamPreview(kind: GoalKind, now: Date, example: { startValue: number; endValue: number }): DreamPreview {
  const preset = DREAM_PRESETS[kind];
  const goalBy = addMonths(now, preset.months);
  const monthly = monthlyAmount(preset.target, 0, preset.months) ?? preset.target;
  return {
    kind,
    target: preset.target,
    months: preset.months,
    goalBy,
    monthly,
    line: dreamLine({ kind, monthly, currency: "USD", goalBy }),
    sub: dreamSubLine(preset.target, "USD", preset.months),
    backtest: scaleBacktest(example, preset.target),
  };
}

// ---- what a past rate would have added ------------------------------------------------------

/**
 * Interest on equal monthly deposits at a yearly rate, simple and stated plainly: each deposit is
 * made at its month's end and earns rate / 12 for every whole month left until the goal month.
 * So the first of `months` deposits earns for months - 1 months and the last earns nothing:
 *   monthly * (rate / 12) * months * (months - 1) / 2
 * Null when there is nothing to work out (no deposit, under two months, or a rate at or below 0).
 */
export function projectedInterest(monthly: number | null, months: number | null, yearlyPct: number | null): number | null {
  if (monthly === null || months === null || yearlyPct === null) return null;
  if (!Number.isFinite(monthly) || !Number.isFinite(months) || !Number.isFinite(yearlyPct)) return null;
  if (!(monthly > 0) || months < 2 || !(yearlyPct > 0)) return null;
  const interest = (monthly * (yearlyPct / 100 / 12) * months * (months - 1)) / 2;
  return interest > 0 ? interest : null;
}

/**
 * The same rule month by month, for a chart: values[k] is what the user holds after the k-th
 * monthly deposit (values[0] is 0, before any). Deposit j earns rate / 12 for each whole month after
 * it, so values[k] = monthly * k + monthly * (rate / 12) * k * (k - 1) / 2, and the last value's
 * interest equals projectedInterest(monthly, months, yearlyPct). Simple interest, no compounding,
 * so the line never claims more than the stated rule. Empty when there is nothing to draw.
 */
export function projectSeries(monthly: number, months: number, yearlyPct: number): number[] {
  if (![monthly, months, yearlyPct].every(Number.isFinite) || monthly <= 0 || months < 1 || yearlyPct < 0) return [];
  const steps = Math.min(600, Math.round(months));
  const perMonth = yearlyPct / 100 / 12;
  return Array.from({ length: steps + 1 }, (_, k) => Math.round((monthly * k + (monthly * perMonth * k * (k - 1)) / 2) * 100) / 100);
}

/** A sum put in once and held, month by month at simple interest: values[k] = amount * (1 + rate / 12 * k). */
export function lumpSeries(amount: number, months: number, yearlyPct: number): number[] {
  if (![amount, months, yearlyPct].every(Number.isFinite) || amount <= 0 || months < 1 || yearlyPct < 0) return [];
  const steps = Math.min(600, Math.round(months));
  const perMonth = yearlyPct / 100 / 12;
  return Array.from({ length: steps + 1 }, (_, k) => Math.round(amount * (1 + perMonth * k) * 100) / 100);
}

/**
 * The last 90 days' yearly rate of a split, weighted by its parts, from Kamino's own figures
 * (kobby.vaultRates). Null when the rates could not be read, or when the split holds anything
 * that is not one of the two dollar vaults: kept USDC earns nothing and staked SOL has no dollar
 * rate, so a single percentage would mislead.
 */
export function splitRate90dPct(split: Pick<Split, "parts">, rates: VaultRates | null | undefined): number | null {
  if (!rates || !rates.ok || split.parts.length === 0) return null;
  let total = 0;
  let pct = 0;
  for (const part of split.parts) {
    if (part.id !== "steady" && part.id !== "higher") return null;
    const rate = rates.parts[part.id]?.last90dPct;
    if (typeof rate !== "number" || !Number.isFinite(rate)) return null;
    total += part.pct;
    pct += part.pct * rate;
  }
  return total > 0 ? pct / total : null;
}

function interestMoney(value: number, t?: Tr): string {
  const rounded = value >= 1 ? Math.round(value) : Math.round(value * 100) / 100;
  return t ? formatAmount(rounded, "USD", t.locale) : formatMoney(rounded, "USD");
}

/**
 * "At the last 90 days' rate (about 4.4% a year, read 9 Dec 2026), interest would add about $47.
 * That is the past, not a promise." Null whenever a piece is missing, so the screen then shows
 * only the contributions line. Dollar goals only: the rate is a rate on dollars.
 */
export function interestLine(input: {
  currency: Currency;
  monthly: number | null;
  months: number | null;
  ratePct: number | null;
  /** ISO time the rates were read. */
  readAt: string | null | undefined;
}, t?: Tr): string | null {
  if (input.currency !== "USD" || !input.readAt) return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(input.readAt)) return null;
  const read = dayLabel(input.readAt, true, t?.copy.dates);
  const interest = projectedInterest(input.monthly, input.months, input.ratePct);
  if (interest === null || input.ratePct === null || interest < 0.005) return null;
  const pct = t ? formatPercent(input.ratePct, t.locale) : `${input.ratePct.toFixed(1)}%`;
  return (t ? t.copy.onboarding.dream.interest : DREAM_COPY.interest)(pct, read, interestMoney(interest, t));
}
