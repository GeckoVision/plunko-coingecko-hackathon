// "In reais" on Backtest: when the saver is in Brazil and the goal is not in reais, the dollar
// result is also shown the way they will live it. Pure: who is "in Brazil" and the three lines.
// The numbers come from kobby.backtest (`reais`), which reads Banco Central's PTAX and CDI.
import type { BacktestReais } from "./backtest";
import { dayLabel, formatMoney, type Currency } from "./goals";

/** What the device says about where it is. Read once in lib/device-region.ts. */
export interface RegionHints {
  /** BCP 47 tags, most preferred first ("pt-BR", "en-US"). */
  locales: readonly string[];
  /** IANA time zone ("America/Sao_Paulo"); null when the device does not say. */
  timeZone: string | null;
}

/** Brazil's IANA time zones. A phone set to English in São Paulo is still in Brazil. */
export const BRAZIL_TIME_ZONES: readonly string[] = Object.freeze([
  "America/Sao_Paulo",
  "America/Rio_Branco",
  "America/Manaus",
  "America/Porto_Velho",
  "America/Boa_Vista",
  "America/Cuiaba",
  "America/Campo_Grande",
  "America/Belem",
  "America/Santarem",
  "America/Araguaina",
  "America/Fortaleza",
  "America/Recife",
  "America/Maceio",
  "America/Bahia",
  "America/Noronha",
  "America/Eirunepe",
]);

/** True when the first locale's region is BR, or the time zone is one of Brazil's. */
export function deviceInBrazil(hints: RegionHints | null | undefined): boolean {
  if (!hints) return false;
  const first = hints.locales[0];
  if (typeof first === "string" && /[-_]BR\b/i.test(first)) return true;
  return hints.timeZone !== null && BRAZIL_TIME_ZONES.includes(hints.timeZone);
}

/**
 * Whether Backtest adds the "in reais" lines. A goal in reais already says the user is in Brazil,
 * and its backtest is in reais with the CDB first, so it needs no extra lines; for any other goal
 * the device's locale or time zone decides.
 */
export function showReaisLines(currency: Currency, hints: RegionHints | null | undefined): boolean {
  return currency !== "BRL" && deviceInBrazil(hints);
}

function signed(pct: number): string {
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
}

function reaisRate(value: number): string {
  return `R$${value.toFixed(2)}`;
}

export const REAIS_SOURCE_NOTE = "Dollar rate (PTAX) and CDI: Banco Central do Brasil. Both numbers are past results, not a promise.";

/** The three lines, in order. The CDB line is left out when the CDI series did not answer. */
export function reaisLines(reais: BacktestReais): string[] {
  // The line the saver sees uses USDC's CoinGecko price in reais when it answered; PTAX stays the official rate.
  const at = reais.fxSource === "CoinGecko" ? " (USDC at CoinGecko's price in reais)" : "";
  const lines = [`In reais${at}, this plan did ${signed(reais.planReturnPct)}.`];
  if (reais.cdbNetReturnPct !== null) {
    lines.push(`A 100% CDI CDB did about ${signed(reais.cdbNetReturnPct)} after income tax (${reais.cdbTaxRatePct}% for this length of time).`);
  }
  lines.push(`${reais.fxSource === "CoinGecko" ? "Official rate (PTAX): t" : "T"}he dollar moved between ${reaisRate(reais.usdBrlLow)} and ${reaisRate(reais.usdBrlHigh)} in this period.`);
  return lines;
}

// ---- "Why dollars, if a CDB pays more?" ------------------------------------------------------

/** A return over `days` as a yearly rate, compounded. Null under 30 days: too short to say "a year". */
export function annualisedPct(returnPct: number, days: number): number | null {
  if (!Number.isFinite(returnPct) || !Number.isFinite(days) || days < 30 || returnPct <= -100) return null;
  return ((1 + returnPct / 100) ** (365 / days) - 1) * 100;
}

export const WHY_DOLLARS_TITLE = "Why dollars, if a CDB pays more?";

/**
 * The card for a saver in Brazil with a dollar goal. It says first that a CDB paid more, with the
 * after-tax yearly rate worked out from Banco Central's CDI on the backtest's own dates, and only
 * then why a dollar goal is still kept in dollars. Null unless the device is in Brazil, the goal
 * is in dollars, the CDI series answered, and the CDB really did pay more than this plan over
 * those days: the card never claims what the numbers do not show. Nothing here says when to buy.
 * `summary` is the one line in sight; `details` sit behind the card's Details, the rate's dates first.
 */
export function whyDollarsLines(input: {
  currency: Currency;
  hints: RegionHints | null | undefined;
  reais: BacktestReais | null | undefined;
  /** The plan's own return in dollars over the run, in percent. */
  planReturnPct: number;
  days: number;
  start: string;
  end: string;
  /** The goal's dollar target, when it has one. */
  target: number | null;
  /** The goal mid-sentence: "Lisbon", "your trip". */
  phrase: string;
}): { summary: string; details: string[] } | null {
  if (input.currency !== "USD" || !deviceInBrazil(input.hints) || !input.reais || input.reais.cdbNetReturnPct === null) return null;
  const cdbYear = annualisedPct(input.reais.cdbNetReturnPct, input.days);
  const planYear = annualisedPct(input.planReturnPct, input.days);
  if (cdbYear === null || planYear === null || cdbYear <= planYear) return null;
  const from = dayLabel(input.start, true);
  const to = dayLabel(input.end, true);
  const { usdBrlLow: low, usdBrlHigh: high } = input.reais;
  const cost =
    input.target !== null && input.target > 0
      ? ` So ${formatMoney(input.target, "USD")} cost between ${formatMoney(Math.round(input.target * low), "BRL")} and ${formatMoney(Math.round(input.target * high), "BRL")}.`
      : "";
  return {
    summary: `A CDB pays more: about ${cdbYear.toFixed(1)}% a year after tax, in reais. Plunko does not beat it on rate.`,
    details: [
      `That CDB rate is 100% of CDI from ${from} to ${to}, after income tax. It is a past rate.`,
      `From ${from} to ${to} the dollar cost between ${reaisRate(low)} and ${reaisRate(high)}.${cost}`,
      `Saved in dollars, ${input.phrase} stays the same distance away when the dollar jumps.`,
      "Buy a little every month.",
    ],
  };
}
