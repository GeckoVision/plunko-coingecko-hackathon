// Pure backtest maths: no network, no clock. Every input is a dated daily series.
import { MAX_PATH_POINTS, type BacktestGap, type PathPoint } from "../../shared/backtest";

const DAY_MS = 86_400_000;

export function dayIndex(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function dayFromIndex(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return dayIndex(to) - dayIndex(from);
}

/** Collapse timestamped points to one per UTC day: the first point seen that day. */
export function toDaily(points: { t: number; value: number }[]): PathPoint[] {
  const byDay = new Map<string, { t: number; value: number }>();
  for (const point of points) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.value) || point.value <= 0) continue;
    const day = new Date(point.t).toISOString().slice(0, 10);
    const seen = byDay.get(day);
    if (!seen || point.t < seen.t) byDay.set(day, point);
  }
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, p]) => ({ day, value: p.value }));
}

export interface SeriesInput {
  label: string;
  points: PathPoint[];
  /** Missing days up to this many in a row are carried forward; longer runs drop those days. */
  maxGap: number;
  /** false for business-day series, whose weekend fills are expected and not worth a line. */
  reportFilled?: boolean;
}

export interface Aligned {
  days: string[];
  values: Record<string, number[]>;
  gaps: BacktestGap[];
}

/**
 * Put every series on the same calendar days from start to end. A day survives only when
 * every series has a value for it (its own, or one carried forward within maxGap days).
 */
export function alignDaily(series: SeriesInput[], start: string, end: string): Aligned {
  const first = dayIndex(start);
  const last = dayIndex(end);
  const gaps: BacktestGap[] = [];
  const filled: Record<string, (number | null)[]> = {};

  for (const { label, points, maxGap, reportFilled = true } of series) {
    const known = new Map(points.map((p) => [p.day, p.value]));
    // The last value on or before the window opens may carry into its first days.
    let carry: { index: number; value: number } | null = null;
    for (const p of points) {
      const index = dayIndex(p.day);
      if (index < first && (!carry || index > carry.index)) carry = { index, value: p.value };
    }
    const column: (number | null)[] = [];
    for (let index = first; index <= last; index++) {
      const own = known.get(dayFromIndex(index));
      if (own !== undefined) {
        carry = { index, value: own };
        column.push(own);
      } else {
        column.push(carry && index - carry.index <= maxGap ? carry.value : null);
      }
    }
    gaps.push(...missingRuns(label, column, first, known).filter((gap) => reportFilled || !gap.filled));
    filled[label] = column;
  }

  const days: string[] = [];
  const values: Record<string, number[]> = Object.fromEntries(series.map((s) => [s.label, [] as number[]]));
  for (let index = first; index <= last; index++) {
    const offset = index - first;
    if (series.every((s) => filled[s.label][offset] !== null)) {
      days.push(dayFromIndex(index));
      for (const s of series) values[s.label].push(filled[s.label][offset] as number);
    }
  }
  return { days, values, gaps };
}

/** Runs of days with no value of their own, split into the carried part and the dropped part. */
function missingRuns(label: string, column: (number | null)[], first: number, known: Map<string, number>): BacktestGap[] {
  const gaps: BacktestGap[] = [];
  let run: { from: number; filled: boolean } | null = null;
  const close = (endOffset: number) => {
    if (!run) return;
    gaps.push({
      source: label,
      from: dayFromIndex(first + run.from),
      to: dayFromIndex(first + endOffset),
      days: endOffset - run.from + 1,
      filled: run.filled,
    });
    run = null;
  };
  column.forEach((value, offset) => {
    if (known.has(dayFromIndex(first + offset))) {
      close(offset - 1);
      return;
    }
    const filled = value !== null;
    if (run && run.filled !== filled) close(offset - 1);
    if (!run) run = { from: offset, filled };
  });
  close(column.length - 1);
  return gaps;
}

/** Units bought on day 0 with `amount`, valued on every day. */
export function buyAndHold(prices: number[], amount: number): number[] {
  const units = amount / prices[0];
  return prices.map((price) => units * price);
}

