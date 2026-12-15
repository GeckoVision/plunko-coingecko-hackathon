// "Words you'll see" (11 Dec 2026): one plain word for each term a first-run screen uses, so a
// saver who has only ever banked at Itaú can read every screen. `plain` is what the screen says;
// `precise` is the real name, shown when the saver taps the word; `sentence` says what it is and
// `why` says why the saver meets it. Every sentence must stay true: no promises, no forecasts.
// The single source of truth for the term ids: screens import TermId from here, never redeclare it.
// The ids stay English in every language; the words per language live in the catalog (glossary.terms).
import type { Tr } from "./i18n/catalog";

export const TERM_IDS = Object.freeze([
  "usdc",
  "wallet",
  "address",
  "network-fee",
  "vault",
  "queue",
  "lending",
  "rate",
  "circle",
  "coinbase",
  "kamino",
  "steady",
  "higher",
  "solana",
  "sol",
  "freeze",
  "signature",
] as const);

export type TermId = (typeof TERM_IDS)[number];

export interface Term {
  id: TermId;
  /** The word the screen shows. */
  plain: string;
  /** The real name, shown in the sheet and read by screen readers. */
  precise: string;
  /** What it is, in one or two short sentences. */
  sentence: string;
  /** Why the saver meets it in Plunko. */
  why: string;
}

export const GLOSSARY: Readonly<Record<TermId, Term>> = Object.freeze({
  usdc: {
    id: "usdc",
    plain: "digital dollar",
    precise: "USDC",
    sentence: "A digital dollar issued by Circle. It aims to stay worth US$1; its price in reais moves with the dollar.",
    why: "Your savings are kept in USDC, so they follow the dollar, not your local currency.",
  },
  wallet: {
    id: "wallet",
    plain: "your account",
    precise: "Wallet",
    sentence: "Where your digital dollars are kept. Your wallet signs every move; Plunko never holds your money.",
    why: "Every deposit starts here, and every withdrawal comes back here.",
  },
  address: {
    id: "address",
    plain: "account number",
    precise: "Wallet address",
    sentence: "A long code of letters and numbers that names your wallet. People send money to it; nobody can take money with it.",
    why: "To receive money, you share it like an account number. Check it before you send.",
  },
  "network-fee": {
    id: "network-fee",
    plain: "transfer fee",
    precise: "Network fee (Solana)",
    sentence: "Under 1 cent. Plunko pays it.",
    why: "Every transfer on Solana pays a small fee to the network that records it.",
  },
  vault: {
    id: "vault",
    plain: "savings fund",
    precise: "Vault (Kamino Earn vault)",
    sentence: "A pool of digital dollars lent to borrowers. The interest they pay is shared among everyone in it.",
    why: "Your plan puts money in one or two of these to earn interest.",
  },
  queue: {
    id: "queue",
    plain: "waiting line",
    precise: "Withdrawal queue",
    sentence: "When most of a fund is lent out, a withdrawal waits until loans are repaid. Plunko cannot tell you how long.",
    why: "Money in Higher return can wait in this line before it comes out.",
  },
  lending: {
    id: "lending",
    plain: "lending",
    precise: "Lending",
    sentence: "Your dollars are lent to borrowers who pay interest. If a borrower does not pay back, the fund can lose money.",
    why: "This is where the interest in your plan comes from.",
  },
  rate: {
    id: "rate",
    plain: "yearly rate, past 90 days",
    precise: "APY, last 90 days",
    sentence: "What a fund paid over the last 90 days, shown as a yearly figure. A past rate, not a promise.",
    why: "Rates change every day. Ninety days shows more than one day can.",
  },
  circle: {
    id: "circle",
    plain: "Circle",
    precise: "Circle (USDC issuer)",
    sentence: "The US company that issues USDC. It can block the USDC at one address, for example on a court order.",
    why: "Circle is the one company that can freeze your digital dollars.",
  },
  coinbase: {
    id: "coinbase",
    plain: "Coinbase",
    precise: "Coinbase (sign-in wallets)",
    sentence: "A US company. Its service creates your wallet when you sign in with Google, Apple or email.",
    why: "If you signed in that way, Coinbase's service made your wallet.",
  },
  kamino: {
    id: "kamino",
    plain: "Kamino",
    precise: "Kamino Finance",
    sentence: "A lending app on Solana. Plunko's savings funds run on it.",
    why: "The rates and your earnings figures are read from Kamino.",
  },
  steady: {
    id: "steady",
    plain: "Steady dollars",
    precise: "Steakhouse USDC vault (Kamino)",
    sentence: "A conservative dollar lending fund, managed by Steakhouse on Kamino.",
    why: "The part of a plan that usually comes out the same day.",
  },
  higher: {
    id: "higher",
    plain: "Higher return",
    precise: "Higher yield: RWA USDC vault (Kamino)",
    sentence: "A dollar lending fund, managed by RockawayX on Kamino, that lends to companies against real-world assets.",
    why: "It has paid more than Steady dollars, and a withdrawal can wait in line.",
  },
  solana: {
    id: "solana",
    plain: "Solana",
    precise: "Solana (blockchain)",
    sentence: "A public network that moves and records digital dollars. Anyone can look up a transfer on it.",
    why: "Your wallet and the savings funds live on Solana.",
  },
  sol: {
    id: "sol",
    plain: "SOL",
    precise: "SOL (Solana's coin)",
    sentence: "Solana's own coin. Its price goes up and down a lot.",
    why: "Transfer fees are paid in SOL. Plunko pays them.",
  },
  freeze: {
    id: "freeze",
    plain: "block",
    precise: "Freeze",
    sentence: "Circle can block the USDC at one address so it cannot move. No bank or app can.",
    why: "The short lesson shows who can touch your money and who cannot.",
  },
  signature: {
    id: "signature",
    plain: "confirmation",
    precise: "Signature (transaction signature)",
    sentence: "Your wallet's approval of one transfer. Nothing moves without it.",
    why: "Each move gets a code you can look up on Solana, like a receipt number.",
  },
});

