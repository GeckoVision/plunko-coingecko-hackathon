// Plain-English trust copy: the verdict at the top of a check screen, the technical checks
// translated into outcomes a saver cares about, the trust badge that stands in for raw source
// lists, and the line every signing review carries. Pure functions over checks the app already
// computes (shared/kobby.ts tokenFlags/poolFlags), so a verdict cannot disagree with its rows.
import { THRESHOLDS, authorityState, formatPercent, truncateAddress, type Flag, type SourceRef } from "./kobby";
import type { Tr } from "./i18n/catalog";
import { knownIssuerForMint } from "./knownIssuers";
import { earningsFeeExample, PLUNKO_EARNINGS_FEE_PCT } from "./earnings-fee";

/**
 * Who can freeze the money, said precisely (control story, 10 Dec 2026; corrected 11 Dec 2026).
 * USDC's mint on Solana has a freeze authority, and so do USDT's and USDG's, so neither "nobody can
 * freeze it" nor "only USDC's issuer can" is true. Every issuer can; Plunko, banks and cooperatives can't.
 */
export const ISSUER_LINE = "Every digital dollar's issuer can block one account; Circle issues USDC, the one Plunko uses. Plunko, banks and cooperatives can't touch the money in your own wallet.";

export const TRUST_COPY = {
  advanced: "Advanced",
  advancedStrategies: "Advanced strategies (Meteora DLMM and DAMM v2)",
  sourcesDrawer: "View verified data sources (GeckoTerminal by CoinGecko & Solana)",
  verified: "Verified via GeckoTerminal by CoinGecko & Solana",
  verifiedLive: "Verified live via GeckoTerminal by CoinGecko & Solana",
  signer: "You review and sign every move from your own wallet. Plunko never holds your keys.",
  /**
   * The closing line of the path screens. Founder ruling: Plunko advises a best fit, so the
   * screens never disclaim advice; they say whose suggestion it is and who decides.
   */
  suggestion: "Plunko's suggestion. Past days are not a promise. You decide, and your own wallet signs.",
  /** The same, off the path (buy flow, tools): nothing here is Plunko's pick. */
  youDecide: "You decide, and your own wallet signs.",
  /** The trust badge: one line on every path screen. The fee part is added by trustBadgeLine. */
  badge: "Your wallet signs. Plunko never holds your money.",
  /** The badge, opened: what the one line leaves out. */
  badgeMore: `${ISSUER_LINE} Plunko suggests a plan. You decide. Past days are not a promise. The network charges a small fee in SOL. The vault keeps 5% of what it earns.`,
  badgeOpen: "What this means",
  zeroFee: "Plunko fee: $0",
  /**
   * The badge's fee part. Not "$0": taking money out of the savings carries Plunko's fee on
   * earnings (founder, 13 Dec 2026).
   */
  badgeFee: (pct: string) => `Saving is free; Plunko keeps ${pct}% of earnings when you withdraw.`,
  feeLabel: "Plunko fee",
  zeroFeeValue: "$0",
  /** A withdrawal's fee as a review row value: "10% of what it earned = $0.46". */
  earningsFeeValue: (pct: string, amount: string) => `${pct}% of what it earned = ${amount}`,
  /** The same as one line: "Plunko fee: 10% of what it earned = $0.46". */
  earningsFee: (pct: string, amount: string) => `Plunko fee: ${pct}% of what it earned = ${amount}`,
  /** The fee explained with a worked example, in the badge's longer text. */
  feeExample: (pct: string, putIn: string, earned: string, keeps: string, youKeep: string) =>
    `Putting money in from your own wallet is free. When you take money out, Plunko keeps ${pct}% of what it earned, never any of what you put in. Example: you saved ${putIn} and it earned ${earned}: Plunko keeps ${keeps}, you keep ${youKeep}.`,
} as const;

/** The control line under the dream header, and the words around it. */
export const CONTROL_COPY = {
  noWallet: "Nothing moves until your own wallet signs.",
  youSign: "you sign",
  takeOut: "you can take it out",
  opens: "Opens your progress, where you take money out.",
  noDate: "No date yet",
} as const;

