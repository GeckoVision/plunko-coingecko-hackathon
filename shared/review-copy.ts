// The signing review's own words in English (VaultReview, TradeReview, the receipt, the wallet
// status row, the amount field), collected as en.review.screen and en.review.walletRow. Kept out
// of the .tsx files so the catalog can gather them without importing React. Pure.

export const REVIEW_SCREEN_COPY = {
  yourDeposit: "Your deposit",
  yourWithdrawal: "Your withdrawal",
  beforeWallet: "Before your wallet opens",
  checking: "Plunko is checking the transaction on this phone…",
  /** The vault check's verdict; `vault` is the vault's name ("Steakhouse USDC"). */
  vaultCheckPassed: (vault: string) =>
    `Plunko's check on this phone passed: only your wallet signs, it touches only the ${vault} vault and your own accounts, the amount matches what you typed, and this phone's own simulation of these exact bytes moved only that.`,
  chosenVault: "chosen",
  tradeCheckPassed:
    "Plunko's check on this phone passed: only your wallet signs, the amounts match what you asked, nothing goes anywhere except your own accounts, the route and the fees shown, and this phone's own simulation of these exact bytes moved only what you asked.",
  checkNotRun: "Plunko's check has not run yet.",
  holdsEnough: "Your wallet holds enough for this, costs included.",
  cantReadBalances: "Plunko couldn't read your wallet's balances, so it won't send yet.",
  connect: "Connect your wallet",
  sign: "Sign with your wallet",
  signMany: (count: number) => `Sign ${count} transactions with your wallet`,
  prepareAgain: "Prepare it again",
  prepareRestAgain: "Prepare what is left again",
  costs: "Costs",
  receipt: "Receipt",
  transactionOf: (index: number, total: number) => `Transaction ${index} of ${total}`,
  differs: "Differs from check",
  confirmed: "Confirmed",
  rejected: "Rejected",
  confirming: "Confirming…",
  reReadOk: "Plunko re-read this transaction on chain: it is the one checked before signing, and what moved matches.",
  viewSolscan: "View on Solscan",
  details: "Details",
  signature: (signature: string) => `Signature: ${signature}`,
  neverHeldKeys: "Plunko never held your keys. Your wallet signed and sent each transaction.",
  testRunAll: (count: number) => `A test run of all ${count} transactions passed.`,
  testRunOne: "A test run of this transaction passed.",
  testRunFailedAt: (index: number) => `The test run of transaction ${index} did not pass, so it won't be sent.`,
  testRunFailed: "The test run did not pass, so it won't be sent.",
  /** One line per transaction behind Details: "Transaction 1: server simulation passed · 812 of 1232 bytes". */
  simulationLine: (index: number, verdict: string) => `Transaction ${index}: ${verdict}`,
  simulationPassed: "server simulation passed",
  simulationFailed: "server simulation did not pass",
  bytesOf: (size: number, max: number) => ` · ${size} of ${max} bytes`,
  priceRead: (time: string) => `price read ${time}`,
  amountIn: (label: string, unit: string) => `${label} in ${unit}`,
} as const;

/**
 * "Checked on this phone" on a fee-relayed review (lib/wallet/relay-preview.ts). Amounts arrive
 * formatted; `who` is the .skr name or short address the review shows. `walletNote` explains the
 * sheet some wallets show when Plunko's fee service has signed first.
 */
export const RELAY_PREVIEW_COPY = {
  title: "Checked on this phone",
  usdcOut: (amount: string) => `−${amount} USDC from your wallet`,
  usdcIn: (amount: string) => `+${amount} USDC to your wallet`,
  usdcTo: (amount: string, who: string) => `+${amount} USDC to ${who}`,
  sharesIn: "Vault shares arrive in your wallet",
  sharesOut: "Vault shares leave your wallet",
  feePaid: (sol: string) => `Network fee: paid by Plunko (${sol} SOL from you)`,
  walletNote:
    "Your wallet may say it couldn't preview this payment, because Plunko pays the network fee. The numbers above are checked on this phone.",
} as const;

export const WALLET_ROW_COPY = {
  connect: "Connect your wallet",
  copy: "Copy",
  copied: "Copied",
  tryAgain: "Try again",
  walletA11y: (address: string) => `Wallet ${address}`,
} as const;
