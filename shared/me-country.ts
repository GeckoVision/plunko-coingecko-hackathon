// Me · Country and currency (Figma 9c, 11 Dec 2026). The same country the onboarding asked for
// (KobbyState.country): changing it here changes the local currency shown next to dollars. Money
// comes in by sending USDC on Solana in every country (shared/add-money.ts). Goals keep their own
// currency; nothing is converted.
import { COUNTRIES, type CountryId } from "./country";
import { ME_COPY } from "./login-copy";

export const ME_COUNTRY_COPY = {
  eyebrow: ME_COPY.country.eyebrow,
  title: "Country and currency",
  intro: "Your country sets the local currency shown next to dollars. Each goal keeps its own currency.",
  save: "Save",
  saved: "Saved. Local amounts now use this country's currency.",
  goalsEyebrow: "Your goals keep their currency",
  none: ME_COPY.country.none,
} as const;

export type CountryCard = { id: CountryId; title: string; way: string; tag: string };

/** One card per country: its name, how money comes in, and the currency shown next to dollars. */
export function countryCards(): CountryCard[] {
  return COUNTRIES.map((country) => ({
    id: country.id,
    title: country.label,
    way: "Send USDC",
    tag: country.currency === "USD" ? "Amounts in dollars" : `Amounts also in ${country.currency}`,
  }));
}

/**
 * The line on the Me tab's entry card: "Bolivia · amounts also in BOB". `words` and `labels` are the
 * screen's language (useCopy().me.country and useCopy().country); English when left out.
 */
export function countrySummary(
  country: CountryId | null,
  words: { none: string; alsoIn: (country: string, currency: string) => string; inDollars: (country: string) => string } = ME_COPY.country,
  labels?: Partial<Record<CountryId, { label: string }>>,
): string {
  const found = COUNTRIES.find((c) => c.id === country);
  if (!found) return words.none;
  const label = labels?.[found.id]?.label ?? found.label;
  return found.currency === "USD" ? words.inDollars(label) : words.alsoIn(label, found.currency);
}

/** The rows under the cards: each goal and the currency it is kept in. */
export function goalCurrencyRows(goals: readonly { label: string; currency: string }[]): { label: string; value: string }[] {
  return goals.map((goal) => ({ label: goal.label, value: goal.currency }));
}
