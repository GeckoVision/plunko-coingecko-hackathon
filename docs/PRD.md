# Plunko AI: product requirements (hackathon edition)

- Track: Long Tail, "Seeker Mobile Apps with CoinGecko Data"
- Deadline: 15 Dec 2026, 23:59 UTC
- Status: Draft, 12 Dec 2026
- Decisions: see `docs/adr/`

## One line

Plunko helps first-time savers in Latin America save toward a dated goal in digital dollars,
on their phone, with their money in their own wallet.

## The problem

A saver in Argentina, Bolivia or Brazil watches local prices rise and wants to hold dollars.
The options are bad: a bank that blocks or limits dollar accounts, cash under the mattress,
or a crypto exchange full of charts and jargon. They do not know what USDC is, they hold
no SOL for fees, and they are afraid of losing money.

## The user

**Primary:** an adult with a phone and a goal ("Thailand trip by March", "school fees by
July"), who saves monthly in local currency and has never used a crypto wallet.

**Secondary:** a Seeker owner who already has a wallet and wants a simple, gasless place to
park USDC toward a goal.

## Why only on a phone

- Signing lives on the phone: the Seeker's Seed Vault or any MWA wallet.
- Saving is a habit: a local notification arrives when the monthly step is due (to build, S7).
- Sending to family uses `.skr` names, and QR codes scanned with the camera (to build, S8).
- Shared pots ("caixinhas") are built for a family group chat, not a desktop.

## What the judge sees (the 3-minute path)

1. Install the APK. Choose a country and language (English, Português, Español).
2. Set a goal: what, how much, by when. Plunko shows the monthly step.
3. See the plan: "Steady dollars, about 4.5% a year, past rates, not a promise", with a
   chart of the last 90 days from CoinGecko data and the vault's history.
4. **Connect a wallet through Mobile Wallet Adapter** (Seeker wallet or Fake Wallet).
5. **Sign the free commitment, then sign a small deposit.** Plunko pays the network fee.
6. Home shows the balance in dollars and in local currency, progress to the goal, and
   "This week" market news.
7. Withdraw: money goes back to the wallet in one signature.

## Requirements

### Must have (submission blockers)

| ID | Requirement | State on 12 Dec |
|---|---|---|
| M1 | Native Expo app scaffolded from the official Solana Mobile template | Port onto the template in the public repo (ADR 0002) |
| M2 | Connect and sign through MWA, tested with the Fake Wallet on a fresh install | To verify on the release APK |
| M3 | CoinGecko data drives the plan, the balance in local currency and the weekly view | Built |
| M4 | CoinGecko credited on every screen that shows its data | Built |
| M5 | No API key in the APK or the repository; CoinGecko only through our backend | Built; secret scan before push |
| M6 | Works on mainnet (devnet allowed) | Mainnet deposit landed 12 Dec |
| M7 | Public repo, APK on a GitHub release, README with setup, `.env.example`, "How CoinGecko API is used", "How Solana Mobile is used", 2 to 4 screenshots | To do |
| M8 | Demo video up to 3 minutes showing the wallet flow on a Seeker | To do |

### Should have (judging weight)

| ID | Requirement | State |
|---|---|---|
| S1 | Gasless deposits and withdrawals through the relay | Built |
| S2 | Plan follows the wallet across devices (profile sync) | Built |
| S3 | News screen: BTC, SOL, USDC this week plus headlines | Built |
| S4 | Three languages with plain words ("digital dollar", "your account") | Built |
| S5 | `.skr` names for sending and pot invites | Built |
| S6 | Ready for the Solana dApp Store (listing assets, signed release build) | Partly |
| S7 | Monthly-step reminder as a local push notification (expo-notifications) | To build, about 2 h |
| S8 | Scan a wallet or `.skr` QR code with the camera to send or join a pot (expo-camera) | To build, about 3 h |

### Not in the hackathon build

- Adding money with Pix or cards (stays in the private repository behind a switch).
- iOS app (iPhone users use the web app, which is not part of this submission).
- Higher-risk baskets beyond a preview with a clear warning.

## Success measures for the submission

- A judge installs the APK on any Android phone with the Fake Wallet and completes connect,
  commitment and deposit with no help, in under 3 minutes.
- No screen shows a raw crypto term without a plain explanation first.
- Zero secrets found by the scan of the public repository and the APK.

## Risks

| Risk | Mitigation |
|---|---|
| Judges test only the Google sign-in, which is not MWA | README and demo lead with "Connect your wallet" |
| Fake Wallet has no USDC on mainnet | The commitment step is free; the deposit screen says how to test on devnet |
| CoinGecko rate limits during judging | Server-side cache; sections hide on failure |
| Relay runs out of SOL | Balance alarm and a top-up runbook |
| Template requirement read strictly | First public commit is the untouched template |
