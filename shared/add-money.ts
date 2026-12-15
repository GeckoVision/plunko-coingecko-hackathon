// Add money (Figma 4a, 11 Dec 2026). Pure: the way in a saver sees and the heading. Sending USDC
// on Solana works from every country, so it is the way in everywhere; it opens Receive.
import type { CountryId } from "./country";
import type { Tr } from "./i18n/catalog";
import { formatMoney } from "./i18n/format";

export type AddWayId = "usdc";
export type AddWay = { id: AddWayId; title: string; body: string; tag: string };

/**
 * Add money's words in English, collected as en.addMoney (shared/i18n/sections/addMoney.en.ts).
 * The helpers below take an optional Tr and speak this English without it.
 */
export const ADD_MONEY_COPY = {
  ways: {
    usdc: { title: "Send USDC", body: "From any wallet or exchange, on Solana.", tag: "Any country" },
  },
  headingPlain: "Add dollars to your own wallet",
  /** "Add $300 to School costs". */
  heading: (amount: string, goal: string) => `Add ${amount} to ${goal}`,
  screen: {
    howToAdd: "How to add money",
    showAddress: "Show my wallet address",
  },
} as const;

function words(t?: Tr): Omit<Tr["copy"]["addMoney"], "realUsdc"> {
  return t ? t.copy.addMoney : ADD_MONEY_COPY;
}

function way(id: AddWayId, t?: Tr): AddWay {
  const w = words(t).ways[id];
  return { id, title: w.title, body: w.body, tag: w.tag };
}

/** The ways in. Sending USDC on Solana works everywhere, whatever the country step answered. */
export function addWays(_input: { country: CountryId | null }, t?: Tr): AddWay[] {
  return [way("usdc", t)];
}

/** "Add $300 to School costs"; without a monthly step, the plain heading. */
export function addHeading(input: { monthlyUsd: number | null; goalPhrase: string | null }, t?: Tr): string {
  const { monthlyUsd, goalPhrase } = input;
  if (monthlyUsd === null || !(monthlyUsd > 0) || !goalPhrase) return words(t).headingPlain;
  return words(t).heading(formatMoney(Math.ceil(monthlyUsd), "USD", t?.locale ?? "en"), goalPhrase);
}
