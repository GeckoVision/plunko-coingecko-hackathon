// Fixture arguments for the "review" catalog section's function entries (path -> arguments), and the
// paths whose translation may equal the English (a brand name alone, say). Read by
// tests/i18n-catalog.test.ts. A function not listed here is called with one name, "Phantom".
export const FIXTURES: Record<string, unknown[]> = {
  "review.screen.vaultCheckPassed": ["Steakhouse USDC"],
  "review.relayPreview.usdcOut": ["0.10"],
  "review.relayPreview.usdcIn": ["0.10"],
  "review.relayPreview.usdcTo": ["0.10", "maria.skr"],
  "review.relayPreview.feePaid": ["0"],
  "review.screen.signMany": [3],
  "review.screen.transactionOf": [2, 3],
  "review.screen.signature": ["4Nd1mBq9"],
  "review.screen.testRunAll": [3],
  "review.screen.testRunFailedAt": [2],
  "review.screen.simulationLine": [2, "ok-verdict"],
  "review.screen.bytesOf": [812, 1232],
  "review.screen.priceRead": ["14:02"],
  "review.screen.amountIn": ["Amount", "USDC"],
  "review.buy.amount.cap": ["US$ 50"],
  "review.buy.lostRent": [2, "0,143", "US$ 21,43", "US$ 50"],
  "review.buy.rows.about": ["9,35"],
  "review.buy.costs.back": ["0,002 SOL"],
  "review.buy.costs.noBack": ["0,002 SOL"],
  "review.buy.costs.partBack": ["0,07 SOL", "0,002 SOL"],
  "review.buy.funding.needWithRent": ["0,01 SOL", "0,002 SOL"],
  "review.buy.funding.needSol": ["0,01 SOL"],
  "review.buy.funding.needUsdc": ["12,5 USDC"],
  "review.walletRow.walletA11y": ["4Nd1…mBq9"],
  "review.messageLines.tooBig": [1300, 1232],
  "review.vault.canFall": ["US$ 942"],
  "review.vault.now": ["US$ 1,2 mi", "US$ 22,6 mi"],
};

export const SAME_AS_ENGLISH: Record<"pt-BR" | "es", readonly string[]> = { "pt-BR": [], es: [] };
