// "Your dollars vs your currency": what an amount in local money became when it was turned into
// dollars a year ago, read from CoinGecko's USDC price in that currency, against the local
// alternative the country picker names: a CDB at 100% of the CDI for Brazil (shared/best-fit.ts),
// and plainly cash where Plunko has no bank figure. Pure. It says which came out ahead, in both
// directions, and how many weeks dollars spent under water, so the chart never reads as dollars
// always winning (roast 1.0.7, item 2).
import { CDI_LAST_12M, cdbNetPct, cdbTaxRate } from "./best-fit";
import type { CountryId } from "./country";
import type { Tr } from "./i18n/catalog";
import { formatNumber } from "./i18n/format";
import type { Locale } from "./i18n/locale";

export const FX_CURRENCIES = ["brl", "ars"] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

export const FX_LOCAL: Record<FxCurrency, { symbol: string; name: string; amount: number; label: string }> = {
  brl: { symbol: "R$", name: "reais", amount: 1000, label: "Brazilian real" },
  ars: { symbol: "AR$", name: "pesos", amount: 1_000_000, label: "Argentine peso" },
};

/** The currency the comparison is read in for a country; null where the server reads no year of prices (BOB, PYG, dollars). */
export function fxCurrencyFor(country: CountryId | null | undefined): FxCurrency | null {
  if (country === "BR") return "brl";
  if (country === "AR") return "ars";
  return null;
}

/**
 * The currency Home's "Your dollars vs your currency" card is drawn in: the saver's own, or null to
 * hide the card where the server reads no year of prices (Bolivia, Paraguay, dollars). Plunko has
 * no bank figure and no price series for bolivianos or guaraníes, and never shows a neighbour's
 * money instead (seen on a Seeker, 13 Dec 2026: a Bolivia saver saw reais and a CDB). A record
 * with no country yet keeps the old default, reais.
 */
export function fxCardCurrency(country: CountryId | null | undefined): FxCurrency | null {
  if (country == null) return "brl";
  return fxCurrencyFor(country);
}

export type FxPoint = { day: string; rate: number };

export type FxHistory =
  | { ok: true; vs: FxCurrency; points: FxPoint[]; readAt: string; stale: boolean; source: "CoinGecko" }
  | { ok: false; vs: FxCurrency; reason: string };

/**
 * What dollars are compared with. A bank figure only where the country pack has one (Brazil: a CDB
 * at 100% of the CDI, the last 12 months, after the income tax for a one-year hold); everywhere
 * else it is said plainly as cash, which earns nothing.
 */
export type LocalAlternative = { kind: "bank"; grossPct: number; taxPct: number; netPct: number } | { kind: "cash" };

/** The chart spans a year, so the CDB is held a year: the 6-to-12-month income-tax rate. */
const HOLD_MONTHS = 12;

export function localAlternative(vs: FxCurrency): LocalAlternative {
  if (vs === "brl") return { kind: "bank", grossPct: CDI_LAST_12M.grossPct, taxPct: cdbTaxRate(HOLD_MONTHS), netPct: cdbNetPct(HOLD_MONTHS) };
  return { kind: "cash" };
}

export interface DollarsVsLocal {
  /** What dollars were compared with. */
  alternative: LocalAlternative;
  /** The alternative's value at each point: the CDB growing at its net rate, or cash kept flat. */
  compare: number[];
  dollars: number[];
  startDay: string;
  endDay: string;
  /** Local money per dollar on the first and the last day. */
  startRate: number;
  endRate: number;
  /** What the amount turned into dollars is worth today, in local money. */
  todayLocal: number;
  /** todayLocal against the amount put in, in percent. */
  changePct: number;
  /** What the alternative is worth today, and its change, in percent. */
  compareToday: number;
  comparePct: number;
  dollarsBought: number;
  /** Points after the first: one a week. */
  weeks: number;
  /** Weeks the dollars were worth less than the amount put in. */
  weeksBelowStart: number;
  /** Weeks the dollars were worth less than the alternative. */
  weeksBehindCompare: number;
}

