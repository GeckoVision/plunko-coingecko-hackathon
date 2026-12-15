// "Dollars next to other strong money" (founder, 15 Dec 2026): savers are not choosing between
// dollars and a weak currency, they are choosing the strongest money. The same monthly amount is
// turned into euros, pounds, Singapore dollars or gold at CoinGecko's price on the first day of
// each month, and valued back in dollars at the last price. Pure: the screen passes the histories.
//
// Honesty rules:
// - No interest is counted for any of them, so the comparison is the price alone.
// - A history that does not cover the whole period gives "not enough history", never a number.
// - The line names whichever ended ahead, the dollar included; it never says dollars always win.
import type { FxPoint } from './fx'
import type { Tr } from './i18n/catalog'
import { formatNumber } from './i18n/format'
import { monthlyRates, simWords, type SimYears } from './simulate'

/** CoinGecko's vs_currency codes: euro, pound, Singapore dollar, and gold in troy ounces. */
export const STRONG_CURRENCIES = Object.freeze(['eur', 'gbp', 'sgd', 'xau'] as const)
export type StrongCurrency = (typeof STRONG_CURRENCIES)[number]

export type StrongSeries = Partial<Record<StrongCurrency, FxPoint[]>>

/** What the server answers: each currency's price of one USDC, oldest first, weekly. */
export type StrongHistory =
  | { ok: true; series: StrongSeries; readAt: string; stale: boolean; source: 'CoinGecko' }
  | { ok: false; reason: string }

/** Under this, a result counts as level with plain dollars. */
export const LEVEL_PCT = 0.5

export const STRONG_COPY = Object.freeze({
  title: 'Dollars next to other strong money',
  lead: "The same amount each month, turned into each one at that day's price and valued in dollars today. No interest counted.",
  names: { eur: 'Euros', gbp: 'British pounds', sgd: 'Singapore dollars', xau: 'Gold' } satisfies Record<
    StrongCurrency,
    string
  >,
  /** Mid-sentence. */
  shortNames: { eur: 'euros', gbp: 'pounds', sgd: 'Singapore dollars', xau: 'gold' } satisfies Record<
    StrongCurrency,
    string
  >,
  ahead: (pct: string) => `${pct}% ahead of plain dollars`,
  behind: (pct: string) => `${pct}% behind plain dollars`,
  level: 'Level with plain dollars',
  basis: "CoinGecko's daily price",
  noHistory: "CoinGecko's price history doesn't reach back this far",
  unread: "CoinGecko's price history couldn't be read right now.",
  reading: "Reading CoinGecko's price history…",
  dollarHeld: (span: string) => `Over ${span}, none of these ended ahead of plain dollars. Past prices, not a promise.`,
  someAhead: (span: string, best: string, pct: string, count: number, total: number) =>
    `Over ${span}, ${best} ended the furthest ahead of plain dollars (${pct}%). ${count} of ${total} ended ahead. Past prices, not a promise.`,
  allAhead: (span: string, best: string, pct: string) =>
    `Over ${span}, all of these ended ahead of plain dollars; ${best} the furthest (${pct}%). Past prices, not a promise.`,
  rowA11y: (name: string, amount: string, line: string) => `${name}. Would hold ${amount}. ${line}.`,
})

export type StrongWords = typeof STRONG_COPY

/** The words in the screen's language. */
export function strongWords(tr?: Tr): StrongWords {
  return (tr?.copy.simulate.strong as StrongWords | undefined) ?? STRONG_COPY
}

function cents(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Dollars put in monthly, turned into the other money at that month's price (`rates`, units of it
 * per dollar), valued back in dollars at the last price.
 */
export function savedInStrong(monthlyUsd: number, rates: readonly number[], endRate: number): number {
  let units = 0
  for (const rate of rates) units += monthlyUsd * rate
  return cents(units / endRate)
}

export interface StrongRow {
  id: StrongCurrency
  name: string
  /** "3.2% ahead of plain dollars", or why there is no number. */
  line: string
  basis: string
  putIn: number
  /** null when the history does not cover the period. */
  endValue: number | null
  /** endValue against putIn, in percent, one decimal; null with endValue. */
  changePct: number | null
}

export interface StrongResult {
  rows: StrongRow[]
  /** One computed line; null when no row has a number. */
  summary: string | null
}

export function strongRows(input: { monthly: number; years: SimYears; series: StrongSeries }, tr?: Tr): StrongResult {
  const w = strongWords(tr)
  const months = input.years * 12
  const putIn = cents(input.monthly * months)
  const pctText = (pct: number) => formatNumber(Math.abs(pct), tr?.locale ?? 'en', { decimals: 1 })
  const rows: StrongRow[] = STRONG_CURRENCIES.map((id) => {
    const read = input.series[id] ? monthlyRates(input.series[id] as FxPoint[], months) : null
    if (!read)
      // A price history that was not read is said as that, not as a short history.
      return {
        id,
        name: w.names[id],
        line: input.series[id] ? w.noHistory : w.unread,
        basis: w.basis,
        putIn,
        endValue: null,
        changePct: null,
      }
    const endValue = savedInStrong(input.monthly, read.rates, read.endRate)
    const changePct = Math.round(((endValue - putIn) / putIn) * 1000) / 10
    const line =
      changePct > LEVEL_PCT
        ? w.ahead(pctText(changePct))
        : changePct < -LEVEL_PCT
          ? w.behind(pctText(changePct))
          : w.level
    return { id, name: w.names[id], line, basis: w.basis, putIn, endValue, changePct }
  })

  const known = rows.filter((row) => row.changePct !== null)
  if (known.length === 0) return { rows, summary: null }
  const sim = simWords(tr)
  const span = input.years === 1 ? sim.spanOne : sim.spanMany(input.years)
  const ahead = known.filter((row) => (row.changePct as number) > LEVEL_PCT)
  if (ahead.length === 0) return { rows, summary: w.dollarHeld(span) }
  const best = ahead.reduce((top, row) => ((row.changePct as number) > (top.changePct as number) ? row : top))
  const bestPct = pctText(best.changePct as number)
  const summary =
    ahead.length === known.length && known.length > 1
      ? w.allAhead(span, w.shortNames[best.id], bestPct)
      : w.someAhead(span, w.shortNames[best.id], bestPct, ahead.length, known.length)
  return { rows, summary }
}
