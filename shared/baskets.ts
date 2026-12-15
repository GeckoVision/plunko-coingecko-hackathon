// The baskets menu (founder, 9 Dec 2026 evening): what each place the money can go is, and how
// they differ, one row each. Steady dollars, Higher yield and Ready dollars (kept in the wallet);
// for a saver in Brazil, the CDB at their own bank as a comparison. JitoSOL is not a basket: it
// left the profiles, and its swap stays under Learn -> Advanced. Pure, no React.
import { CDI_LAST_12M, cdbNetPct, type PlanPartId } from "./best-fit";
import { deviceInBrazil, type RegionHints } from "./reais";
import type { Currency } from "./goals";
import type { Tr } from "./i18n/catalog";
import { formatPercent } from "./i18n/format";
import type { VaultRates } from "./vault";

export const BASKET_IDS = Object.freeze(["steady", "higher", "keep", "cdb"] as const);
export type BasketId = (typeof BASKET_IDS)[number];

export interface Basket {
  id: BasketId;
  name: string;
  /** How fast it comes out, in a few words. */
  out: string;
  icon: "shield-half-outline" | "trending-up-outline" | "wallet-outline" | "business-outline";
  /** The plan part behind it; null for the CDB, which Plunko cannot buy. */
  part: PlanPartId | null;
}

export const BASKETS: Readonly<Record<BasketId, Basket>> = Object.freeze({
  steady: { id: "steady", name: "Steady dollars", out: "Usually out the same day", icon: "shield-half-outline", part: "steady" },
  higher: { id: "higher", name: "Higher yield", out: "Can wait in line to come out", icon: "trending-up-outline", part: "higher" },
  keep: { id: "keep", name: "Ready dollars", out: "In your wallet, out any day", icon: "wallet-outline", part: "keep" },
  cdb: { id: "cdb", name: "CDB at your bank", out: "Usually daily, at your bank", icon: "business-outline", part: null },
});

export function isBasketId(value: unknown): value is BasketId {
  return BASKET_IDS.includes(value as BasketId);
}

/** The baskets a saver sees, in this order. The CDB only for a goal in reais or a phone in Brazil. */
export function visibleBaskets(currency: Currency, hints: RegionHints | null | undefined): BasketId[] {
  const brazil = currency === "BRL" || deviceInBrazil(hints);
  return BASKET_IDS.filter((id) => id !== "cdb" || brazil);
}

/**
 * A basket's yearly rate: Kamino's last-90-days figure for the two vaults (null until read), 0 for
 * dollars kept in the wallet, and the CDB's after-tax rate for a one-year hold from Banco Central's
 * CDI. Each is a past rate, never a promise.
 */
export function basketRatePct(id: BasketId, rates: VaultRates | null | undefined): number | null {
  if (id === "keep") return 0;
  if (id === "cdb") return cdbNetPct(12);
  const rate = rates && rates.ok ? rates.parts[id]?.last90dPct : undefined;
  return typeof rate === "number" && Number.isFinite(rate) ? rate : null;
}

/** The baskets' words; the catalog gathers them as `baskets`, and every language fills the same shape. */
export const BASKET_WORDS = Object.freeze({
  items: {
    steady: { name: BASKETS.steady.name, out: BASKETS.steady.out },
    higher: { name: BASKETS.higher.name, out: BASKETS.higher.out },
    keep: { name: BASKETS.keep.name, out: BASKETS.keep.out },
    cdb: { name: BASKETS.cdb.name, out: BASKETS.cdb.out },
  } satisfies Record<BasketId, { name: string; out: string }>,
  reading: "Reading the rate…",
  zero: "0% a year. It does not grow.",
  about: (pct: string) => `About ${pct} a year`,
  aboutAfterTax: (pct: string) => `About ${pct} a year after tax`,
  /** The Baskets screen. */
  eyebrow: "Baskets",
  title: "Where your money can go",
  rowA11y: (name: string, rate: string, out: string) => `${name}. ${rate}. ${out}. Opens its page.`,
  ratesRead: (stamp: string) => `rates read ${stamp}`,
  /** One basket's page. */
  page: {
    example: (amount: string, months: number, gain: string) => `${amount} for ${months} months at this rate ≈ +${gain}`,
    today: "Today",
    months: (months: number) => `${months} months`,
    chartA11y: (amount: string, months: number, pct: string, past: string) => `${amount} held ${months} months at about ${pct} a year. ${past}.`,
    details: "Details",
    howFast: "How fast it comes out",
    cdbGross: (pct: string, window: string) => `${pct} a year before tax (CDI, ${window}).`,
    whoPays: "Who pays you?",
    howLose: "How could you lose it?",
    takeOut: "Can you take it out?",
    tax: "Tax",
    checkUsdc: "Check that this is the real USDC",
    choosePlan: "Choose a plan",
  },
});

type BasketWords = typeof BASKET_WORDS;
const basketWords = (tr?: Tr): BasketWords => (tr?.copy.baskets as BasketWords | undefined) ?? BASKET_WORDS;

/** One basket in the screen's language. */
export function basketFor(id: BasketId, tr?: Tr): Basket {
  if (!tr || tr.locale === "en") return BASKETS[id];
  return { ...BASKETS[id], ...basketWords(tr).items[id] };
}

/** The Baskets screen's own words. */
export function basketScreenWords(tr?: Tr): BasketWords {
  return basketWords(tr);
}

/** "About 4.4% a year", "0% a year", or "Reading the rate…". */
export function basketRateLine(id: BasketId, rates: VaultRates | null | undefined, tr?: Tr): string {
  const w = basketWords(tr);
  const pct = basketRatePct(id, rates);
  if (pct === null) return w.reading;
  if (pct === 0) return w.zero;
  const shown = tr && tr.locale !== "en" ? formatPercent(pct, tr.locale) : `${pct.toFixed(1)}%`;
  return id === "cdb" ? w.aboutAfterTax(shown) : w.about(shown);
}

/** Where the CDB's rate comes from, for its page. */
export const CDB_RATE_SOURCE = CDI_LAST_12M.source;
