// The money header's numbers: what the wallet holds (USDC in it plus Plunko's two vaults), the
// same in reais at CoinGecko's USDC price, and what the vaults would add in a day at their
// last-90-days rate. Kamino's 24-hour rate is noisy (12 Dec 2026: Steady 8.68% over 24 hours,
// 4.54% over 90 days), so it is only a second, labelled line, never the headline.
// Pure. Any input that could not be read leaves its part out and says so; never a made-up zero.
import type { VaultRates } from "./vault";
import { formatMoney as formatLocal } from "./i18n/format";
import type { Tr } from "./i18n/catalog";

export interface MoneyInput {
  usdc: number | null;
  steady: number | null;
  higher: number | null;
  rates: VaultRates | null | undefined;
  /** CoinGecko's USDC price in BRL, when read. */
  brlPerUsdc: number | null;
}

export interface MoneySummary {
  totalUsd: number;
  /** True when every part was read. */
  complete: boolean;
  totalBrl: number | null;
  /** At the vaults' last-90-days rates, what a day adds. null when no rate or no vault balance. */
  perDayUsd: number | null;
  /** The same at the 24-hour rate, for the secondary line only. */
  todayPerDayUsd: number | null;
}

function perDay(steady: number | null, higher: number | null, steadyPct: number, higherPct: number): number | null {
  const day = ((steady ?? 0) * steadyPct + (higher ?? 0) * higherPct) / 100 / 365;
  return Number.isFinite(day) && day > 0 ? day : null;
}

export function moneySummary(input: MoneyInput): MoneySummary {
  const parts = [input.usdc, input.steady, input.higher];
  const totalUsd = Math.round(parts.reduce<number>((sum, v) => sum + (v !== null && Number.isFinite(v) ? Math.max(0, v) : 0), 0) * 100) / 100;
  const complete = parts.every((v) => v !== null);
  let perDayUsd: number | null = null;
  let todayPerDayUsd: number | null = null;
  if (input.rates?.ok) {
    const { steady, higher } = input.rates.parts;
    perDayUsd = perDay(input.steady, input.higher, steady.last90dPct, higher.last90dPct);
    todayPerDayUsd = perDay(input.steady, input.higher, steady.todayPct, higher.todayPct);
  }
  const totalBrl = input.brlPerUsdc && input.brlPerUsdc > 0 ? Math.round(totalUsd * input.brlPerUsdc * 100) / 100 : null;
  return { totalUsd, complete, totalBrl, perDayUsd, todayPerDayUsd };
}

/** The money header's per-day lines, in English (collected as en.money). */
export const MONEY_LINES = {
  /** "Earning about $0.04 a day at the last-90-days rate". */
  perDay: (amount: string) => `Earning about ${amount} a day at the last-90-days rate`,
  perDayUnder: (cent: string) => `Earning under ${cent} a day at the last-90-days rate`,
  /** "At today's rate: about $0.05 a day. It changes every day." */
  today: (amount: string) => `At today's rate: about ${amount} a day. It changes every day.`,
  todayUnder: (cent: string) => `At today's rate: under ${cent} a day. It changes every day.`,
} as const;

function cents(usd: number, t?: Tr): string {
  return t ? formatLocal(usd, "USD", t.locale, { decimals: 2 }) : `$${usd.toFixed(2)}`;
}

/** "Earning about $0.04 a day at the last-90-days rate" (or "under $0.01 a day"). */
export function perDayLine(perDayUsd: number | null, t?: Tr): string | null {
  if (perDayUsd === null) return null;
  const words = t?.copy.money ?? MONEY_LINES;
  return perDayUsd < 0.01 ? words.perDayUnder(cents(0.01, t)) : words.perDay(cents(perDayUsd, t));
}

/** The secondary line: "At today's rate: about $0.05 a day. It changes every day." */
export function todayPerDayLine(todayPerDayUsd: number | null, t?: Tr): string | null {
  if (todayPerDayUsd === null) return null;
  const words = t?.copy.money ?? MONEY_LINES;
  return todayPerDayUsd < 0.01 ? words.todayUnder(cents(0.01, t)) : words.today(cents(todayPerDayUsd, t));
}

/** The money header's fixed words, in English (collected as en.home.header). */
export const MONEY_HEADER_COPY = {
  inWallet: "In your wallet",
  /** "≈ R$270.40 at today's USDC price". */
  atUsdcPrice: (amount: string) => `≈ ${amount} at today's USDC price`,
  partUnread: "Part of it couldn't be read just now.",
  connectBody: "Connect your wallet to see your dollars here. Plunko only reads it.",
  connect: "Connect wallet",
  actions: { add: "Add", receive: "Receive", pay: "Pay", send: "Send", pot: "Pot" },
} as const;

export const MONEY_ROUTES = Object.freeze({ add: "/money/add", receive: "/money/receive", pay: "/money/scan", send: "/money/send", pot: "/pot/new" } as const);
