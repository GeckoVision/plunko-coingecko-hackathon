// "Before you choose Higher yield" (R1-c, Figma 3b, 11 Dec 2026): the screen every profile with a
// higher-yield part passes through before it is chosen. The safe choice is the main button; the
// higher choice needs a tick. A goal under six months away gets the "Short goal" pill. Pure, no React.
import type { ProfileId } from "./profiles";
import type { Tr } from "./i18n/catalog";

/** Figma 3b's note: "A goal under six months away gets the extra warning." */
export const SHORT_GOAL_MONTHS = 6;

export const HIGHER_WARNING_ROUTE = "/plan/higher";

export const HIGHER_WARNING_COPY = Object.freeze({
  title: "Before you choose Higher yield",
  heading: "Your money may not come out on your date.",
  tick: "I understand my money may be late for my date.",
  keep: "Keep Conservative",
  anyway: "Choose it anyway",
  shortGoal: "Short goal",
});

/**
 * The warning body from Kamino's live reading: the share of the vault lent out, rounded down to a
 * whole percent so it never overstates what can come out. Without a reading it says "most of".
 */
/** The warning's sentences, in English (collected as en.higher with HIGHER_WARNING_COPY). */
export const HIGHER_LINES = {
  tail: "A withdrawal can wait in a queue until loans are repaid. Plunko cannot tell you how long.",
  most: "Most of this vault is lent out.",
  /** "About 87% of this vault is lent out right now." */
  lent: (pct: number) => `About ${pct}% of this vault is lent out right now.`,
  thisMonth: "Your goal date is this month.",
  inMonths: (months: number) => `Your goal date is in ${months} month${months === 1 ? "" : "s"}.`,
  /** The Kamino credit line under the reading: "read 6 Dec 2026, 07:52 UTC". */
  read: (when: string) => `read ${when}`,
} as const;

export function lentOutLine(reading: { instantUsd: number; tvlUsd: number } | null, t?: Tr): string {
  const words = t?.copy.higher ?? HIGHER_LINES;
  if (!reading || !Number.isFinite(reading.instantUsd) || !Number.isFinite(reading.tvlUsd) || !(reading.tvlUsd > 0)) {
    return `${words.most} ${words.tail}`;
  }
  const lent = Math.max(0, Math.min(100, Math.floor((1 - reading.instantUsd / reading.tvlUsd) * 100)));
  return `${words.lent(lent)} ${words.tail}`;
}

/** "Your goal date is in 2 months." with the pill under six months; nothing without a date. */
export function goalDateLine(months: number | null, t?: Tr): { line: string; short: boolean } | null {
  if (months === null || !Number.isFinite(months)) return null;
  const words = t?.copy.higher ?? HIGHER_LINES;
  const whole = Math.max(0, Math.round(months));
  const line = whole === 0 ? words.thisMonth : words.inMonths(whole);
  return { line, short: whole < SHORT_GOAL_MONTHS };
}

/** The href for the warning, carrying the profile the saver picked. */
export function higherWarningHref(profile: ProfileId): string {
  return `${HIGHER_WARNING_ROUTE}?profile=${profile}`;
}

/** Only a real profile id passes through the route's parameter. */
export function profileParam(value: unknown, ids: readonly ProfileId[]): ProfileId | null {
  return typeof value === "string" && (ids as readonly string[]).includes(value) ? (value as ProfileId) : null;
}
