// Server error codes in English (part 2c, i18n plan §4). The server throws a code and its params
// (shared/server-errors.ts); this English text is both the message the server writes and the
// template the client falls back to. Templates are plain strings with {placeholders}, so the
// catalog test checks every language keeps the same ones. A numeric param is written in the
// screen's own digits ("10,000" here, "10.000" in Portuguese). Never import the catalog here.
export const ERRORS_EN = {
  serverErrors: {
    /** Shown behind the sentence, over the raw message. */
    details: "Details",
    /** The skeleton of a failure line on a screen (shared/plain-error.ts). */
    plain: {
      couldNot: "Plunko couldn't {action} right now.",
      connection: "The connection dropped. Check your internet and try again.",
      busy: "A data source is busy. Try again in a minute.",
      tryLater: "Try again in a minute.",
      nothingSent: "Nothing was sent.",
      prepareFallback: "Plunko couldn't prepare this.",
    },
    /** What the screen was doing, mid-sentence after "Plunko couldn't". */
    actions: {
      prepareWithdrawal: "prepare the withdrawal",
      readVault: "read your vault savings",
      prepareSwap: "prepare the swap",
      prepareDeposit: "prepare the deposit",
      readWallet: "read your wallet",
      runBacktest: "run the backtest",
    },
    codes: {
      // Backtests (server/services/backtest.ts)
      backtestNoVaultHistory: "Kamino has no history for that vault in those dates.",
      backtestHistoryUnread: "Plunko couldn't read the history for {name} right now. Try again in a minute.",
      backtestTooShort: "There isn't enough history shared by every part in those dates to run a backtest.",
      // Addresses (server/services/solana.ts)
      addressInvalid: "That address does not look like a Solana address.",
      addressInvalidWallet: "That wallet does not look like a Solana address.",
      addressInvalidPosition: "That position does not look like a Solana address.",
      addressInvalidPool: "That pool does not look like a Solana address.",
      addressInvalidMint: "That token mint does not look like a Solana address.",
      // Pools (server/services/liquidity.ts)
      poolBinStepChanged: "The pool's bin step changed.",
      poolNotSolUsdc: "The pool's tokens are not SOL and USDC.",
      poolPriceUnread: "The pool's current price couldn't be read.",
      // Tokens (server/services/tokens.ts)
      tokenMintNotFound: "Solana could not find a token with that mint address.",
      tokenMintUnreadable: "That address is not a readable SPL token mint.",
      tokenNotMint: "That address is not a token mint. It may be a wallet or a token account.",
      // Shared pots (server/services/pots.ts, shared/pots.ts)
      potSignatureMismatch: "The signature doesn't match this wallet. Sign again.",
      potSignatureUsed: "That signature was already used. Sign again.",
      potSignatureOld: "That signature is too old. Sign again.",
      potWalletLimit: "A wallet can be in {max} pots at most. Leave one first.",
      potFull: "This pot is full: {max} people at most.",
      potUnavailable: "Shared pots aren't available right now. Try again in a moment.",
      potCodeTaken: "That pot code is taken. Start the pot again.",
      potNotFound: "No pot has that code. Check it with the person who sent it.",
      potTermsChanged: "This pot's name or goal is not what you signed. Open it again.",
      potIdBytes: "A pot id needs 16 random bytes.",
      potCodeUnreadable: "That pot code can't be read.",
      potNameMissing: "The pot needs a name.",
      potMonthMissing: "The pot needs a month, like 2027-06.",
      potGoalRange: "The goal must be between ${min} and ${max}.",
      potMemberNameMissing: "Add the name the others will see.",
      // Kamino vaults (server/services/vault.ts)
      vaultTxUnreadable: "Kamino returned a transaction Plunko can't read.",
      vaultLookupForeign: "Kamino's transaction names a lookup table that isn't the vault's own.",
      vaultLookupUnreadable: "Kamino's transaction could not be read with the vault's lookup table.",
      vaultWrongWallet: "Kamino built the transaction for a different wallet.",
      vaultLayoutUnknown: "Kamino's vault instruction has a layout Plunko doesn't know.",
      // Swaps (server/services/swap.ts, trade-price.ts)
      swapNotConfigured: "The swap service is not configured correctly.",
      swapQuoteUnreadable: "Jupiter returned a quote Plunko can't read.",
      swapInstructionsUnreadable: "Jupiter returned swap instructions Plunko can't read.",
      swapLookupUnreadable: "Jupiter returned lookup tables Plunko can't read.",
      swapPriceUnavailable:
        "Plunko couldn't read an independent market price right now, so it won't prepare money going in. Nothing was prepared.",
      swapAmountZero: "Enter an amount above zero.",
      swapAmountTooSmall: "That amount is too small to swap.",
      swapFeeMismatch: "The quote carries a different fee than Plunko declared.",
      swapDifferentQuote: "Jupiter quoted a different swap than the one asked for.",
      swapExtraInstructions: "Jupiter added instructions Plunko doesn't check.",
      swapWrongProgram: "The swap is not routed through the Jupiter program Plunko checks.",
      // Paying the network fee (server/services/relay.ts)
      relayOff: "Paying the network fee for you isn't switched on yet.",
      relayNoPayer: "The fee service didn't say which account pays.",
      relayTxUnreadable: "That transaction couldn't be read.",
      relayTxTooLarge: "That transaction is too large to send.",
      relaySignInExpired: "Your sign-in has expired. Sign in again and retry.",
      relayWrongPayer: "This transaction isn't set up for Plunko to pay its fee.",
      relayNotSigned: "This transaction isn't signed by your Plunko wallet.",
      relayNoSignature: "The fee service didn't sign the transaction.",
      relayDifferentTx: "The fee service returned a different transaction.",
      relayRefused: "The fee service refused: {reason}",
      relaySolRefused: "Plunko pays the network fee only. It never sends SOL from its own account. Nothing was sent.",
      relayRentRefused:
        "Plunko pays the network fee only. It doesn't pay to open accounts other than your first savings share account.",
      relayRentAlready: "Plunko already paid to open your savings share account once. Nothing was sent.",
      walletAppsOff: "Plunko can't pay the network fee for wallet apps right now. Nothing was sent.",
      walletAppsBudget: "Plunko has paid as many wallet-app network fees as it can today. Nothing was sent.",
      walletAppsRentBudget: "Plunko can't pay to open your savings share account today. Nothing was sent.",
      walletAppsTwoSigners: "Plunko pays the fee only for a transaction your wallet alone signs. Nothing was sent.",
      // The saved plan (server/services/profile.ts)
      profileNotSetUp: "Saving your plan across devices isn't switched on yet. Your plan is still on this device.",
      profileSignAgain: "Plunko couldn't open your saved plan. Sign in again.",
      profileUnreachable: "Plunko couldn't reach your saved plan right now. It is still on this device.",
      profileSignatureOld: "That signature is too old. Sign again.",
      profileSignatureMismatch: "The signature doesn't match this wallet. Sign again.",
      profileSignatureUsed: "That signature was already used. Sign again.",
      profileDailyLimit: "Too many sign-ins for this wallet today. Try again tomorrow.",
      profileUnreadable: "Plunko couldn't read that plan, so it wasn't saved.",
      profileTooBig: "That plan is too big to save.",
    },
  },
};
