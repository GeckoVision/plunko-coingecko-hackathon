// The Simulate tab (founder, 11 Dec 2026): "What if you had saved before?" A fixed amount put in at
// the start of every month for 1, 3 or 5 years, and what each place would hold at the end. Pure: the
// screen passes the rates and the price history it read, and renders what comes back.
//
// Honesty rules, each enforced here rather than in the screen:
// - Poupança and the CDB have no historical series in the app, so they run at the last 12 months'
//   rate for every period and say so.
// - Dollars seen from reais need the dollar's price in reais over the whole period. The app reads one
//   year of it (CoinGecko, shared/fx.ts), so a longer period says "not enough history yet" instead
//   of a number.
// - Steady and Higher run at Kamino's last-90-days rate; with no rate read there is no row.
// - The takeaway never says dollars always win. The research (BCB series, Dec 2016 to Dec 2026)
//   found a CDB at 100% of CDI beat dollars over the last 5 years and won about half of single years.
import { CDI_LAST_12M, cdbTaxRate } from "./best-fit";
import type { FxPoint } from "./fx";
import type { Currency, OptionSource } from "./goals";
import type { Tr } from "./i18n/catalog";

export const SIM_YEARS = Object.freeze([1, 3, 5] as const);
export type SimYears = (typeof SIM_YEARS)[number];

/** The currencies the tab simulates in: reais, or dollars. */
export type SimCurrency = "BRL" | "USD";

export const SIM_ROW_IDS = Object.freeze(["poupanca", "cdb", "usdc", "steady", "higher"] as const);
export type SimRowId = (typeof SIM_ROW_IDS)[number];

/**
 * Brazil's poupança over the 12 months to 1 Dec 2026, compounded from Banco Central's monthly
 * series (SGS 195). No income tax for individuals.
 */
export const POUPANCA_LAST_12M = {
  pct: 8.2,
  window: "Dec 2025 to Nov 2026",
  source: {
    label: "Data provided by Banco Central do Brasil (poupança, SGS 195)",
    url: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.195/dados/ultimos/12?formato=json",
    at: "2026-12-11T00:00:00Z",
  } satisfies OptionSource,
} as const;

/** The default monthly amount with no goal to read it from. */
export const DEFAULT_MONTHLY: Readonly<Record<SimCurrency, number>> = Object.freeze({ BRL: 300, USD: 50 });

export const MAX_MONTHLY = 1_000_000;

/** Reais when the goal is in reais, or when there is no goal yet and the phone is in Brazil. */
/**
 * Whether Simulate offers reais at all: only to a saver in Brazil (the country step), or, before a
 * country is known, a phone set in Brazil. A Bolivia saver never sees R$ (seen 13 Dec 2026).
 */
export function simShowsReais(country: string | null, inBrazil: boolean): boolean {
  return country === null ? inBrazil : country === "BR";
}

export function simCurrency(goalCurrency: Currency, hasGoal: boolean, inBrazil: boolean): SimCurrency {
  if (goalCurrency === "BRL") return "BRL";
  if (!hasGoal && inBrazil) return "BRL";
  return "USD";
}

/** The goal's monthly amount when it is in the same currency, else the default. */
export function defaultMonthly(currency: SimCurrency, goalCurrency: Currency, goalMonthly: number | null): number {
  if (goalMonthly !== null && goalCurrency === currency && goalMonthly > 0 && goalMonthly <= MAX_MONTHLY) return goalMonthly;
  return DEFAULT_MONTHLY[currency];
}

/** Digits typed by the user, read as a whole amount; null when it is not a usable amount. */
export function parseMonthly(text: string): number | null {
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) && value > 0 && value <= MAX_MONTHLY ? value : null;
}

/** A yearly percent as the matching monthly growth factor. */
export function monthlyFactor(yearlyPct: number): number {
  return Math.pow(1 + yearlyPct / 100, 1 / 12);
}

function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/** `monthly` put in at the start of each of `months` months, growing at `yearlyPct`, valued at the end. */
export function savedAtRate(monthly: number, months: number, yearlyPct: number): number {
  const factor = monthlyFactor(yearlyPct);
  let total = 0;
  for (let k = 0; k < months; k += 1) total += monthly * Math.pow(factor, months - k);
  return cents(total);
}

