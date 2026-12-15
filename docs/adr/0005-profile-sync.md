# ADR 0005: The saver's plan follows their wallet, stored in MongoDB

- Status: Accepted (already built)
- Date: 2026-12-12

## Context

The plan (goal, amount, date, chosen fund, progress) lived only on the device. A saver who
opened the app on another phone, or on the web, started from zero.

## Decision

- One MongoDB collection, `profiles`, keyed by wallet address. It holds the plan and
  settings, never keys or balances.
- To read or write it, the app proves it controls the wallet by signing a one-time
  message. The backend returns a session token valid for 30 days.
- Merge rule: if this device has no plan, use the stored one; otherwise the newer change
  wins.
- "Delete my data" erases the stored profile, every session and the local copy.
- Receipts stay on the device.

## Consequences

- Balances are always read from the chain, never from the profile.
- Google and email open different wallets unless the user links them; the Me tab says
  which way the user signed in and offers linking.
