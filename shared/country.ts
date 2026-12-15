// "Where do you save?" (onboarding O2, founder 11 Dec 2026; copy from the Figma wireframes): the
// country picks the local currency, how money is added, and which bank Plunko compares with. The
// goal itself is kept in dollars, because the savings are USDC. A local amount is converted at
// CoinGecko's USDC price in that currency, shown with the time it was read; with no rate the
// screen works in dollars only and says why. Pure, no React.
import { LOCAL_CURRENCIES, dayLabel, type LocalCurrency } from "./goals";
import { formatMoney as formatLocal, formatNumber, formatTime } from "./i18n/format";
import type { Tr } from "./i18n/catalog";

export type CountryId = "BO" | "PY" | "AR" | "BR" | "other";

export const COUNTRIES: readonly { id: CountryId; label: string; line: string; currency: LocalCurrency }[] = Object.freeze([
  { id: "BO", label: "Bolivia", line: "Bolivianos. Add money by sending USDC.", currency: "BOB" },
  { id: "PY", label: "Paraguay", line: "Guaraníes. Add money by sending USDC.", currency: "PYG" },
  { id: "AR", label: "Argentina", line: "Pesos. Add money by sending USDC.", currency: "ARS" },
  { id: "BR", label: "Brazil", line: "Reais. Add money by sending USDC, compared with a CDB.", currency: "BRL" },
  { id: "other", label: "Somewhere else", line: "Dollars. Add money by sending USDC.", currency: "USD" },
]);

export const COUNTRY_IDS: readonly CountryId[] = Object.freeze(COUNTRIES.map((c) => c.id));

export function isCountryId(value: unknown): value is CountryId {
  return COUNTRY_IDS.includes(value as CountryId);
}

/** The local currency for a country; no country yet reads as dollars. */
export function countryCurrency(country: CountryId | null | undefined): LocalCurrency {
  return COUNTRIES.find((c) => c.id === country)?.currency ?? "USD";
}

/** The currencies CoinGecko prices USDC in directly, of the ones Plunko shows. */
export const COINGECKO_CURRENCIES = ["brl", "ars", "eur"] as const;
/**
 * The ones CoinGecko lacks (checked 11 Dec 2026: no BOB, no PYG). Their rate is two dated reads
 * multiplied: USD to the currency from ExchangeRate-API's open feed (the official rate, updated
 * once a day), times USDC to USD from CoinGecko.
 */
export const FEED_CURRENCIES = ["bob", "pyg"] as const;
export const RATE_CURRENCIES = [...COINGECKO_CURRENCIES, ...FEED_CURRENCIES] as const;
export type RateCurrency = (typeof RATE_CURRENCIES)[number];
export type FeedCurrency = (typeof FEED_CURRENCIES)[number];

export function isFeedCurrency(code: RateCurrency): code is FeedCurrency {
  return (FEED_CURRENCIES as readonly string[]).includes(code);
}

/** The second source, named on screen as its terms ask. */
export const FX_FEED_NAME = "ExchangeRate-API";

/** The CoinGecko code for a currency, or null when CoinGecko has no USDC price in it. */
export function rateCodeFor(currency: LocalCurrency): RateCurrency | null {
  const code = currency.toLowerCase();
  return (RATE_CURRENCIES as readonly string[]).includes(code) ? (code as RateCurrency) : null;
}

/** USDC in one currency, as the server read it from CoinGecko. */
export type UsdcRate =
  | {
      ok: true;
      vs: RateCurrency;
      rate: number;
      /** When CoinGecko was read. */
      readAt: string;
      stale: boolean;
      source: "CoinGecko";
      /** For BOB and PYG: the official USD rate from the feed, and the feed's own update day ("YYYY-MM-DD"). */
      feed?: { name: typeof FX_FEED_NAME; usdRate: number; usdcUsd: number; updatedDay: string };
    }
  | { ok: false; vs: RateCurrency; reason: string };

