// Fixture arguments for the "account" and "planCard" sections (path -> arguments), and the paths
// whose translation may equal the English (a brand alone). Read by tests/i18n-catalog.test.ts.
export const FIXTURES: Record<string, unknown[]> = {
  "account.signedInWith": ["Google", "AD4H…aA9b"],
  "account.linkedLine": ["Google, ana@example.com"],
  "account.lastTime": ["Google"],
  "planCard.atThatRate": ["$1,040 by March 2027"],
  "planCard.dreamReach": ["$84", "Lisbon", "June 2027"],
};

const BRANDS = ["account.way.google", "account.way.apple", "account.lastWay.google", "account.lastWay.apple"];

export const SAME_AS_ENGLISH: Record<"pt-BR" | "es", readonly string[]> = {
  "pt-BR": BRANDS,
  es: BRANDS,
};
