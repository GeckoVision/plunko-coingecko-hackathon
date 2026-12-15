# ADR 0004: Non-custodial savings, with network fees paid by a relay

- Status: Accepted (already built, live on mainnet)
- Date: 2026-12-12

## Context

A first-time saver holds USDC and no SOL. Asking them to buy SOL to pay fees ends the
session. Plunko must also never hold the saver's money.

## Decision

- **The user's wallet always signs.** Plunko builds the transaction; the wallet (MWA or
  embedded) signs it. Plunko holds no user keys and no user funds.
- **Savings go into an on-chain vault the user owns shares of.** "Steady dollars" is a
  conservative USDC lending vault on Kamino. Withdrawals go back to the user's wallet.
- **A relay pays network fees and rent.** We run a Kora relay as fee payer. The backend
  asks the relay to co-sign only transactions that match an allowlist of programs and a
  spending limit. The user sees "Plunko pays the network fee".
- The first real deposit through this path landed on mainnet on 12 Dec 2026: 10 USDC in,
  vault shares out, the relay paid 0.000764 SOL in rent and fees.

## Consequences

- The relay's SOL balance is an operating cost and needs a top-up alarm.
- The relay key lives only in the backend environment; the APK never sees it.
- Users who connect a wallet with SOL can still pay their own fee.