/**
 * USDC in a feed currency: the feed's USD rate times CoinGecko's USDC price in dollars. Null when
 * either number is missing or not a positive finite number, so a half-read rate is never shown.
 */
export function combineRate(usdRate: number | null | undefined, usdcUsd: number | null | undefined): number | null {
  if (typeof usdRate !== "number" || typeof usdcUsd !== "number") return null;
  if (!Number.isFinite(usdRate) || !Number.isFinite(usdcUsd) || usdRate <= 0 || usdcUsd <= 0) return null;
  return usdRate * usdcUsd;
}

/** The feed's "Fri, 11 Dec 2026 00:02:31 +0000" as "2026-12-11", or null. */
export function feedDay(timeLastUpdateUtc: unknown): string | null {
  if (typeof timeLastUpdateUtc !== "string") return null;
  const at = new Date(timeLastUpdateUtc);
  return Number.isNaN(at.getTime()) ? null : at.toISOString().slice(0, 10);
}

/** The amount-entry chips: the local currency first, then reais, dollars and euros, once each. */
export function entryChoices(local: LocalCurrency): LocalCurrency[] {
  const out: LocalCurrency[] = [];
  for (const c of [local, "BRL", "USD", "EUR"] as LocalCurrency[]) if (!out.includes(c)) out.push(c);
  return out;
}

function symbolOf(currency: LocalCurrency): string {
  return LOCAL_CURRENCIES.find((c) => c.id === currency)?.symbol ?? "";
}

function nameOf(currency: LocalCurrency): string {
  return (LOCAL_CURRENCIES.find((c) => c.id === currency)?.label ?? currency).toLowerCase().replace(/^argentine /, "");
}

/** An amount in any shown currency, whole units: "Bs 6,000", "R$5,430", "$300". */
export function formatIn(amount: number, currency: LocalCurrency): string {
  const symbol = symbolOf(currency);
  const sep = /^[A-Za-z]+$/.test(symbol) ? " " : "";
  return `${symbol}${sep}${Math.round(amount).toLocaleString("en-US")}`;
}

/** Units of `currency` per dollar: 1 for dollars, the read rate otherwise, null when unknown. */
export function perDollar(currency: LocalCurrency, rate: UsdcRate | null | undefined): number | null {
  if (currency === "USD") return 1;
  if (!rate || !rate.ok || rate.vs !== rateCodeFor(currency) || !(rate.rate > 0)) return null;
  return rate.rate;
}

/** A typed amount in `currency`, in dollars; null when there is no rate to convert it with. */
export function toDollars(amount: number | null, currency: LocalCurrency, rate: UsdcRate | null | undefined): number | null {
  const per = perDollar(currency, rate);
  if (amount === null || per === null) return null;
  return Math.round((amount / per) * 100) / 100;
}

/** A dollar amount in `currency`; null when there is no rate. */
export function fromDollars(usd: number | null, currency: LocalCurrency, rate: UsdcRate | null | undefined): number | null {
  const per = perDollar(currency, rate);
  if (usd === null || per === null) return null;
  return usd * per;
}

/**
 * The words around the quickstart's monthly card and its rate line, in English. The catalog
 * collects them (en.onboarding.rate); every other language writes its own.
 */
export const RATE_COPY = {
  /** "Put aside about $300 a month". */
  monthlyHeadline: (amount: string) => `Put aside about ${amount} a month`,
  /** "That's Bs 3,000 a month, for 2 months." */
  monthlyLocal: (amount: string, months: number) => `That's ${amount} a month, for ${months} ${months === 1 ? "month" : "months"}.`,
  unknownTime: "an unknown time",
  officialNote: "Official rate. Street rates in Bolivia can differ.",
  noRateFor: (currencyName: string) => `Shown in dollars only: there is no USDC rate for ${currencyName}.`,
  stale: " (the last rate read; a source didn't answer just now)",
  /** "official rate, ExchangeRate-API 11 Dec 2026". */
  official: (feed: string, day: string) => `official rate, ${feed} ${day}`,
  reading: "Reading the rate…",
  unread: (currencyName: string) => `Shown in dollars only: the rate for ${currencyName} couldn't be read right now.`,
} as const;