/**
 * The trust and control words a screen shows on the path, in English (collected as en.home.trust).
 * TRUST_COPY's other entries (the advanced token checks) are not translated yet.
 */
export const TRUST_WORDS = {
  advanced: TRUST_COPY.advanced,
  verified: TRUST_COPY.verified,
  signer: TRUST_COPY.signer,
  suggestion: TRUST_COPY.suggestion,
  youDecide: TRUST_COPY.youDecide,
  badge: TRUST_COPY.badge,
  badgeMore: TRUST_COPY.badgeMore,
  badgeOpen: TRUST_COPY.badgeOpen,
  zeroFee: TRUST_COPY.zeroFee,
  badgeFee: TRUST_COPY.badgeFee,
  feeLabel: TRUST_COPY.feeLabel,
  zeroFeeValue: TRUST_COPY.zeroFeeValue,
  earningsFeeValue: TRUST_COPY.earningsFeeValue,
  earningsFee: TRUST_COPY.earningsFee,
  feeExample: TRUST_COPY.feeExample,
  control: {
    ...CONTROL_COPY,
    /** "Your wallet 7xKp…3fQa · you sign · you can take it out". */
    line: (wallet: string, youSign: string, takeOut: string) => `Your wallet ${wallet} · ${youSign} · ${takeOut}`,
    spoken: (wallet: string) => `Your wallet ${wallet}. You sign. You can take it out.`,
    /** "By March 2027" under the goal's name. */
    by: (month: string) => `By ${month}`,
  },
} as const;

/**
 * "Your wallet 7xKp…3fQa · you sign · you can take it out": the wallet as its first 4 and last 4
 * characters. Before a wallet is connected: "Nothing moves until your own wallet signs."
 */
export function controlLine(address: string | null | undefined, t?: Tr): string {
  const words = t?.copy.home.trust.control ?? TRUST_WORDS.control;
  if (!address) return words.noWallet;
  return words.line(truncateAddress(address, 4), words.youSign, words.takeOut);
}

/** The same line for a screen reader: full stops, no separator dots. */
export function controlLineSpoken(address: string | null | undefined, t?: Tr): string {
  const words = t?.copy.home.trust.control ?? TRUST_WORDS.control;
  if (!address) return words.noWallet;
  return words.spoken(truncateAddress(address, 4));
}

/** Sign's own line, always visible above the badge: a mismatch stops before anything is sent. */
export const SIGN_STOP_LINE = "Plunko stops anything that does not match what you asked, and nothing is sent.";

/**
 * The Plunko fee line of a move that is not a vault withdrawal, or null. Pass the compiled fee
 * (PLUNKO_FEE_BPS in lib/wallet/phone-policy.ts), never a server field: the line exists only while
 * the code that the guards enforce says 0 bps. A withdrawal prints its earnings fee instead
 * (withdrawFeeLine in shared/buy.ts).
 */
export function zeroFeeLine(feeBps: number, t?: Tr): string | null {
  return feeBps === 0 ? (t?.copy.home.trust ?? TRUST_WORDS).zeroFee : null;
}

/** A percentage as the screen's language writes it ("10", "2,5" in Portuguese). */
function pctText(pct: number, t?: Tr): string {
  const text = pct % 1 === 0 ? String(pct) : pct.toFixed(1);
  return t && t.locale !== "en" ? text.replace(".", ",") : text;
}

/**
 * "Your wallet signs. Plunko never holds your money. Saving is free; Plunko keeps 10% of what it
 * earned when you take money out." The fee part prints only while the compiled fee on putting money
 * in is 0 bps; the percentage is PLUNKO_EARNINGS_FEE_PCT.
 */
export function trustBadgeLine(feeBps: number, t?: Tr): string {
  const words = t?.copy.home.trust ?? TRUST_WORDS;
  return feeBps === 0 ? `${words.badge} ${words.badgeFee(pctText(PLUNKO_EARNINGS_FEE_PCT, t))}` : words.badge;
}

/**
 * The fee with its worked example: you saved $1,000 and it earned $46, Plunko keeps $4.60, you
 * keep $41.40. `money` formats a dollar amount in the screen's language.
 */