const DAY_MS = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;
const pctOf = (value: number, base: number) => Math.round(((value - base) / base) * 1000) / 10;

/** Days from the first point; by position over a year when a day does not parse. */
function daysFromStart(points: FxPoint[]): number[] {
  const first = Date.parse(points[0].day);
  const days = points.map((p) => (Date.parse(p.day) - first) / DAY_MS);
  if (days.every((d) => Number.isFinite(d))) return days;
  return points.map((_, i) => (i / (points.length - 1)) * 365);
}

export function dollarsVsLocal(points: FxPoint[], amountLocal: number, alternative: LocalAlternative = { kind: "cash" }): DollarsVsLocal | null {
  const clean = points.filter((p) => Number.isFinite(p.rate) && p.rate > 0);
  if (clean.length < 2 || !(amountLocal > 0)) return null;
  const first = clean[0];
  const last = clean[clean.length - 1];
  const dollarsBought = amountLocal / first.rate;
  const dollars = clean.map((p) => round2(dollarsBought * p.rate));
  const days = daysFromStart(clean);
  // The CDB's yearly net rate, spread over the days the chart covers.
  const compare = alternative.kind === "bank" ? days.map((d) => round2(amountLocal * (1 + alternative.netPct / 100) ** (d / 365))) : clean.map(() => amountLocal);
  const todayLocal = dollars[dollars.length - 1];
  const compareToday = compare[compare.length - 1];
  const later = dollars.slice(1);
  return {
    alternative,
    compare,
    dollars,
    startDay: first.day,
    endDay: last.day,
    startRate: first.rate,
    endRate: last.rate,
    todayLocal,
    changePct: pctOf(todayLocal, amountLocal),
    compareToday,
    comparePct: pctOf(compareToday, amountLocal),
    dollarsBought: round2(dollarsBought),
    weeks: later.length,
    weeksBelowStart: later.filter((v) => v < amountLocal).length,
    weeksBehindCompare: later.filter((v, i) => v < compare[i + 1]).length,
  };
}

/** "R$1,000" in English, "R$ 1.000" in Portuguese and Spanish: whole units of the local money. */
export function fxMoney(symbol: string, value: number, locale: Locale = "en"): string {
  const digits = formatNumber(Math.round(value), locale);
  return locale === "en" ? `${symbol}${digits}` : `${symbol} ${digits}`;
}

/** One dollar's price: "R$5.40" (cents below 100 units), "AR$1,450" (whole units above). */
export function fxRate(symbol: string, value: number, locale: Locale = "en"): string {
  const digits = formatNumber(value, locale, { decimals: value < 100 ? 2 : 0 });
  return locale === "en" ? `${symbol}${digits}` : `${symbol} ${digits}`;
}

