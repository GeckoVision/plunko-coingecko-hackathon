// Who the numbers come from, said the same way on every screen, next to the data. CoinGecko's
// attribution guide (read 9 Dec 2026) asks for one of its own phrasings, linked to its site, close
// to the data: we use "Data provided by CoinGecko". Data from CoinGecko's on-chain endpoints is
// GeckoTerminal's, and the guide asks for "On-chain data provided by GeckoTerminal". The UTM tag
// is the guide's optional one. Other providers (Kamino, Jupiter, Jito, Banco Central do Brasil)
// are credited by name only where their data shows. No credit implies a partnership.
// DataCredits (components/kobby/trust.tsx) renders these; nothing else spells one out by hand.
// Gecko is credited as the one that gathers several sources into one feed (founder, 11 Dec 2026):
// "News by Gecko, from Elfa". Each underlying source stays named and linked; Gecko never replaces it.
// CoinGeckoAttribution renders the logo form: the guide's "Price data provided by" next to the
// official logo from CoinGecko's Brand Kit (assets/images/attribution), linked the same way.

import type { Tr } from "./i18n/catalog";

export type DataSourceId = "coingecko" | "geckoterminal" | "kamino" | "jupiter" | "jito" | "bcb" | "elfa" | "gecko" | "coingeckonews";

const UTM = "utm_source=plunko&utm_medium=referral";

export const DATA_SOURCES: Readonly<Record<DataSourceId, { name: string; url: string }>> = Object.freeze({
  coingecko: { name: "CoinGecko", url: `https://www.coingecko.com?${UTM}` },
  // Named with its parent API so a reader sees the data is CoinGecko's (hackathon rule: credit the
  // CoinGecko API on every screen with its data; founder, 14 Dec 2026). The guide's phrasing stays.
  geckoterminal: { name: "GeckoTerminal (CoinGecko API)", url: `https://www.geckoterminal.com?${UTM}` },
  kamino: { name: "Kamino", url: "https://app.kamino.finance" },
  jupiter: { name: "Jupiter", url: "https://jup.ag" },
  jito: { name: "Jito", url: "https://www.jito.network" },
  bcb: { name: "Banco Central do Brasil", url: "https://www.bcb.gov.br" },
  elfa: { name: "Elfa", url: "https://www.elfa.ai" },
  gecko: { name: "Gecko", url: "https://geckovision.tech" },
  // CoinGecko's /news, credited among the sources Gecko gathers, apart from its price data.
  coingeckonews: { name: "CoinGecko", url: `https://www.coingecko.com/en/news?${UTM}` },
});

/** Sources Gecko gathers into its own feed: credited as "from …" after "by Gecko". */
const GATHERED: readonly DataSourceId[] = ["elfa", "coingeckonews"];

/** The credit words, in English (collected as en.home.credits). */
export const CREDIT_COPY = {
  dataBy: "Data provided by",
  onchainBy: "On-chain data provided by",
  newsBy: "News by",
  from: "from",
  news: "News:",
  priceBy: "Price data provided by",
  /** "Opens coingecko.com", for a screen reader. */
  opens: (site: string) => `Opens ${site}`,
} as const;

/** The logo credit: the words placed next to CoinGecko's logo, and what a screen reader says. */
export const COINGECKO_LOGO_CREDIT = Object.freeze({
  lead: "Price data provided by",
  label: "Price data provided by CoinGecko",
  url: DATA_SOURCES.coingecko.url,
});

/**
 * The words before the linked names: GeckoTerminal's on-chain data has its own phrasing. `sep` is
 * what goes before a group after the first: ". " between credits, ", " for "from" after Gecko.
 */
export type CreditGroup = { lead: string; ids: DataSourceId[]; sep: string };

export function creditGroups(sources: readonly DataSourceId[], t?: Tr): CreditGroup[] {
  const words = t?.copy.home.credits ?? CREDIT_COPY;
  const unique = sources.filter((id, index) => sources.indexOf(id) === index);
  const viaGecko = unique.includes("gecko");
  const data = unique.filter((id) => id !== "geckoterminal" && !GATHERED.includes(id) && id !== "gecko");
  const onchain = unique.filter((id) => id === "geckoterminal");
  const news = unique.filter((id) => GATHERED.includes(id));
  const newsGroups: CreditGroup[] = viaGecko
    ? [{ lead: words.newsBy, ids: ["gecko"], sep: ". " }, ...(news.length > 0 ? [{ lead: words.from, ids: news, sep: ", " }] : [])]
    : news.length > 0
      ? [{ lead: words.news, ids: news, sep: ". " }]
      : [];
  return [
    ...(data.length > 0 ? [{ lead: words.dataBy, ids: data, sep: ". " }] : []),
    ...(onchain.length > 0 ? [{ lead: words.onchainBy, ids: onchain, sep: ". " }] : []),
    ...newsGroups,
  ];
}

/** "Data provided by CoinGecko · Kamino": the words a screen reader and a test read. */
export function dataCreditLine(sources: readonly DataSourceId[], t?: Tr): string {
  return creditGroups(sources, t)
    .map((group, index) => `${index > 0 ? group.sep : ""}${group.lead} ${group.ids.map((id) => DATA_SOURCES[id].name).join(" · ")}`)
    .join("");
}

/** The credit id for each events source kobby.weekNews names. */
export const NEWS_SOURCE_IDS: Readonly<Record<"Elfa" | "CoinGecko", DataSourceId>> = Object.freeze({ Elfa: "elfa", CoinGecko: "coingeckonews" });

/**
 * The credits a backtest earns, read from the sources it actually used (BacktestResult.sources),
 * so a dollar run never credits Banco Central and a vault-only run never credits CoinGecko.
 */
export function creditsFromUrls(urls: readonly string[]): DataSourceId[] {
  const ids: DataSourceId[] = [];
  const add = (id: DataSourceId) => {
    if (!ids.includes(id)) ids.push(id);
  };
  const on = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
  for (const raw of urls) {
    let host = "";
    try {
      host = new URL(raw).hostname;
    } catch {
      continue;
    }
    if (on(host, "geckoterminal.com")) add("geckoterminal");
    else if (on(host, "coingecko.com")) add("coingecko");
    else if (on(host, "kamino.finance")) add("kamino");
    else if (on(host, "bcb.gov.br")) add("bcb");
    else if (on(host, "jup.ag")) add("jupiter");
    else if (on(host, "jito.network") || on(host, "jito.wtf")) add("jito");
  }
  return ids;
}