export function feeExampleLine(money: (usd: number) => string, t?: Tr): string {
  const words = t?.copy.home.trust ?? TRUST_WORDS;
  const earned = 46;
  const { keepsUsd, youKeepUsd } = earningsFeeExample(earned);
  return words.feeExample(pctText(PLUNKO_EARNINGS_FEE_PCT, t), money(1_000), money(earned), money(keepsUsd), money(youKeepUsd));
}

/** "Plunko fee: 10% of what it earned = $0.46", for a withdrawal that carries `amount`. */
export function earningsFeeLine(amount: string, t?: Tr): string {
  return (t?.copy.home.trust ?? TRUST_WORDS).earningsFee(pctText(PLUNKO_EARNINGS_FEE_PCT, t), amount);
}

/** The review row: "Plunko fee" / "10% of what it earned = $0.46". */
export function earningsFeeRow(amount: string, t?: Tr): { label: string; value: string } {
  const words = t?.copy.home.trust ?? TRUST_WORDS;
  return { label: words.feeLabel, value: words.earningsFeeValue(pctText(PLUNKO_EARNINGS_FEE_PCT, t), amount) };
}

/** The same rule as a review row ("Plunko fee" / "$0"). */
export function zeroFeeRow(feeBps: number, t?: Tr): { label: string; value: string } | null {
  const words = t?.copy.home.trust ?? TRUST_WORDS;
  return feeBps === 0 ? { label: words.feeLabel, value: words.zeroFeeValue } : null;
}

export type VerdictLevel = "conservative" | "moderate" | "high" | "unknown";

export interface Verdict {
  level: VerdictLevel;
  title: string;
  body: string;
}

/** A dollar coin from a named, regulated issuer: the only kind that can be a conservative match. */
export function isDollarCoin(mint: string | null | undefined): boolean {
  return knownIssuerForMint(mint)?.kind === "regulated-stablecoin";
}

function isSevere(flag: Flag): boolean {
  return flag.key.endsWith("-impersonation") || flag.key.includes("-ext-");
}

/**
 * The verdict for a token or a pool, from its flags and the mints it exposes you to.
 * High risk: a look-alike, a risky Token-2022 extension, or two or more things to watch.
 * Conservative match: nothing to watch and every coin is a regulated dollar coin.
 * Everything else with clean checks is Moderate, because its dollar price moves.
 */
export function riskVerdict(flags: Flag[], mints: (string | null | undefined)[]): Verdict {
  const watch = flags.filter((f) => f.tone === "watch");
  const unknown = flags.some((f) => f.tone === "unknown");
  const things = `${watch.length} thing${watch.length === 1 ? "" : "s"}`;
  if (watch.some(isSevere) || watch.length >= 2) {
    return {
      level: "high",
      title: "High risk",
      body: `Not recommended for savings goals. Plunko found ${things} to understand before you put money in.`,
    };
  }
  if (watch.length === 1) {
    return {
      level: "moderate",
      title: "Moderate",
      body: "One check needs a closer look before this goes near a savings goal. Read it below.",
    };
  }
  const allDollar = mints.length > 0 && mints.every((m) => isDollarCoin(m));
  if (allDollar) {
    return {
      level: "conservative",
      title: "Conservative match",
      body: unknown
        ? "A regulated dollar coin with no red flags in the checks Plunko can read. Some values are missing; they are marked below."
        : "A regulated dollar coin with no red flags in the checks Plunko can read. Recommended for a conservative dollar goal.",
    };
  }
  if (unknown) {
    return {
      level: "unknown",
      title: "Can't tell yet",
      body: "No red flags in the values Plunko has, but some are missing, so there is no verdict yet.",
    };
  }
  return {
    level: "moderate",
    title: "Moderate",
    body: "The checks are clean, but its dollar price moves. For a dollar savings goal, a regulated dollar coin holds steadier.",
  };
}

export type Answer = "No" | "Yes" | "Can't tell";

