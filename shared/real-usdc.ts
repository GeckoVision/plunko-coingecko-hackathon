// "Is this the real USDC?": one line from our Gecko dataset `seeker-lookalikes` (bundled at
// shared/data/seeker-lookalikes.json), the anti-scam answer a saver sees before any deposit.
// Every value shown here was read from CoinGecko's on-chain endpoints (/search/pools and the
// token info), so the credit is "On-chain data provided by GeckoTerminal", with the dataset's
// name and read date. The dataset's rank is its own order (listed on CoinGecko first, then the
// largest pool), never CoinGecko's market rank, and the copy says so.
import lookalikeData from "./data/seeker-lookalikes.json";
import { LOOKALIKES, truncateAddress, type LookalikeToken } from "./kobby";
import { USDC_MINT } from "./trade";
import type { Tr } from "./i18n/catalog";

export const LOOKALIKE_DATASET = Object.freeze({
  name: "seeker-lookalikes",
  builtAt: (lookalikeData as { built_at: string }).built_at,
});

export interface RealUsdcCheck {
  real: LookalikeToken;
  copies: LookalikeToken[];
  /** How many USDC tokens the dataset ranked, the real one included. */
  total: number;
}

/** The real USDC row and the other tokens on Solana that use the name, from the dataset. */
export function realUsdcCheck(rows: readonly LookalikeToken[] = LOOKALIKES): RealUsdcCheck | null {
  const usdc = rows.filter((row) => row.searchedSymbol === "USDC");
  const real = usdc.find((row) => row.mint === USDC_MINT);
  if (!real) return null;
  const copies = usdc.filter((row) => row.mint !== USDC_MINT).sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
  return { real, copies, total: usdc.length };
}

/** The check's words in English, collected as en.addMoney.realUsdc. */
export const REAL_USDC_COPY = {
  listed: "listed on CoinGecko",
  notListed: "not listed on CoinGecko",
  cantTell: "CoinGecko listing can't tell",
  listingCantTell: "listing can't tell",
  /** ", rank 1 of 2 by name". */
  rank: (rank: number, total: number) => `, rank ${rank} of ${total} by name`,
  noOthers: "no other token uses the name USDC on Solana",
  oneOther: "1 other token uses the name USDC on Solana",
  others: (count: number) => `${count} other tokens use the name USDC on Solana`,
  line: (listed: string, rank: string, others: string) => `Real USDC: ${listed}${rank}; ${others}.`,
  mint: (short: string) => `Real USDC is ${short}. Check your wallet shows the same address.`,
  rankNote: "Rank is the order in our dataset: listed on CoinGecko first, then the largest pool. It is not CoinGecko's market rank.",
  seeCopies: "See the copies",
  dataset: (name: string, date: string) => `Gecko dataset ${name}, read ${date}`,
} as const;

function words(t?: Tr): Tr["copy"]["addMoney"]["realUsdc"] {
  return t ? t.copy.addMoney.realUsdc : REAL_USDC_COPY;
}

/** "Real USDC: listed on CoinGecko, first of 2 by name; 1 other token uses the name USDC on Solana." */
export function realUsdcLine(check: RealUsdcCheck, t?: Tr): string {
  const w = words(t);
  const listed = check.real.listed === true ? w.listed : check.real.listed === false ? w.notListed : w.cantTell;
  const rank = check.real.rank !== null ? w.rank(check.real.rank, check.total) : "";
  const others = check.copies.length === 0 ? w.noOthers : check.copies.length === 1 ? w.oneOther : w.others(check.copies.length);
  return w.line(listed, rank, others);
}

/** The short mint the saver can compare with their wallet: "EPjF…Dt1v". */
export function realUsdcMintLine(check: RealUsdcCheck, t?: Tr): string {
  return words(t).mint(truncateAddress(check.real.mint, 4));
}

/** One copy in the Details list: symbol, short mint, listed or not. */
export function copyLine(token: LookalikeToken, t?: Tr): string {
  const w = words(t);
  const listed = token.listed === true ? w.listed : token.listed === false ? w.notListed : w.listingCantTell;
  return `${token.symbol} · ${truncateAddress(token.mint, 4)} · ${listed}`;
}

/** What "rank" means here, in Details. */
export const RANK_NOTE = REAL_USDC_COPY.rankNote;
