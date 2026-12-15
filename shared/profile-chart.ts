// The profiles chart's numbers, pure. The deposits are the same under every profile, so the whole
// balance drew three lines on top of each other (they differ by a few percent of the total). The
// chart shows the interest ON TOP of what you put in instead, which is where the profiles differ.
import { lumpSeries, projectSeries } from "./dream";
import type { Tr } from "./i18n/catalog";
import { formatAmount } from "./i18n/format";
import { PROFILE_IDS, PROFILES, profileRatePct, type Example, type ProfileId } from "./profiles";
import { atUsdcPrice } from "./usdc-today";
import type { VaultRates } from "./vault";

/**
 * The example's month-by-month values at one yearly rate, in dollars at today's USDC price
 * (CoinGecko) when it was read: the amount is held as USDC, so its dollar value is USDC x price.
 */
export function exampleSeries(example: Example, yearlyPct: number, usdcUsd: number | null = null): number[] {
  const usdc = example.kind === "monthly" ? projectSeries(example.monthly, example.months, yearlyPct) : lumpSeries(example.amount, example.months, yearlyPct);
  return atUsdcPrice(usdc, usdcUsd);
}

export type InterestLine = { id: ProfileId; label: string; values: number[] };

/** One line per profile with a read rate: the interest on top of the deposits, month by month. */
export function interestLines(example: Example, rates: VaultRates | null | undefined, usdcUsd: number | null = null, t?: Tr): InterestLine[] {
  const putIn = exampleSeries(example, 0, usdcUsd);
  return PROFILE_IDS.flatMap((id) => {
    const pct = profileRatePct(id, rates);
    if (pct === null) return [];
    const values = exampleSeries(example, pct, usdcUsd).map((v, i) => Math.max(0, Math.round((v - (putIn[i] ?? 0)) * 100) / 100));
    return [{ id, label: t ? t.copy.plan.profiles.names[id] : PROFILES[id].name, values }];
  });
}

/** The profile chart's words, in English (collected as en.home.profileChart). */
export const PROFILE_CHART_COPY = {
  summary: (putIn: string, tops: string) => `You put in ${putIn}. On top, at past rates: ${tops}.`,
  interestTitle: "Interest on top of what you put in",
  today: "Today",
  months: (months: number) => `${months} months`,
  interest: "Interest",
  reading: "Reading the vaults' rates on Kamino…",
  unread: "Kamino's rates could not be read right now, so there is no chart.",
  ratesRead: (at: string) => `rates read ${at}`,
  monthlyWhat: (amount: string) => `${amount} a month`,
  lumpWhat: (amount: string) => `${amount} put in once`,
  chartA11y: (what: string, months: number, pastRates: string) =>
    `What ${what} would earn on top, over ${months} months, under each profile, at each one's rate over the last 90 days. ${pastRates}`,
  simulate: "Simulate",
  simulateMonth: "Simulate: a month",
  other: "$ other",
  monthlyA11y: "Monthly amount to simulate, in dollars",
  monthsLabel: "Months",
  suggestion: "Plunko's suggestion",
  inside: "What's inside",
  insideA11y: (name: string) => `What's inside ${name}`,
  rateUnread: "Rate not read yet",
} as const;

/** "You put in $1,008. On top, at past rates: Conservative +$22 · Balanced +$31 · Aggressive +$40." */
export function interestSummary(example: Example, lines: InterestLine[], usdcUsd: number | null = null, t?: Tr): string | null {
  if (lines.length === 0) return null;
  const putIn = exampleSeries(example, 0, usdcUsd);
  const money = (v: number) => (t ? formatAmount(Math.round(v), "USD", t.locale) : formatAmount(Math.round(v), "USD", "en"));
  const tops = lines.map((line) => `${line.label} +${money(line.values[line.values.length - 1] ?? 0)}`).join(" · ");
  return (t?.copy.home.profileChart ?? PROFILE_CHART_COPY).summary(money(putIn[putIn.length - 1] ?? 0), tops);
}