export interface OutcomeRow {
  key: "print" | "freeze" | "concentration";
  question: string;
  answer: Answer;
  /** Whether the answer is the reassuring one, worth a look, or explained by a named issuer. */
  tone: "good" | "watch" | "info" | "unknown";
  detail: string;
}

function authorityOutcome(
  key: "print" | "freeze",
  value: string | null,
  issuerName: string | null,
): OutcomeRow {
  const question = key === "print" ? "Can anyone print more of this token?" : "Can anyone freeze your tokens?";
  const state = authorityState(value);
  if (state === "none") {
    return {
      key,
      question,
      answer: "No",
      tone: "good",
      detail: key === "print" ? "The power to create more was switched off for good." : "The power to freeze was switched off for good.",
    };
  }
  if (state === "unknown") {
    return { key, question, answer: "Can't tell", tone: "unknown", detail: "Plunko could not read this value, so it is left blank rather than guessed." };
  }
  if (issuerName) {
    return {
      key,
      question,
      answer: "Yes",
      tone: "info",
      detail: `${issuerName} holds this power, as expected for this kind of token.`,
    };
  }
  return {
    key,
    question,
    answer: "Yes",
    tone: "watch",
    detail:
      key === "print"
        ? "Someone holds a key that can create more tokens, which can dilute what you hold."
        : "Someone holds a key that can freeze your tokens, so you could not move or sell them.",
  };
}

/** The three technical checks as questions a saver asks, with a Yes/No answer. */
export function outcomeRows(facts: {
  mint: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10Pct: number | null;
}): OutcomeRow[] {
  const issuer = knownIssuerForMint(facts.mint);
  const mintHolder = issuer?.expectsMintAuthority ? issuer.issuer : null;
  const freezeHolder = issuer?.expectsFreezeAuthority ? issuer.issuer : null;
  const top = facts.top10Pct;
  const concentrated = top !== null && top > THRESHOLDS.top10ConcentrationPct;
  const concentration: OutcomeRow =
    top === null
      ? {
          key: "concentration",
          question: "Do a few wallets hold most of it?",
          answer: "Can't tell",
          tone: "unknown",
          detail: "The holder share is missing from the data Plunko has.",
        }
      : {
          key: "concentration",
          question: "Do a few wallets hold most of it?",
          answer: concentrated ? "Yes" : "No",
          tone: concentrated ? (issuer?.concentrationNote ? "info" : "watch") : "good",
          detail:
            issuer?.concentrationNote && concentrated
              ? issuer.concentrationNote
              : `The 10 largest wallets hold ${formatPercent(top, 0)}.${concentrated ? " Big holders selling can move the price fast." : ""}`,
        };
  return [
    authorityOutcome("print", facts.mintAuthority, mintHolder),
    authorityOutcome("freeze", facts.freezeAuthority, freezeHolder),
    concentration,
  ];
}

const PROVIDERS: [RegExp, string][] = [
  // CoinGecko's on-chain endpoints are GeckoTerminal data (CoinGecko's attribution guide).
  [/geckoterminal|coingecko[\s-]*on-?chain/i, "GeckoTerminal"],
  [/coingecko(?![\s-]*on-?chain)/i, "CoinGecko"],
  [/solana|rpc/i, "Solana"],
  [/meteora/i, "Meteora"],
  [/jupiter/i, "Jupiter"],
  [/kamino/i, "Kamino"],
];

/** "Verified via GeckoTerminal & Solana": the providers named in the sources, never the raw endpoints. */
export function trustLineFor(sources: SourceRef[], live = false, t?: Tr): string {
  const words = t?.copy.sources ?? TRUST_SOURCE_WORDS;
  const names = PROVIDERS.filter(([re]) => sources.some((s) => re.test(s.label))).map(([, name]) => name);
  if (names.length === 0) return words.cantTell;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
  return live ? words.verifiedLive(list) : words.verified(list);
}

/** trustLineFor's words in English (collected as en.sources). */
export const TRUST_SOURCE_WORDS = {
  verified: (list: string) => `Verified via ${list}`,
  verifiedLive: (list: string) => `Verified live via ${list}`,
  cantTell: "Source can't tell",
};
