// Fixture arguments for the "parts", "partView", "profileDetail", "sources", "ui" and "seekerSave"
// sections (path -> arguments), and the paths whose translation may equal the English (a currency
// spelled the same). Read by tests/i18n-catalog.test.ts.
export const FIXTURES: Record<string, unknown[]> = {
  "parts.rate.fixedReading": ["About 4.1% a year", "9 Dec 2026"],
  "parts.instant.scarce": ["$942", "$22.6M"],
  "parts.instant.higherNow": ["$1.2M", "5", "about $942 of $22.6M"],
  "parts.instant.steadyNow": ["$9.2M", "69"],
  "parts.instant.yoursSome": ["$20.00", "$942"],
  "parts.goal.away": ["dollars", 5],
  "profileDetail.partA11y": ["50", "Steady dollars"],
  "sources.read": ["Dec 12, 2:05 PM", "ok"],
  "sources.ago.minutes": [5],
  "sources.ago.hours": [3],
  "sources.ago.days": [2],
  "ui.jarA11y": ["40", "$1.20"],
};

export const SAME_AS_ENGLISH: Record<"pt-BR" | "es", readonly string[]> = {
  "pt-BR": ["parts.goal.money.EUR", "parts.goal.money.BRL"],
  es: ["parts.goal.money.EUR"],
};