export function sumColumns(columns: number[][]): number[] {
  if (columns.length === 0) return [];
  return columns[0].map((_, index) => columns.reduce((total, column) => total + column[index], 0));
}

export function returnPct(startValue: number, endValue: number): number {
  return startValue > 0 ? (endValue / startValue - 1) * 100 : 0;
}

/** The trough of the largest peak-to-trough fall. No fall: the first day, 0%. */
export function maxDrawdown(values: number[]): { index: number; drawdownPct: number } {
  let peak = values[0];
  let worst = { index: 0, drawdownPct: 0 };
  values.forEach((value, index) => {
    if (value > peak) peak = value;
    const drawdown = (value / peak - 1) * 100;
    if (drawdown < worst.drawdownPct) worst = { index, drawdownPct: drawdown };
  });
  return worst;
}

/** At most `max` points, evenly spaced, always keeping the first, the last and `keep`. */
export function downsample(path: PathPoint[], max: number = MAX_PATH_POINTS, keep: number[] = []): PathPoint[] {
  if (path.length <= max) return path;
  const wanted = new Set<number>();
  const slots = max - keep.length;
  for (let k = 0; k < slots; k++) wanted.add(Math.round((k * (path.length - 1)) / (slots - 1)));
  for (const index of keep) if (index >= 0 && index < path.length) wanted.add(index);
  return [...wanted].sort((a, b) => a - b).map((index) => path[index]);
}

/** Brazilian regressive income tax on fixed income, by calendar days held. */
export function cdbIncomeTaxRate(daysHeld: number): number {
  if (daysHeld <= 180) return 0.225;
  if (daysHeld <= 360) return 0.2;
  if (daysHeld <= 720) return 0.175;
  return 0.15;
}

/**
 * A CDB paying 100% of CDI. `cdi` holds SGS 12 points: the daily rate in percent, one per
 * business day. The rate published for day D accrues from D to the next day, so the value on
 * day d compounds every rate dated on or after the start and before d. Each point is the
 * value after income tax on the gain, as if redeemed that day.
 */
export function cdbPath(days: string[], cdi: PathPoint[], startValue: number): PathPoint[] {
  const rates = [...cdi].sort((a, b) => (a.day < b.day ? -1 : 1));
  const start = days[0];
  let gross = startValue;
  let next = rates.findIndex((r) => r.day >= start);
  if (next < 0) next = rates.length;
  return days.map((day) => {
    while (next < rates.length && rates[next].day < day) {
      gross *= 1 + rates[next].value / 100;
      next++;
    }
    const gain = gross - startValue;
    const tax = gain > 0 ? gain * cdbIncomeTaxRate(daysBetween(start, day)) : 0;
    return { day, value: gross - tax };
  });
}

/** The net return, in percent, of a CDB at 100% of CDI held over `days` (first to last), after income tax. */
export function cdbNetReturnPct(days: string[], cdi: PathPoint[]): number {
  const path = cdbPath(days, cdi, 100);
  return path[path.length - 1].value - 100;
}

/** The last value published on or before `day`, at most `maxGap` days earlier; null when there is none. */
export function valueOnOrBefore(points: PathPoint[], day: string, maxGap: number): number | null {
  let best: PathPoint | null = null;
  for (const point of points) {
    if (point.day <= day && (!best || point.day > best.day)) best = point;
  }
  return best && daysBetween(best.day, day) <= maxGap ? best.value : null;
}

/** A dollar result's return in reais: both ends converted at that day's reais-per-dollar rate. */
export function reaisReturnPct(startUsd: number, endUsd: number, fxStart: number, fxEnd: number): number {
  return returnPct(startUsd * fxStart, endUsd * fxEnd);
}

/** The lowest and highest rate from `start` to `end`, counting the rate in force on the first day. */
export function fxRange(points: PathPoint[], start: string, end: string, startRate: number): { low: number; high: number } {
  let low = startRate;
  let high = startRate;
  for (const point of points) {
    if (point.day < start || point.day > end) continue;
    if (point.value < low) low = point.value;
    if (point.value > high) high = point.value;
  }
  return { low, high };
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function roundPct(value: number): number {
  return Math.round(value * 100) / 100;
}
