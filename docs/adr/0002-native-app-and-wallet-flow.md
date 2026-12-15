# ADR 0002: Native Expo app, Mobile Wallet Adapter for the judged flow, embedded wallet for beginners

- Status: Proposed
- Date: 2026-12-12

## Context

The track rules:

- Start from an official Solana Mobile template (`npx solana-mobile@latest create`).
- Native Android only. Wrapped web apps and PWAs are rejected.
- The app must connect and sign through Mobile Wallet Adapter (MWA) or Seeker Connect.
  Judges install the APK and run that flow themselves, often with the Fake Wallet.

Plunko's users are first-time savers. Most have no crypto wallet, so the app also offers
sign-in with Google or email through an embedded wallet (Coinbase Developer Platform).
That path does not use MWA, so it does not satisfy the rule on its own.

## Decision

1. **Scaffold the public repository from the official template** (Expo + Solana Kit
   template from templates.solanamobile.com), then port Plunko's screens and logic onto
   it. The first public commit is the untouched template, so the requirement is visible
   in the history.
2. **MWA is a first-class path, and it is the path we demo.** On the sign-in screen,
   "Connect your wallet" uses MWA (`@wallet-ui/react-native-kit`). It works with the
   Seeker wallet, Phantom, Solflare and the Fake Wallet. Every money action (deposit,
   withdraw, send, the free commitment) signs through MWA when the user connected that way.
3. **The embedded wallet stays as the beginner path.** Google or email creates a wallet
   for the user. It is not the path the README tells judges to test first.
4. **Seeker extras:** `.skr` names for sending and pot invites; SKR and Genesis Token
   checks where they help.

## Consequences

- The APK must pass this check before submission: fresh install, Fake Wallet, connect,
  sign the free commitment, sign a small deposit (devnet or mainnet).
- The demo video shows the MWA flow on a Seeker.
- Porting onto the template takes about half a day. The private repository does not
  change.
