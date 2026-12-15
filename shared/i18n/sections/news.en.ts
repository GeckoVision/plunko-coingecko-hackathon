// The News screen (app/news.tsx) and the "See all news" link on the This week card, in English.
// Headlines are never translated: they show as each publisher wrote them, and the screen says so.
export const NEWS_EN = {
  news: {
    title: "News",
    lead: "What moved this week, gathered from public sources.",
    seeAll: "See all news",
    seeAllHint: "Opens the News screen",
    pricesTitle: "Prices this week",
    cryptoTitle: "Crypto news",
    worldTitle: "World economy",
    worldLead: "What moved the world's markets this week, and why, in plain words.",
    worldOriginal: "Summaries in your language; source titles in their original language.",
    worldCredit: (at: string) => `Summary by Plunko from the sources below, gathered with Gecko. Read ${at}.`,
    original: "Headlines in their original language.",
    openSource: "Open the source",
    opensHint: "Opens the publisher's page in the browser",
    loading: "Reading the news…",
    empty: "No news could be read right now. Try again later.",
    retry: "Try again",
    sparkLabel: (coin: string) => `${coin} price over the last 7 days`,
  },
};
