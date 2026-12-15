// Fixture arguments for the "addMoney" catalog section's function entries (path -> arguments), and
// the paths whose translation may equal the English (a brand name alone, say). Read by
// tests/i18n-catalog.test.ts. A function not listed here is called with one name, "Phantom".
export const FIXTURES: Record<string, unknown[]> = {
  "addMoney.heading": ["US$ 300", "School costs"],
  "addMoney.realUsdc.rank": [1, 2],
  "addMoney.realUsdc.others": [3],
  "addMoney.realUsdc.line": ["LISTED", ", RANK", "OTHERS"],
  "addMoney.realUsdc.mint": ["EPjF…Dt1v"],
  "addMoney.realUsdc.dataset": ["seeker-lookalikes", "12 Dec 2026"],
};

export const SAME_AS_ENGLISH: Record<"pt-BR" | "es", readonly string[]> = { "pt-BR": [], es: [] };
