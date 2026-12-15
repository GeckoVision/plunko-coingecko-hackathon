// The numbers behind a split of the two dollar vaults. Pure. The rates are Kamino's own
// (kobby.vaultRates): past rates, never a promise. The instant figures are kobby.vaultInstant's.
// The splits themselves are the three profiles (shared/profiles.ts).
import { MAX_HIGHER_PCT, planPart } from "./best-fit";
import type { Tr } from "./i18n/catalog";

/** The example sum a basket is shown for. */
export const MIX_EXAMPLE_USD = 1_000;

/** The yearly rate of vault money split `higherPct` / the rest, in percent. Clamped to the cap. */
export function blendedRatePct(higherPct: number, steadyPct: number, higherRatePct: number): number {
  const share = Math.max(0, Math.min(MAX_HIGHER_PCT, higherPct)) / 100;
  return steadyPct * (1 - share) + higherRatePct * share;
}

/** What `amountUsd` would earn in one month at a yearly rate, simple interest (rate / 12). */
export function monthlyEarningsUsd(amountUsd: number, yearlyPct: number): number {
  return (amountUsd * yearlyPct) / 100 / 12;
}

/**
 * How much of `amountUsd`, split by `higherPct`, could come out instantly now: each vault's slice,
 * capped at what that vault could pay out. Null when a reading the split needs is missing.
 */
export function mixInstantUsd(amountUsd: number, higherPct: number, steadyInstantUsd: number | null, higherInstantUsd: number | null): number | null {
  const higher = (amountUsd * Math.max(0, Math.min(MAX_HIGHER_PCT, higherPct))) / 100;
  const steady = amountUsd - higher;
  if (steady > 0 && steadyInstantUsd === null) return null;
  if (higher > 0 && higherInstantUsd === null) return null;
  return Math.min(steady, steadyInstantUsd ?? 0) + Math.min(higher, higherInstantUsd ?? 0);
}

/** One line on how a split with this higher-yield share can lose money. Never says it cannot. */
export function mixLoseLine(higherPct: number): string {
  if (higherPct <= 0) return `It can lose: ${lower(planPart("steady").howLose)}`;
  return "It can lose: unpaid loans in either vault, or a hack. The higher-yield part also depends on borrowers and assets outside the blockchain, and its withdrawals can wait in a queue.";
}

function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * The line a split with a higher part always carries: what that part is for, and that nobody can
 * say how long its queue takes. `goalMonth` is the goal's month as words ("June 2027"), or null.
 */
export function mixWaitLine(goalMonth: string | null, t?: Tr): { lead: string; rest: string } {
  const words = t?.copy.parts.wait ?? MIX_WAIT_WORDS;
  return { lead: goalMonth ? words.before(goalMonth) : words.soon, rest: words.rest };
}

/** mixWaitLine's words in English (collected as en.parts.wait). */
export const MIX_WAIT_WORDS = {
  before: (month: string) => `The higher part is for money you will not need before ${month}.`,
  soon: "The higher part is for money you will not need soon.",
  rest: "A withdrawal from it can wait in a queue until loans are repaid. Plunko cannot tell you how long.",
};

/** "4.4%": a rate with one decimal. */
export function ratePctLabel(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

/** Who runs each of the two vaults, steady first, then higher yield. */
export function mixRunBy(): { label: string; line: string }[] {
  return (["steady", "higher"] as const).flatMap((id) => {
    const line = planPart(id).runBy;
    return line ? [{ label: id === "steady" ? "Steady" : "Higher yield", line }] : [];
  });
}

/** The note under the chooser: rates are past rates, and whose they are. */
export const MIX_RATES_NOTE = "Rates are Kamino's own for each vault, after the vault's fee. They change every day and are past rates, not a promise.";