/** "+5.1%", "+45%", "−2.3%". */
export function signedPct(value: number, locale: Locale = "en"): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(value), locale, { decimals: Number.isInteger(value) ? 0 : 1 })}%`;
}

/** The card's words, in English (collected as en.home.fx). */
export const FX_LINES = {
  names: { brl: FX_LOCAL.brl.name, ars: FX_LOCAL.ars.name } as Record<FxCurrency, string>,
  /** The currency alone, for "the real rose": "real", "peso". */
  units: { brl: "real", ars: "peso" } as Record<FxCurrency, string>,
  start: (amount: string, day: string) => `${amount} turned into dollars on ${day}`,
  up: (start: string, today: string) => `${start} is worth ${today} today.`,
  down: (start: string, today: string, unit: string) => `${start} is worth ${today} today: the ${unit} rose against the dollar this year.`,
  same: (start: string, today: string) => `${start} is worth about the same today: ${today}.`,
  bankToday: (amount: string, value: string) => `In a CDB at 100% of the CDI, the same ${amount} would be about ${value} after tax.`,
  cashToday: (name: string, amount: string) => `Kept as cash in ${name}, it's still ${amount}.`,
  aheadBank: "Dollars came out ahead of the CDB this year. The CDB's result is known in advance; the dollar's is not.",
  behindBank: "The CDB came out ahead this year.",
  evenBank: "Dollars and the CDB ended about even this year.",
  aheadCash: "Dollars came out ahead of cash this year.",
  behindCash: (name: string) => `Cash in ${name} came out ahead this year.`,
  evenCash: "Dollars and cash ended about even this year.",
  belowStart: (weeks: number, total: number, amount: string) => `Dollars were worth less than the ${amount} put in during ${weeks} of ${total} weeks.`,
  behindBankWeeks: (weeks: number, total: number) => `They were behind the CDB in ${weeks} of ${total} weeks.`,
  /** What dollars are for, closing the story when they did not win; unit is the local currency alone. */
  purposeBank: (unit: string) =>
    `Dollars aren't for beating a CDB. They protect a goal priced in dollars, like a trip, and keep you from depending only on the ${unit}.`,
  purposeCash: (unit: string) =>
    `Dollars aren't for beating cash. They protect a goal priced in dollars, like a trip, and keep you from depending only on the ${unit}.`,
  /** When dollars won: what they are for, without a claim that they will win again. */
  purposeAhead: "Dollars protect a goal priced in dollars, like a trip.",
  basisBank: (start: string, window: string, taxPct: string) =>
    `Dollars: CoinGecko's USDC price from ${start} to today, no interest. CDB: the CDI from Banco Central, ${window}, after ${taxPct} income tax. Past, not a promise.`,
  basisCash: (start: string) => `CoinGecko's USDC price from ${start} to today. Past, not a promise.`,
  /** CDI_LAST_12M.window, in the screen's language. */
  cdiWindow: CDI_LAST_12M.window as string,
  bankFigure: (pct: string) => `CDB at the CDI ${pct}, after tax`,
  bankLegend: "CDB at 100% of the CDI, after tax",
  compactRate: (from: string, to: string) => `Last year, US$1 went from ${from} to ${to}.`,
  compactBank: (dollarsPct: string, bankPct: string) => `In reais, dollars moved ${dollarsPct} that year; a CDB at the CDI paid ${bankPct} after tax.`,
  compactCash: (name: string, dollarsPct: string) => `In ${name}, dollars moved ${dollarsPct} that year, against cash that stayed the same.`,
  past: "Past, not a promise.",
  readAt: (at: string) => `read ${at}`,
  turned: "Turned into dollars",
  keptAs: (name: string) => `Kept as ${name}`,
  inYear: (name: string) => `in ${name}, in a year`,
  chartA11y: (amount: string, name: string) => `${amount} in dollars against ${amount} kept as ${name}, over a year`,
  chartA11yBank: (amount: string) => `${amount} in dollars against ${amount} in a CDB at the CDI, over a year`,
  today: "Today",
  dollars: "Dollars",
  stale: "an earlier reading; the latest couldn't be read",
  detailsTitle: "Details: what this leaves out",
  reading: "Reading a year of prices from CoinGecko…",
} as const;

/** Within half a point counts as even: a rounding gap is not a winner. */
const EVEN_PCT = 0.5;

/**
 * The sentences under the chart, in order: what the dollars are worth, what the alternative is
 * worth, which came out ahead, the weeks dollars were under water (only when there were any), what
 * dollars are for, and the period and sources with "Past, not a promise". True in both directions.
 */
