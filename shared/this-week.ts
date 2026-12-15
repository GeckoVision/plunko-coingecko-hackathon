// "This week" copy: each coin's 7-day move from CoinGecko, and the market events Gecko gathers
// (Elfa, CoinGecko news) as given.
// Plain words, no direction for the saver: the card never tells anyone to act.
import { dayLabel } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatMoney as formatLocal, formatNumber } from "./i18n/format";

export type WeekCoinView = { symbol: string; priceUsd: number; change7dPct: number | null };

/** The "This week" card's words, in English (collected as en.home.thisWeek). */
export const THIS_WEEK_LINES = {
  title: "This week",
  more: "More this week",
  openSource: "Open the source",
  opensHint: "Opens the source in the browser",
  priceRead: (at: string) => `price read ${at}`,
  read: (at: string) => `read ${at}`,
  noChange: (coin: string, price: string) => `${coin} ${price}, 7-day change can't tell`,
  same: (coin: string, price: string) => `${coin} ${price}, about the same as 7 days ago`,
  down: (coin: string, price: string, pct: string) => `${coin} ${price}, down ${pct} in 7 days`,
  up: (coin: string, price: string, pct: string) => `${coin} ${price}, up ${pct} in 7 days`,
} as const;

/** "SOL $142.10, down 4.2% in 7 days"; USDC shows four decimals so a small move is visible. */
export function weekCoinLine(coin: WeekCoinView, t?: Tr): string {
  const words = t?.copy.home.thisWeek ?? THIS_WEEK_LINES;
  const decimals = coin.symbol === "USDC" ? 4 : 2;
  const price = t ? formatLocal(coin.priceUsd, "USD", t.locale, { decimals }) : `$${coin.priceUsd.toFixed(decimals)}`;
  if (coin.change7dPct === null) return words.noChange(coin.symbol, price);
  const pct = Math.abs(coin.change7dPct);
  if (pct < 0.05) return words.same(coin.symbol, price);
  const pctText = `${t ? formatNumber(pct, t.locale, { decimals: 1 }) : pct.toFixed(1)}%`;
  return coin.change7dPct < 0 ? words.down(coin.symbol, price, pctText) : words.up(coin.symbol, price, pctText);
}

/** "5 Dec · SOL · Elfa, CoinGecko" under an event title: two names mean two sources carry it. */
export function weekEventMeta(event: { coin: string; at: string; sources?: readonly string[] }, t?: Tr): string {
  const base = `${dayLabel(event.at.slice(0, 10), false, t?.copy.dates)} · ${event.coin}`;
  return event.sources && event.sources.length > 0 ? `${base} · ${event.sources.join(", ")}` : base;
}

export const THIS_WEEK_TITLE = THIS_WEEK_LINES.title;
export const THIS_WEEK_MORE = THIS_WEEK_LINES.more;

/** The News screen the card opens (app/news.tsx). */
export const NEWS_ROUTE = "/news" as const;
