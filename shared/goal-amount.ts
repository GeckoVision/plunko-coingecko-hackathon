// The amount on the quickstart's last screen (Seeker bug, 11 Dec 2026): switching the currency it is
// typed in used to empty the field, and an empty field still let "Choose a plan" through, so the
// plan screen fell back to its $1,000 example. Now a switch converts at the rates the screen
// already reads, or keeps the amount where it was and says why; and the button waits for an
// amount worth at least a dollar. Pure, no React.
import { perDollar, toDollars, type UsdcRate } from "./country";
import { LOCAL_CURRENCIES, type LocalCurrency } from "./goals";
import { ONBOARDING_COPY, parseTarget } from "./onboarding";
import type { Tr } from "./i18n/catalog";

/** The USDC rates read so far, per currency. Dollars need none. */
export type RateBook = Partial<Record<LocalCurrency, UsdcRate | null | undefined>>;

export type EntrySwitch = {
  ok: boolean;
  /** The currency the amount is typed in after the tap: the new one, or the old one when it could not convert. */
  entry: LocalCurrency;
  typed: string;
  /** Why the amount stayed in the old currency; null when the switch went through. */
  note: string | null;
};

export const AMOUNT_COPY = {
  needAmount: "Add an amount to continue.",
  /** "There is no rate for euros right now, so the amount stays in reais." */
  noRate: (missing: string, stays: string) => `There is no rate for ${missing} right now, so the amount stays in ${stays}.`,
} as const;

function nameOf(currency: LocalCurrency): string {
  return (LOCAL_CURRENCIES.find((c) => c.id === currency)?.label ?? currency).toLowerCase();
}

/** "There is no rate for euros right now, so the amount stays in reais." */
export function noRateNote(missing: LocalCurrency, stays: LocalCurrency, t?: Tr): string {
  if (t) return t.copy.onboarding.amountGate.noRate(t.copy.currencyName[missing], t.copy.currencyName[stays]);
  return AMOUNT_COPY.noRate(nameOf(missing), nameOf(stays));
}

/**
 * The tap on a currency chip. The typed amount is converted through dollars and kept whole; it is
 * never emptied. With no rate for either side, the entry stays where it was, amount and all.
 */
export function switchEntryAmount(typed: string, from: LocalCurrency, to: LocalCurrency, rates: RateBook, t?: Tr): EntrySwitch {
  const amount = parseTarget(typed);
  if (amount === null || from === to) return { ok: true, entry: to, typed, note: null };
  const fromPer = perDollar(from, rates[from]);
  const toPer = perDollar(to, rates[to]);
  if (fromPer === null) return { ok: false, entry: from, typed, note: noRateNote(from, from, t) };
  if (toPer === null) return { ok: false, entry: from, typed, note: noRateNote(to, from, t) };
  const converted = Math.max(1, Math.round((amount / fromPer) * toPer));
  return { ok: true, entry: to, typed: String(converted), note: null };
}

export type AmountGate = { ok: true; usd: number; reason: null } | { ok: false; usd: null; reason: string };

/**
 * Whether the amount may go on to the plan: a number, convertible to dollars, worth at least $1.
 * The reason is the one line the screen shows under the button.
 */
export function amountGate(typed: string, entry: LocalCurrency, rate: UsdcRate | null | undefined): AmountGate {
  const amount = parseTarget(typed);
  if (amount === null) return { ok: false, usd: null, reason: AMOUNT_COPY.needAmount };
  const usd = toDollars(amount, entry, rate);
  if (usd === null) return { ok: false, usd: null, reason: ONBOARDING_COPY.noRate };
  if (Math.round(usd) < 1) return { ok: false, usd: null, reason: AMOUNT_COPY.needAmount };
  return { ok: true, usd, reason: null };
}