export function isTermId(value: unknown): value is TermId {
  return TERM_IDS.includes(value as TermId);
}

export function term(id: TermId, tr?: Tr): Term {
  const text = tr && tr.locale !== "en" ? tr.copy.glossary.terms[id] : undefined;
  return text ? { id, ...text } : GLOSSARY[id];
}

/** What a screen reader says for a term: the plain word, then the real name. */
export function termAccessibilityLabel(id: TermId, tr?: Tr): string {
  const t = term(id, tr);
  const tap = (tr?.copy.glossary ?? GLOSSARY_COPY).tapForMeaning;
  return t.plain.toLowerCase() === t.precise.toLowerCase() ? `${t.plain}. ${tap}` : `${t.plain}, ${t.precise}. ${tap}`;
}

/** The "Words you'll see" list: every term, by its plain word, A to Z in the screen's language. */
export function glossaryList(tr?: Tr): Term[] {
  const locale = tr?.locale ?? "en";
  return TERM_IDS.map((id) => term(id, tr)).toSorted((a, b) => a.plain.localeCompare(b.plain, locale, { sensitivity: "base" }));
}

/** The term words per id, for the English catalog to gather. */
export function termTexts(): Record<TermId, Omit<Term, "id">> {
  const out = {} as Record<TermId, Omit<Term, "id">>;
  for (const id of TERM_IDS) {
    const { id: _id, ...text } = GLOSSARY[id];
    out[id] = text;
  }
  return out;
}

export type GlossaryRow = { id: TermId; title: string; realName: string | null; sentence: string; why: string };

/** One row of the list: the plain word as a heading, and the real name only when it differs. */
export function glossaryRows(tr?: Tr): GlossaryRow[] {
  const words = tr?.copy.glossary ?? GLOSSARY_COPY;
  return glossaryList(tr).map((t) => ({
    id: t.id,
    title: t.plain.charAt(0).toUpperCase() + t.plain.slice(1),
    realName: t.precise.toLowerCase() === t.plain.toLowerCase() ? null : `${words.realName}: ${t.precise}`,
    sentence: t.sentence,
    why: t.why,
  }));
}

export const GLOSSARY_COPY = {
  title: "Words you'll see",
  lead: "Plunko uses plain words. Tap any word with a dotted line to see its real name.",
  realName: "Real name",
  why: "Why you see it",
  close: "Close",
  link: "Words you'll see",
  tapForMeaning: "Tap for its meaning.",
} as const;