/**
 * The same deposits in a CDB paying `grossPct` before tax, each taxed on its own gain at the rate
 * its own hold length pays (the regressive table in shared/best-fit.ts), redeemed at the end.
 */
export function savedInCdb(monthly: number, months: number, grossPct: number = CDI_LAST_12M.grossPct): number {
  const factor = monthlyFactor(grossPct);
  let total = 0;
  for (let k = 0; k < months; k += 1) {
    const held = months - k;
    const gain = monthly * (Math.pow(factor, held) - 1);
    total += monthly + gain * (1 - cdbTaxRate(held) / 100);
  }
  return cents(total);
}

function addMonthsToDay(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, Math.min(d, 28)));
  return date.toISOString().slice(0, 10);
}

/** How many days of slack a price history may have at its start and still count as covering a period. */
export const HISTORY_SLACK_DAYS = 10;

/**
 * The price of a dollar in reais at the start of each of the last `months` months, read from a
 * history; null when the history does not reach back that far.
 */
export function monthlyRates(points: readonly FxPoint[], months: number): { rates: number[]; endRate: number } | null {
  const clean = points.filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.day) && Number.isFinite(p.rate) && p.rate > 0);
  if (clean.length < 2 || months < 1) return null;
  const last = clean[clean.length - 1];
  const start = addMonthsToDay(last.day, -months);
  const slackStart = new Date(Date.parse(`${start}T00:00:00Z`) + HISTORY_SLACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (clean[0].day > slackStart) return null;
  const rates: number[] = [];
  for (let k = 0; k < months; k += 1) {
    const day = addMonthsToDay(last.day, k - months);
    // The last price on or before that day; the first price when the history starts a few days late.
    let rate = clean[0].rate;
    for (const p of clean) {
      if (p.day <= day) rate = p.rate;
      else break;
    }
    rates.push(rate);
  }
  return { rates, endRate: last.rate };
}

/**
 * Reais put in monthly, turned into dollars at that month's price, growing at `yearlyPct` in dollars,
 * valued back in reais at the last price.
 */
export function savedInDollarsFromReais(monthly: number, rates: readonly number[], endRate: number, yearlyPct: number): number {
  const factor = monthlyFactor(yearlyPct);
  const months = rates.length;
  let dollars = 0;
  rates.forEach((rate, k) => {
    dollars += (monthly / rate) * Math.pow(factor, months - k);
  });
  return cents(dollars * endRate);
}

export type SimBasis = "last-12m" | "last-90d" | "fx-history" | "none";

export interface SimRow {
  id: SimRowId;
  name: string;
  /** One plain line on what this place is. */
  line: string;
  /** What the end value was worked out from, in a few words. */
  basis: string;
  basisKind: SimBasis;
  putIn: number;
  /** null when Plunko lacks the history for this period: the row says so instead of a number. */
  endValue: number | null;
  /** endValue minus putIn; null with endValue. */
  gain: number | null;
}

export interface SimInput {
  currency: SimCurrency;
  monthly: number;
  years: SimYears;
  /** Kamino's last-90-days yearly rates; null when not read. */
  steadyPct: number | null;
  higherPct: number | null;
  /** The dollar's price in reais (CoinGecko's USDC), oldest first; null when not read. */
  fx: readonly FxPoint[] | null;
}

export interface SimResult {
  currency: SimCurrency;
  years: SimYears;
  months: number;
  putIn: number;
  rows: SimRow[];
  /** The dollar's price in reais at the start and end of the period, when the history covered it. */
  fxMove: { start: number; end: number; changePct: number } | null;
  takeaway: string;
}

export const SIM_COPY = Object.freeze({
  title: "What if you had saved before?",
  lead: "Pick an amount a month and a period. Plunko shows what each place would hold today.",
  amountLabel: "Each month",
  periodLabel: "For",
  pastNotPromise: "Past, not a promise.",
  notEnoughHistory: "Not enough history yet",
  startGoal: "Start a goal with this",
  seeBaskets: "See the baskets",
  putIn: "You put in",
  wouldHave: "Would hold",
  footnote:
    "Each month's amount goes in at the start of the month. Fees, the cost of buying dollars and tax on a dollar gain are left out. Past rates are not a promise.",
});

