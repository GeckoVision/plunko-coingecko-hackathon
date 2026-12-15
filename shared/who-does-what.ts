// "Who does what?" (11 Dec 2026): a licensed or specialised partner runs each regulated piece,
// and Plunko says which, in plain words. Every sentence must stay true for today's app:
//   Coinbase: CDP embedded wallets, made at the Google, email or Apple sign-in (social-sign-in.tsx);
//   its key can leave through Coinbase's secure export, Me -> Export my account (app/me/export.tsx);
//   Plunko: pays the network fee through its relay (fee-route.ts) and keeps PLUNKO_EARNINGS_FEE_PCT
//   of earnings when money comes out of a vault (shared/earnings-fee.ts).
// The words live here so the card, the full screen and the tests read one list.
import type { TermId } from "./glossary";
import type { Tr } from "./i18n/catalog";
import { PLUNKO_EARNINGS_FEE_PCT } from "./earnings-fee";

export interface WhoRow {
  /** The company or network, as the saver sees it. */
  who: string;
  /** What it does for the saver, in one or two short sentences. */
  does: string;
  /** What Plunko does not do in that piece; null on Plunko's own row. */
  plunkoDoesnt: string | null;
  /** The glossary word for `who`, so the full screen can open its sheet. */
  term: TermId | null;
}

export const WHO_DOES_WHAT: readonly WhoRow[] = Object.freeze([
  {
    who: "Coinbase",
    does: "Keeps your sign-in wallet secure. You can export its key to Phantom or Solflare under Me.",
    plunkoDoesnt: "Plunko never holds or sees the keys to your wallet.",
    term: "coinbase",
  },
  {
    who: "Circle",
    does: "Issues USDC, the digital dollar. It aims to stay worth US$1.",
    plunkoDoesnt: "Plunko can't issue or freeze USDC.",
    term: "circle",
  },
  {
    who: "Kamino (Steakhouse)",
    does: "Runs the savings fund. Rates change every day; you can lose money.",
    plunkoDoesnt: "Plunko doesn't set the rate or hold the fund's money.",
    term: "kamino",
  },
  {
    who: "Solana",
    does: "The network that records every transfer, in seconds, for under a cent.",
    plunkoDoesnt: "Plunko can't change or undo a transfer.",
    term: "solana",
  },
  {
    who: "Plunko",
    does: "Suggests a plan, shows you every number before you sign, and pays the network fee.",
    plunkoDoesnt: null,
    term: null,
  },
]);

export const WHO_COPY = Object.freeze({
  title: "Who does what?",
  lead: "A partner runs each regulated piece. Here is who does what.",
  /** Plunko's own fee, said on Plunko's row. */
  plunkoFee: `Saving is free. Keeps ${PLUNKO_EARNINGS_FEE_PCT}% of earnings when you withdraw.`,
  closing: "Plunko never holds your money and can't move it without your approval.",
  link: "Who does what?",
  open: "See who does what",
});

/** The partner rows' ids: every row but Plunko's own has a glossary word. */
export type WhoId = "coinbase" | "circle" | "kamino" | "solana";

/**
 * The rows' words keyed by partner, and Plunko's own, in English: what the catalog collects
 * (en.who). Names (Coinbase, Circle, Kamino, Solana, Plunko) are never translated.
 */
export const WHO_LINES = {
  rows: Object.fromEntries(WHO_DOES_WHAT.filter((row) => row.term !== null).map((row) => [row.term, { does: row.does, doesnt: row.plunkoDoesnt ?? "" }])) as Record<
    WhoId,
    { does: string; doesnt: string }
  >,
  plunkoDoes: WHO_DOES_WHAT.find((row) => row.term === null)?.does ?? "",
  /** "Saving is free. Keeps 10% of earnings when you withdraw." */
  plunkoFee: (earnPct: number) => `Saving is free. Keeps ${earnPct}% of earnings when you withdraw.`,
};

/** The rows in the screen's language; the English rows without `t`. */
export function whoRows(t?: Tr): readonly WhoRow[] {
  if (!t) return WHO_DOES_WHAT;
  const words = t.copy.who;
  return WHO_DOES_WHAT.map((row) =>
    row.term === null ? { ...row, does: words.plunkoDoes } : { ...row, does: words.rows[row.term as WhoId].does, plunkoDoesnt: words.rows[row.term as WhoId].doesnt },
  );
}

/** Plunko's own fee line, in the screen's language. */
export function whoFeeLine(t?: Tr): string {
  return t ? t.copy.who.plunkoFee(PLUNKO_EARNINGS_FEE_PCT) : WHO_COPY.plunkoFee;
}
