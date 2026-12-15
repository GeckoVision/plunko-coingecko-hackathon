// "USDC today: $0.9998": the words around kobby.usdcPrice and kobby.ptaxRate, pure so tests read
// them. USDC's price (USD and BRL) is CoinGecko's and is credited to CoinGecko; the official rate
// is Banco Central's PTAX and is credited to Banco Central. Each sits in its own block.
import { dayLabel, stampLabel, type Currency } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatMoney as formatLocal, formatNumber } from "./i18n/format";
import { deviceInBrazil, type RegionHints } from "./reais";

/** The plain label above the headline, for a saver who has never heard of USDC. */
export const USDC_TODAY_PLAIN_LABEL = "Digital dollar today";

/** The USDC-today words, in English (collected as en.home.usdcToday). */
export const USDC_TODAY_LINES = {
  plainLabel: USDC_TODAY_PLAIN_LABEL,
  today: (price: string) => `USDC today: ${price}`,
  stillDollar: "Still about one dollar.",
  below: (pct: string) => `${pct} below one dollar.`,
  above: (pct: string) => `${pct} above one dollar.`,
  lastGood: (at: string) => `last good reading, ${at}`,
  priceRead: (at: string) => `price read ${at}`,
  inReais: (brl: string) => `A dollar in USDC costs ${brl} today`,
  ptax: (brl: string, day: string) => `Official rate (PTAX): ${brl} on ${day}`,
} as const;

/** Headline: the number, four decimals, so a small move off the peg is visible. */
export function usdcTodayLine(usd: number, t?: Tr): string {
  if (t) return t.copy.home.usdcToday.today(formatLocal(usd, "USD", t.locale, { decimals: 4 }));
  return USDC_TODAY_LINES.today(`$${usd.toFixed(4)}`);
}

/** One line under it: how far the price is from one dollar, in plain words. */
export function usdcPegLine(usd: number, t?: Tr): string {
  const words = t?.copy.home.usdcToday ?? USDC_TODAY_LINES;
  const offPct = (usd - 1) * 100;
  if (Math.abs(offPct) < 0.5) return words.stillDollar;
  const pct = `${t ? formatNumber(Math.abs(offPct), t.locale, { decimals: 1 }) : Math.abs(offPct).toFixed(1)}%`;
  return offPct < 0 ? words.below(pct) : words.above(pct);
}

/** When CoinGecko last priced it, or that this is the last good reading. */
export function usdcReadLine(readAt: string, stale: boolean, t?: Tr): string {
  const words = t?.copy.home.usdcToday ?? USDC_TODAY_LINES;
  const at = stampLabel(readAt, t?.copy.dates);
  return stale ? words.lastGood(at) : words.priceRead(at);
}

function reais(brl: number, t?: Tr): string {
  return t ? formatLocal(brl, "BRL", t.locale, { decimals: 2 }) : `R$${brl.toFixed(2)}`;
}

/** For a saver in Brazil: what a dollar in USDC costs in reais, by CoinGecko's price. */
export function usdcInReaisLine(brl: number, t?: Tr): string {
  return (t?.copy.home.usdcToday ?? USDC_TODAY_LINES).inReais(reais(brl, t));
}

/** The official rate next to it, from Banco Central. */
export function ptaxLine(brl: number, day: string, t?: Tr): string {
  return (t?.copy.home.usdcToday ?? USDC_TODAY_LINES).ptax(reais(brl, t), dayLabel(day, true, t?.copy.dates));
}

/** A goal in reais, or a device in Brazil, sees the reais lines. */
export function showUsdcInReais(currency: Currency, hints: RegionHints | null | undefined): boolean {
  return currency === "BRL" || deviceInBrazil(hints);
}

/** A USDC path valued in dollars at today's CoinGecko price; null price leaves it in USDC (at $1). */
export function atUsdcPrice(values: readonly number[], usdcUsd: number | null): number[] {
  return usdcUsd === null ? [...values] : values.map((value) => Math.round(value * usdcUsd * 100) / 100);
}