/** Every other line the tab says; the catalog gathers these with SIM_COPY (simulate). */
export const SIM_LINES = Object.freeze({
  rows: {
    poupanca: { name: "Keep in reais (poupança)", line: "The savings account at your bank. No income tax." },
    cdb: { name: "CDB at your bank", line: "Your bank borrows the money and pays the CDI rate. Income tax comes out at the end." },
    usdc: { name: "Digital dollars in your account", line: "Dollars kept as they are, at 0%. Their value in reais moves with the dollar." },
    steady: { name: "Steady dollars", line: "Dollars lent out on Kamino. Usually out the same day." },
    higher: { name: "Higher return", line: "Dollars in a vault that has paid more. Can wait in line to come out." },
  } satisfies Record<SimRowId, { name: string; line: string }>,
  /** The digital-dollar row in a dollar simulation: nothing about reais. */
  usdcLineUsd: "Dollars kept as they are, at 0%.",
  /** Each row mid-sentence, for the takeaway. */
  shortName: { poupanca: "poupança", cdb: "the CDB", usdc: "digital dollars", steady: "Steady dollars", higher: "Higher return" } satisfies Record<SimRowId, string>,
  last12: "At the last 12 months' rate",
  last90: "At the last 90 days' rate",
  cdbBasis: "At the last 12 months' rate, after income tax",
  fxBasis: "The dollar's real price in reais",
  dollarBasis: "At the last 90 days' rate, at the dollar's real price",
  usdKeepBasis: "A dollar stays a dollar",
  period: (years: number) => (years === 1 ? "1 year" : `${years} years`),
  yearsChip: (years: number) => `${years}y`,
  spanOne: "the last year",
  spanMany: (years: number) => `the last ${years} years`,
  usdNoRates: "Digital dollars kept as they are don't grow. The rates for Steady and Higher are still being read.",
  usdTop: (name: string) => `Digital dollars kept as they are don't grow. ${name} earned the most at its recent rate, and rates change every day.`,
  noReais: "Plunko couldn't work this out.",
  cdbAhead: "At the last 12 months' rate, the CDB comes out ahead of poupança.",
  poupancaAhead: "At the last 12 months' rate, poupança comes out ahead.",
  noFx: (lead: string, span: string) => `${lead} Plunko doesn't have the dollar's price for ${span} yet, so dollars aren't compared here.`,
  realFell: "Dollars protected you when the real fell.",
  realRose: "The real rose against the dollar, so dollars lost some value in reais.",
  realFlat: "The real barely moved against the dollar, so dollars only earned their interest.",
  reaisWon: (span: string, name: string, tail: string) => `Over ${span}, ${name} earned more in reais. ${tail}`,
  dollarsWon: (span: string, name: string) =>
    `Over ${span}, ${name} ended ahead in reais, mostly because the real fell against the dollar. That does not happen every year: in about half of recent years a CDB earned more.`,
  /** The screen's own words. */
  eyebrow: "Simulate",
  amountA11y: (currencyName: string) => `Amount each month, in ${currencyName}`,
  putInLine: (amount: string, period: string) => `You put in ${amount} over ${period}.`,
  typeAmount: "Type an amount a month to see the result.",
  rowA11y: (name: string, amount: string, line: string, basis: string) => `${name}. Would hold ${amount}. ${line} ${basis}. Past, not a promise.`,
});

type SimWords = typeof SIM_COPY & typeof SIM_LINES;
const SIM_WORDS: SimWords = { ...SIM_COPY, ...SIM_LINES };

/** The tab's words in the screen's language. */
export function simWords(tr?: Tr): SimWords {
  return (tr?.copy.simulate as SimWords | undefined) ?? SIM_WORDS;
}

export function periodLabel(years: SimYears, tr?: Tr): string {
  return simWords(tr).period(years);
}

function row(words: SimWords, id: SimRowId, basis: string, basisKind: SimBasis, putIn: number, endValue: number | null): SimRow {
  return { id, ...words.rows[id], basis, basisKind, putIn, endValue, gain: endValue === null ? null : cents(endValue - putIn) };
}

