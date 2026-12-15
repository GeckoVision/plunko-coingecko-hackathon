// Real SOL prices for the simulators. Every window below is 30 consecutive CoinGecko daily
// closes (USD) from the bundled snapshot in shared/data/drop-replays.json, so the Jar and the
// strategy simulator replay a month that actually happened instead of a drawn curve. The
// snapshot is bundled on purpose: the numbers are the same on every device and in tests.
import { DATA_SOURCES, dataCreditLine } from "./attribution";
import { DROP } from "./drop-replays";

export type HistoryWindowId = "calm" | "slide" | "rally" | "whipsaw";

export const HISTORY_DAYS = 30;

export const COINGECKO_ATTRIBUTION = {
  label: dataCreditLine(["coingecko"]),
  url: DATA_SOURCES.coingecko.url,
} as const;

/**
 * First day of each window (UTC). Chosen once from the snapshot as the quietest month, the
 * steepest fall, the steepest climb, and a month with big swings that ended near its start.
 * tests/sol-history.test.ts checks each one still has that character in the data.
 */
const WINDOW_START: Record<HistoryWindowId, string> = {
  calm: "2026-07-18",
  slide: "2026-01-15",
  rally: "2026-07-30",
  whipsaw: "2026-06-03",
};

export interface HistoryWindow {
  id: HistoryWindowId;
  /** UTC days, oldest first, HISTORY_DAYS long. */
  days: string[];
  /** SOL closes in USD, same length as days. */
  usd: number[];
  start: string;
  end: string;
}

function buildWindow(id: HistoryWindowId): HistoryWindow {
  const { t, usd } = DROP.solDaily;
  const i = t.indexOf(WINDOW_START[id]);
  if (i < 0 || i + HISTORY_DAYS > t.length) {
    throw new Error(`sol-history: window ${id} (${WINDOW_START[id]}) is not in the snapshot`);
  }
  const days = t.slice(i, i + HISTORY_DAYS);
  return { id, days, usd: usd.slice(i, i + HISTORY_DAYS), start: days[0], end: days[HISTORY_DAYS - 1] };
}

export const HISTORY_WINDOWS: Record<HistoryWindowId, HistoryWindow> = {
  calm: buildWindow("calm"),
  slide: buildWindow("slide"),
  rally: buildWindow("rally"),
  whipsaw: buildWindow("whipsaw"),
};

/** Price on day N of the window relative to day 1 (1 = unchanged). Days clamp to 1..30. */
export function historyRatio(id: HistoryWindowId, dayInput: number): number {
  const w = HISTORY_WINDOWS[id];
  const day = Math.max(1, Math.min(HISTORY_DAYS, Math.round(dayInput)));
  return w.usd[day - 1] / w.usd[0];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-07-18" -> "Jul 18, 2026". Parsed by hand so the result never depends on a timezone. */
export function formatDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "Jul 18 to Aug 16, 2026", or with both years when the window crosses one. */
export function windowRange(w: HistoryWindow): string {
  const [sy] = w.start.split("-");
  const [ey] = w.end.split("-");
  const start = formatDay(w.start);
  return sy === ey ? `${start.slice(0, start.lastIndexOf(","))} to ${formatDay(w.end)}` : `${start} to ${formatDay(w.end)}`;
}

/** What SOL did in the window, in dollars and percent, with the real dates. */
export function windowMove(w: HistoryWindow): string {
  const first = w.usd[0];
  const last = w.usd[HISTORY_DAYS - 1];
  const pct = (last / first - 1) * 100;
  const sign = pct >= 0 ? "+" : "-";
  return `SOL went from $${first.toFixed(2)} to $${last.toFixed(2)} (${sign}${Math.abs(pct).toFixed(1)}%), ${windowRange(w)}.`;
}

/** The one line every simulator shows where it used to say the prices were made up. */
export const HISTORY_DISCLAIMER =
  "Pretend money, real prices: SOL daily closes from CoinGecko. Tips are an estimate. Past months do not predict the next one.";