export function dollarsVsLocalLines(result: DollarsVsLocal, vs: FxCurrency, startLabel: string, t?: Tr): string[] {
  const words = t?.copy.home.fx ?? FX_LINES;
  const locale = t?.locale ?? "en";
  const { symbol, amount } = FX_LOCAL[vs];
  const name = words.names[vs];
  const put = fxMoney(symbol, amount, locale);
  const start = words.start(put, startLabel);
  const today = fxMoney(symbol, result.todayLocal, locale);
  const lines: string[] = [];
  if (result.changePct > EVEN_PCT) lines.push(words.up(start, today));
  else if (result.changePct < -EVEN_PCT) lines.push(words.down(start, today, words.units[vs]));
  else lines.push(words.same(start, today));

  const bank = result.alternative.kind === "bank" ? result.alternative : null;
  lines.push(bank ? words.bankToday(put, fxMoney(symbol, result.compareToday, locale)) : words.cashToday(name, put));
  const gap = result.changePct - result.comparePct;
  if (gap > EVEN_PCT) lines.push(bank ? words.aheadBank : words.aheadCash);
  else if (gap < -EVEN_PCT) lines.push(bank ? words.behindBank : words.behindCash(name));
  else lines.push(bank ? words.evenBank : words.evenCash);

  if (result.weeksBelowStart > 0) lines.push(words.belowStart(result.weeksBelowStart, result.weeks, put));
  if (bank && result.weeksBehindCompare > 0) lines.push(words.behindBankWeeks(result.weeksBehindCompare, result.weeks));
  // A comparison that only says "the CDB won" reads as "dollars are a mistake"; this says what
  // they are for. Before the basis line, so "Past, not a promise" stays the last words.
  if (gap > EVEN_PCT) lines.push(words.purposeAhead);
  else lines.push(bank ? words.purposeBank(words.units[vs]) : words.purposeCash(words.units[vs]));
  lines.push(bank ? words.basisBank(startLabel, words.cdiWindow, `${formatNumber(bank.taxPct, locale)}%`) : words.basisCash(startLabel));
  return lines;
}

/** The big figure: dollars' change, the bank's beside it (none for cash), and whether dollars are behind. */
export function fxHeadline(result: DollarsVsLocal, t?: Tr): { dollars: string; compare: string | null; behind: boolean } {
  const words = t?.copy.home.fx ?? FX_LINES;
  const locale = t?.locale ?? "en";
  return {
    dollars: signedPct(result.changePct, locale),
    compare: result.alternative.kind === "bank" ? words.bankFigure(signedPct(result.comparePct, locale)) : null,
    behind: result.changePct < result.comparePct - EVEN_PCT,
  };
}

/** The country step's short version: one dollar a year ago and today, the alternative beside it, and that it is the past. */
export function fxCompactLines(result: DollarsVsLocal, vs: FxCurrency, t?: Tr): string[] {
  const words = t?.copy.home.fx ?? FX_LINES;
  const locale = t?.locale ?? "en";
  const { symbol } = FX_LOCAL[vs];
  const dollarsPct = signedPct(result.changePct, locale);
  return [
    words.compactRate(fxRate(symbol, result.startRate, locale), fxRate(symbol, result.endRate, locale)),
    result.alternative.kind === "bank" ? words.compactBank(dollarsPct, signedPct(result.comparePct, locale)) : words.compactCash(words.names[vs], dollarsPct),
    words.past,
  ];
}

/** One point a week is enough for a year on a phone; the last day is always kept. */
export function weekly(points: FxPoint[]): FxPoint[] {
  const out = points.filter((_, i) => i % 7 === 0);
  const last = points[points.length - 1];
  if (last && out[out.length - 1] !== last) out.push(last);
  return out;
}

export const FX_COPY = Object.freeze({
  title: "Your dollars vs your currency",
  detailsBank:
    "The dollar line is only the dollar's price in reais: it earns no interest. The CDB line grows at the last 12 months' CDI after income tax, spread evenly over the year; a real CDB pays a little more or less. Dollars protect what you have when the real falls; they don't always earn more. Past prices, not a promise.",
  detailsCash:
    "This compares dollars with keeping pesos as cash, which earns no interest. A savings account in pesos pays interest and is not in this chart. Dollars protect what you have when your currency falls; they don't always earn more. Past prices, not a promise.",
  earns: "Kept in Plunko's vaults, the dollars also earned interest, which this chart leaves out.",
});