function usableRate(pct: number | null): pct is number {
  return typeof pct === "number" && Number.isFinite(pct) && pct > -100;
}

export function simulate(input: SimInput, tr?: Tr): SimResult {
  const w = simWords(tr);
  const months = input.years * 12;
  const monthly = input.monthly;
  const putIn = cents(monthly * months);
  const rows: SimRow[] = [];
  let fxMove: SimResult["fxMove"] = null;

  if (input.currency === "BRL") {
    rows.push(row(w, "poupanca", w.last12, "last-12m", putIn, savedAtRate(monthly, months, POUPANCA_LAST_12M.pct)));
    rows.push(row(w, "cdb", w.cdbBasis, "last-12m", putIn, savedInCdb(monthly, months)));
    if (input.fx) {
      const read = monthlyRates(input.fx, months);
      if (read) {
        fxMove = { start: read.rates[0], end: read.endRate, changePct: Math.round(((read.endRate - read.rates[0]) / read.rates[0]) * 1000) / 10 };
      }
      const dollarRow = (id: SimRowId, pct: number, basis: string, basisKind: SimBasis) =>
        read
          ? row(w, id, basis, basisKind, putIn, savedInDollarsFromReais(monthly, read.rates, read.endRate, pct))
          : row(w, id, w.notEnoughHistory, "none", putIn, null);
      rows.push(dollarRow("usdc", 0, w.fxBasis, "fx-history"));
      if (usableRate(input.steadyPct)) rows.push(dollarRow("steady", input.steadyPct, w.dollarBasis, "last-90d"));
      if (usableRate(input.higherPct)) rows.push(dollarRow("higher", input.higherPct, w.dollarBasis, "last-90d"));
    }
  } else {
    rows.push({ ...row(w, "usdc", w.usdKeepBasis, "none", putIn, putIn), line: w.usdcLineUsd });
    if (usableRate(input.steadyPct)) rows.push(row(w, "steady", w.last90, "last-90d", putIn, savedAtRate(monthly, months, input.steadyPct)));
    if (usableRate(input.higherPct)) rows.push(row(w, "higher", w.last90, "last-90d", putIn, savedAtRate(monthly, months, input.higherPct)));
  }

  return { currency: input.currency, years: input.years, months, putIn, rows, fxMove, takeaway: takeaway(input.currency, input.years, rows, fxMove, tr) };
}

function best(rows: SimRow[], ids: readonly SimRowId[]): SimRow | null {
  return rows.reduce<SimRow | null>((top, r) => {
    if (!ids.includes(r.id) || r.endValue === null) return top;
    return top === null || (top.endValue ?? -Infinity) < r.endValue ? r : top;
  }, null);
}

const DOLLAR_IDS: readonly SimRowId[] = ["usdc", "steady", "higher"];
const REAIS_IDS: readonly SimRowId[] = ["poupanca", "cdb"];

/** One honest line, computed from the rows. It never says dollars always win. */
export function takeaway(currency: SimCurrency, years: SimYears, rows: SimRow[], fxMove: SimResult["fxMove"], tr?: Tr): string {
  const w = simWords(tr);
  const span = years === 1 ? w.spanOne : w.spanMany(years);
  if (currency === "USD") {
    const top = best(rows, ["steady", "higher"]);
    if (!top) return w.usdNoRates;
    return w.usdTop(top.name);
  }
  const reais = best(rows, REAIS_IDS);
  const dollars = best(rows, DOLLAR_IDS);
  if (!reais) return w.noReais;
  if (!dollars || !fxMove) return w.noFx(reais.id === "cdb" ? w.cdbAhead : w.poupancaAhead, span);
  const realFell = fxMove.changePct > 0.5;
  const realRose = fxMove.changePct < -0.5;
  if ((reais.endValue ?? 0) >= (dollars.endValue ?? 0)) {
    const tail = realFell ? w.realFell : realRose ? w.realRose : w.realFlat;
    return w.reaisWon(span, w.shortName[reais.id], tail);
  }
  return w.dollarsWon(span, w.shortName[dollars.id]);
}
