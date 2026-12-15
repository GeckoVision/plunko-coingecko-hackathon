// The judge path with no money (Long Tail, Dec 2026) and the "Dollar today" card on the goal home,
// in English. Its own section so the catalog stays one spread line per part. Never import the catalog here.
export const JUDGE_PATH_EN = {
  judgePath: {
    /** Under "Confirm my goal" in the preview, which cannot sign by itself. */
    connectToSign: "Connect a wallet to sign",
    /** The goal home, once the free goal text is signed. */
    signedTitle: "Your goal is signed",
    signedFree: "It was free. No money moved.",
    seeSigned: "See what you signed",
  },
  dollarToday: {
    title: "Dollar today",
    /** "Your goal of $600 is about R$ 3.240 today." */
    targetUsd: (usd: string, local: string) => `Your goal of ${usd} is about ${local} today.`,
    /** A goal kept in reais: "Your goal of R$ 3.000 is about $555 today." */
    targetLocal: (local: string, usd: string) => `Your goal of ${local} is about ${usd} today.`,
    /** "Since 2 Nov, the dollar went up 3.1% against the real." */
    up: (pct: string, since: string, against: string) => `Since ${since}, the dollar went up ${pct} ${against}.`,
    down: (pct: string, since: string, against: string) => `Since ${since}, the dollar went down ${pct} ${against}.`,
    flat: (since: string, against: string) => `Since ${since}, the dollar stayed about the same ${against}.`,
    against: { brl: "against the real", ars: "against the peso" },
    past: "This is the past, not a promise.",
    credit: "Data provided by CoinGecko",
    creditFeed: "Data provided by CoinGecko and ExchangeRate-API",
  },
};
