// Numbers and money in the screen's language (i18n plan, 12 Dec 2026). Intl groups the digits
// ("1,234.56" in English, "1.234,56" in Portuguese and Spanish); the currency symbols are Plunko's
// own, because Intl's vary by engine and "$" alone is ambiguous next to a peso: Portuguese and
// Spanish screens write dollars as "US$". Pure, no React.
import { LOCAL_CURRENCIES, type LocalCurrency } from "../goals";
import type { Locale } from "./locale";

/**
 * The Intl tag per language. Spanish uses Bolivia's tag: Bolivia, Paraguay and Argentina all group
 * as "1.234,56", while the bare "es" leaves a four-digit number ungrouped and "es-419" uses commas.
 */
const INTL_TAG: Readonly<Record<Locale, string>> = Object.freeze({ en: "en-US", "pt-BR": "pt-BR", es: "es-BO" });

const SEPARATORS: Readonly<Record<Locale, { group: string; decimal: string }>> = Object.freeze({
  en: { group: ",", decimal: "." },
  "pt-BR": { group: ".", decimal: "," },
  es: { group: ".", decimal: "," },
});

export interface NumberOptions {
  /** Fixed decimals (0 by default). */
  decimals?: number;
}

/** Grouping by hand, for an engine whose Intl is missing or throws. */
function manualFormat(value: number, locale: Locale, decimals: number): string {
  const { group, decimal } = SEPARATORS[locale];
  const negative = value < 0;
  const [whole, fraction] = Math.abs(value).toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? "-" : ""}${grouped}${fraction ? `${decimal}${fraction}` : ""}`;
}

/** 1234.56 as "1,234.56" (en) or "1.234,56" (pt-BR, es). Not-a-number reads as "0". */
export function formatNumber(value: number, locale: Locale, options: NumberOptions = {}): string {
  const decimals = Math.max(0, Math.min(6, options.decimals ?? 0));
  const finite = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(INTL_TAG[locale], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(finite);
  } catch {
    return manualFormat(finite, locale, decimals);
  }
}

/** The symbol for a currency on a screen in `locale`: "$" for dollars in English, "US$" otherwise. */
export function currencySymbol(currency: LocalCurrency, locale: Locale): string {
  if (currency === "USD") return locale === "en" ? "$" : "US$";
  return LOCAL_CURRENCIES.find((c) => c.id === currency)?.symbol ?? currency;
}

/**
 * An amount with its symbol: "$1,234.56", "R$1,234.56" and "Bs 6,000" in English (as the screens
 * write them today); "US$ 1.234,56" and "R$ 1.234,56" in Portuguese and Spanish, where the symbol
 * is followed by a space.
 */
export function formatMoney(amount: number, currency: LocalCurrency, locale: Locale, options: NumberOptions = {}): string {
  const symbol = currencySymbol(currency, locale);
  const negative = Number.isFinite(amount) && amount < 0;
  const digits = formatNumber(Math.abs(amount), locale, options);
  const spaced = locale !== "en" || /^[A-Za-z]+$/.test(symbol);
  return `${negative ? "−" : ""}${symbol}${spaced ? " " : ""}${digits}`;
}

/** 4.2 as "4.2%" (en) or "4,2%" (pt-BR, es): one decimal by default, as Plunko shows rates. */
export function formatPercent(value: number, locale: Locale, digits = 1): string {
  return `${formatNumber(value, locale, { decimals: digits })}%`;
}

/**
 * An amount with no cents when it is whole and two when it is not: "$1,000" and "$12.50" in
 * English, "US$ 1.000" and "US$ 12,50" in Portuguese and Spanish. The rule goals.formatMoney uses.
 */
export function formatAmount(amount: number, currency: LocalCurrency, locale: Locale): string {
  const whole = Number.isFinite(amount) && Math.abs(amount) % 1 === 0;
  return formatMoney(amount, currency, locale, { decimals: whole ? 0 : 2 });
}

/**
 * An amount as a text field holds it: no symbol and no grouping (the field's parser reads one
 * decimal mark), no cents when whole and two when not, with the screen's decimal mark: "1,50" in
 * Portuguese and Spanish, "1.50" in English, "50" for 50. Never JavaScript's String(1.5).
 */
export function amountInputText(amount: number, locale: Locale): string {
  if (!Number.isFinite(amount)) return "";
  const whole = Math.abs(amount) % 1 === 0;
  const text = whole ? String(amount) : amount.toFixed(2);
  return locale === "en" ? text : text.replace(".", ",");
}

/** "14:02" in the phone's own time: the 24-hour clock every Plunko language reads. */
export function formatTime(at: Date): string {
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}