/** The card's first line: "Put aside about $300 a month" ("Guarde cerca de US$ 300 por mês" with `t`). */
export function monthlyHeadline(monthlyUsd: number, t?: Tr): string {
  if (t) return t.copy.onboarding.rate.monthlyHeadline(formatLocal(Math.ceil(monthlyUsd), "USD", t.locale));
  return RATE_COPY.monthlyHeadline(`$${Math.ceil(monthlyUsd).toLocaleString("en-US")}`);
}

/** The card's second line: "That's Bs 3,000 a month, for 2 months." Null without a local amount. */
export function monthlyLocalLine(monthlyUsd: number, months: number, local: LocalCurrency, rate: UsdcRate | null | undefined, t?: Tr): string | null {
  if (local === "USD") return null;
  const amount = fromDollars(monthlyUsd, local, rate);
  if (amount === null) return null;
  if (t) return t.copy.onboarding.rate.monthlyLocal(formatLocal(Math.round(amount), local, t.locale), months);
  return RATE_COPY.monthlyLocal(formatIn(amount, local), months);
}

/** "11 Dec 2026, 14:02" in the phone's own time. */
export function readAtLabel(readAt: string, t?: Tr): string {
  const at = new Date(readAt);
  if (Number.isNaN(at.getTime())) return t ? t.copy.onboarding.rate.unknownTime : RATE_COPY.unknownTime;
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return `${dayLabel(day, true, t?.copy.dates)}, ${formatTime(at)}`;
}

/** Bolivia's feed rate is the official one; the street rate there differs. Null elsewhere. */
export function officialRateNote(currency: LocalCurrency, rate: UsdcRate | null | undefined, t?: Tr): string | null {
  if (currency !== "BOB" || !rate || !rate.ok || !rate.feed) return null;
  return t ? t.copy.onboarding.rate.officialNote : RATE_COPY.officialNote;
}

/**
 * The small line under the card. With a rate: "1 USDC = Bs 10.00 · CoinGecko, 11 Dec 2026, 14:02".
 * Without one: dollars only, and why. Null for dollars, which need no rate. With `t` it is in the
 * screen's language; a server's own reason is English, so a translated line says the plain one.
 */
export function rateLine(currency: LocalCurrency, rate: UsdcRate | null | undefined, pending = false, t?: Tr): string | null {
  if (currency === "USD") return null;
  const words = t ? t.copy.onboarding.rate : RATE_COPY;
  const name = t ? t.copy.currencyName[currency] : nameOf(currency);
  const code = rateCodeFor(currency);
  if (code === null) return words.noRateFor(name);
  const feedSide = isFeedCurrency(code);
  if (rate && rate.ok && rate.vs === code && (!feedSide || rate.feed)) {
    const digits = t ? formatNumber(rate.rate, t.locale, { decimals: 2 }) : rate.rate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const one = `1 USDC = ${symbolOf(currency)}${/^[A-Za-z]+$/.test(symbolOf(currency)) || (t && t.locale !== "en") ? " " : ""}${digits}`;
    const stale = rate.stale ? words.stale : "";
    if (rate.feed) {
      const at = new Date(rate.readAt);
      const cg = Number.isNaN(at.getTime()) ? "CoinGecko" : `CoinGecko ${formatTime(at)}`;
      return `${one} · ${words.official(rate.feed.name, dayLabel(rate.feed.updatedDay, true, t?.copy.dates))} · ${cg}${stale}`;
    }
    return `${one} · CoinGecko, ${readAtLabel(rate.readAt, t)}${stale}`;
  }
  if (pending) return words.reading;
  if (rate && !rate.ok && rate.vs === code && (!t || t.locale === "en")) return `Shown in dollars only: ${rate.reason}`;
  return words.unread(name);
}
