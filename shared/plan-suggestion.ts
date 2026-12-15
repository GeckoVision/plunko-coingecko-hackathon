// The plan screen's decision-first layout (UX review, 11 Dec 2026). One recommendation card leads:
// Plunko's suggestion, Steady dollars, with its past 90-day rate, what the user's own example
// reaches by the goal date at that rate, and the one primary button. The other profiles sit behind
// "Explore a higher return", and the chart behind "See the projection". Pure, no React.
import { PART_LABEL, todayLine } from "./plan";
import { PROFILE_IDS, PROFILES, aboutRateLine, exampleLine, holdsHigher, profileRatePct, profileSplit, type Example, type ProfileId } from "./profiles";
import type { VaultRates } from "./vault";
import type { Tr } from "./i18n/catalog";

/** The suggestion card's fixed words. The headline is the plain name; the vault's own title and its manager's details stay in Details. */
export const SUGGESTION_COPY = Object.freeze({
  eyebrow: "Plunko's suggestion",
  name: PART_LABEL.steady,
  what: "Steady dollars: a conservative dollar lending fund, managed by Steakhouse on Kamino.",
  out: "Usually out the same day",
  lose: "Can lose money",
  explore: "Explore a higher return",
  exploreHint: "These paid more in the past, and a withdrawal from them can wait in a queue.",
  projection: "See the projection",
});

/** The suggestion card's sentences, in English (collected as en.plan.suggestion with SUGGESTION_COPY). */
export const SUGGESTION_LINES = {
  /** "About 4.4% a year over the last 90 days". */
  over90: (about: string) => `${about} over the last 90 days`,
  choose: (name: string) => `Choose ${name}`,
  pickOne: "Pick one above",
} as const;

/** "Today: 2.8%. It changes every day; past rates are not a promise." A second line, never in parentheses. */
export function todayRateLine(todayPct: number | null, t?: Tr): string | null {
  if (todayPct === null || !Number.isFinite(todayPct)) return null;
  return todayLine(todayPct, t);
}

/** The profile's rate today, weighted by its split like the 90-day figure; null when unread. */
export function profileTodayPct(id: ProfileId, rates: VaultRates | null | undefined): number | null {
  if (!rates || !rates.ok) return null;
  let sum = 0;
  for (const part of profileSplit(id).parts) {
    if (part.id !== "steady" && part.id !== "higher") return null;
    const today = rates.parts[part.id]?.todayPct;
    if (today === undefined || !Number.isFinite(today)) return null;
    sum += (today * part.pct) / 100;
  }
  return sum;
}

export interface SuggestionCard {
  profile: ProfileId;
  name: string;
  /** "About 4.4% a year over the last 90 days", or null before Kamino answers. */
  rate: string | null;
  /** The second line: today's rate and that it is not a promise; null when unread. */
  today: string | null;
  /** What the example reaches at that rate, by the goal date when there is one; null when unread. */
  atGoal: string | null;
  button: string;
}

/** Everything the recommendation card shows, from the suggested profile and the live rates. */
export function suggestionCard(input: { profile: ProfileId; rates: VaultRates | null | undefined; example: Example; goalBy: string | null }, t?: Tr): SuggestionCard {
  const pct = profileRatePct(input.profile, input.rates);
  const about = aboutRateLine(pct, t);
  const words = t?.copy.plan.suggestion ?? { ...SUGGESTION_COPY, ...SUGGESTION_LINES };
  return {
    profile: input.profile,
    name: words.name,
    rate: about ? words.over90(about) : null,
    today: todayRateLine(profileTodayPct(input.profile, input.rates), t),
    atGoal: exampleLine(input.example, pct, input.example.kind === "monthly" ? input.goalBy : null, t),
    button: words.choose(words.name),
  };
}

/** The profiles behind "Explore a higher return": every one but the suggestion, in order. */
export function exploreProfiles(suggested: ProfileId): ProfileId[] {
  return PROFILE_IDS.filter((id) => id !== suggested);
}

/**
 * The profile picked inside Explore: the user's tap, else the profile already in force when it
 * holds the higher part (a saver who chose Balanced before sees it picked). Null: nothing picked.
 */
export function exploreSelection(picked: ProfileId | null, current: ProfileId): ProfileId | null {
  if (picked !== null) return picked;
  return holdsHigher(current) ? current : null;
}

/** Explore starts open only for a saver whose profile in force is not the suggestion. */
export function exploreOpenAtStart(current: ProfileId, suggested: ProfileId): boolean {
  return current !== suggested;
}

/** The secondary button inside Explore: "Choose Balanced", or a prompt until a card is picked. */
export function exploreButtonLabel(selected: ProfileId | null, t?: Tr): string {
  const words = t?.copy.plan.suggestion ?? SUGGESTION_LINES;
  const name = t ? t.copy.plan.profiles.names[selected ?? "conservative"] : PROFILES[selected ?? "conservative"].name;
  return selected ? words.choose(name) : words.pickOne;
}
