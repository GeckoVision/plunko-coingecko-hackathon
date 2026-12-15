// "Dollar today" on the goal home (Long Tail, Dec 2026): the goal's target in the saver's local
// currency at CoinGecko's USDC price today, and how far the dollar moved against that currency
// since the goal started (the first deposit or the signed goal, whichever came first), or over the
// last 30 days when there is no start. Past only: it never says where the dollar goes next.
// Reais and pesos have a year of CoinGecko history (kobby.fxHistory); bolivianos and guaraníes
// have today's rate only (kobby.usdcRate, CoinGecko times ExchangeRate-API), so no movement line.
// Pure, no React.
import type { FxPoint } from "./fx";
import type { RateCurrency } from "./country";
import type { Tr } from "./i18n/catalog";
import { formatAmount, formatPercent } from "./i18n/format";
import { dayLabel, type Currency, type LocalCurrency } from "./goals";

/** Moves smaller than this read as "about the same". */
export const FLAT_PCT = 0.05;
/** With no start, the movement is over this many days. */
export const DEFAULT_WINDOW_DAYS = 30;

export type DollarToday = {
  vs: RateCurrency;
  local: LocalCurrency;
  /** The goal in both currencies; null when the goal has no amount or is in a third currency. */
  target: { kind: "usd" | "local"; usd: number; local: number } | null;
  /** The dollar against the local currency since `sinceDay` (a real reading's day), in percent. */
  move: { pct: number; sinceDay: string; vs: "brl" | "ars" } | null;
  /** Bolivianos and guaraníes: the rate is also ExchangeRate-API's, credited with CoinGecko. */
  feed: boolean;
};

function shiftDays(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** The last reading on or before `day`; the first reading when `day` is before them all. */
function readingAt(points: readonly FxPoint[], day: string): FxPoint | null {
  let found: FxPoint | null = null;
  for (const point of points) {
    if (point.day <= day) found = point;
    else break;
  }
  return found ?? points[0] ?? null;
}

export function dollarToday(input: {
  /** The goal's currency and amount (state.currency, state.target). */
  currency: Currency;
  target: number | null;
  vs: RateCurrency;
  /** Units of `vs` per dollar now (kobby.usdcRate); null when not read. */
  rate: number | null;
  /** Weekly readings, oldest first (kobby.fxHistory); null for a currency without history. */
  history: readonly FxPoint[] | null;
  /** "YYYY-MM-DD" the goal started, or null. */
  startDay: string | null;
  /** "YYYY-MM-DD" today. */
  today: string;
}): DollarToday | null {
  const { currency, target, vs, history, today } = input;
  const points = history ? [...history].filter((p) => Number.isFinite(p.rate) && p.rate > 0).sort((a, b) => a.day.localeCompare(b.day)) : [];
  const now = input.rate !== null && Number.isFinite(input.rate) && input.rate > 0 ? input.rate : (points[points.length - 1]?.rate ?? null);
  if (now === null) return null;
  const local = vs.toUpperCase() as LocalCurrency;

  let goal: DollarToday["target"] = null;
  if (target !== null && Number.isFinite(target) && target > 0) {
    if (currency === "USD") goal = { kind: "usd", usd: target, local: target * now };
    else if (currency === local) goal = { kind: "local", usd: target / now, local: target };
  }

  let move: DollarToday["move"] = null;
  if ((vs === "brl" || vs === "ars") && points.length >= 2) {
    const start = input.startDay && /^\d{4}-\d{2}-\d{2}$/.test(input.startDay) && input.startDay < today ? input.startDay : shiftDays(today, -DEFAULT_WINDOW_DAYS);
    const then = readingAt(points, start);
    if (then && then.day < today) move = { pct: (now / then.rate - 1) * 100, sinceDay: then.day, vs };
  }
  if (!goal && !move) return null;
  return { vs, local, target: goal, move, feed: vs === "bob" || vs === "pyg" };
}

/** The card's sentences, in order: the target, the movement, then "the past, not a promise". */
export function dollarTodayLines(result: DollarToday, t: Tr): string[] {
  const D = t.copy.dollarToday;
  const lines: string[] = [];
  if (result.target) {
    const usd = formatAmount(Math.round(result.target.usd), "USD", t.locale);
    const local = formatAmount(Math.round(result.target.local), result.local, t.locale);
    lines.push(result.target.kind === "usd" ? D.targetUsd(usd, local) : D.targetLocal(local, usd));
  }
  if (result.move) {
    const since = dayLabel(result.move.sinceDay, false, t.copy.dates);
    const against = D.against[result.move.vs];
    const size = Math.abs(result.move.pct);
    if (size < FLAT_PCT) lines.push(D.flat(since, against));
    else lines.push((result.move.pct > 0 ? D.up : D.down)(formatPercent(size, t.locale), since, against));
    lines.push(D.past);
  }
  return lines;
}

/** Earliest "YYYY-MM-DD" of the given days (first deposit, signed goal); null when none. */
export function goalStartDay(days: readonly (string | null | undefined)[]): string | null {
  const valid = days.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => d.slice(0, 10));
  return valid.length ? valid.sort()[0] : null;
}
