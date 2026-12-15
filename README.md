<p align="center"><img src="docs/images/banner.png" alt="Plunko AI: save for a goal in digital dollars. Your money stays in your wallet." width="720" /></p>

# Plunko AI

![Platform](https://img.shields.io/badge/platform-Android%20%C2%B7%20Solana%20Seeker-3DDC84?logo=android&logoColor=white)
![Expo SDK](https://img.shields.io/badge/Expo%20SDK-58-000020?logo=expo)
![Solana](https://img.shields.io/badge/Solana-mainnet-black?logo=solana)
![License](https://img.shields.io/badge/license-Apache--2.0-blue)

**Save in dollars. From your phone. With your own keys.**

Plunko is an Android app for the Solana Seeker. A saver in Bolivia, Paraguay or Argentina picks a goal, puts digital dollars (USDC) to work, and signs every move in their own wallet.

**[Download the APK](https://github.com/GeckoVision/plunko-coingecko-hackathon/releases/latest)** · **[www.plunko.app](https://www.plunko.app)**

Track: Seeker Mobile Apps with CoinGecko Data (Superteam Long Tail).

## Plunko in 30 seconds

| | |
| --- | --- |
| **The problem** | Local money loses value. The bank limits dollar accounts. Cash at home earns nothing. |
| **What you do** | Pick a goal and a date. Plunko shows the monthly step in your currency. Your dollars earn in a Kamino vault. |
| **Who holds the money** | You. Seed Vault signs every move with your fingerprint. Plunko never holds a key. |
| **What it costs** | Saving is free. Plunko takes 10% of what you earned, and only after a profit. |
| **Why a phone** | Seed Vault signs. The camera pays a QR code. The phone tells you when the dollar moves. |
| **CoinGecko** | Every price in the app: your dollars in your currency, the past year, the weekly news, the notifications. |

## How it works, in four steps

1. **Try it first.** Simulate shows what saving earlier would have done, on real past prices.
2. **Sign your goal, then deposit.** Seed Vault signs with your fingerprint. Plunko pays the network fee.
3. **Watch your dollars.** Home shows them in your currency, at CoinGecko's price.
4. **Pay with the camera.** Scan a QR code and sign. The phone also tells you when the dollar moves.

<table>
  <tr>
    <th align="center">1. Try it first</th>
    <th align="center">2. Sign and deposit</th>
    <th align="center">3. Watch your dollars</th>
    <th align="center">4. Pay with the camera</th>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/images/screenshot-2-simulate.png" width="190" alt="Simulate: what saving earlier would have done, on real past data" /></td>
    <td align="center" valign="top"><img src="docs/images/screenshot-3-sign.png" width="190" alt="Checked before you sign: real USDC, then a free signed promise, then the first deposit" /></td>
    <td align="center" valign="top"><img src="docs/images/screenshot-1-home.png" width="190" alt="Home: the wallet balance in dollars and in reais at CoinGecko's price, with Add, Receive, Pay, Send and Pot" /></td>
    <td align="center" valign="top"><img src="docs/images/screenshot-4-pay.png" width="190" alt="Scan to pay: what will move, the payee, and the amount in reais at CoinGecko's price, before the wallet signs" /></td>
  </tr>
</table>

<p align="center"><img src="docs/images/notification-dollar-rose.png" width="520" alt="A Plunko notification on a Seeker: The dollar rose 1.4% this week" /></p>

## The saver

An adult in Bolivia, Argentina or Paraguay with a phone and a goal ("school fees by March"), who saves monthly in local currency while prices rise, and has never used a crypto wallet. The bank limits or refuses a dollar account, cash at home earns nothing, and an exchange is charts, jargon and someone else holding the money.

## Try it in three minutes

1. Install the APK and pick a language (English, Português, Español) and a country.
2. **Connect a wallet through Mobile Wallet Adapter**: Seed Vault on a Seeker, or any Solana wallet app (Phantom, Solflare, Fake Wallet). Signing in is a message, not a transaction.
3. Set a goal: what, how much, by when. Plunko shows the monthly step in your currency, priced with CoinGecko.
4. See your dollars against your currency over the last year, with the bank's rate beside it (CoinGecko data).
5. Sign a free goal commitment (a message), then a small deposit into the Steakhouse USDC vault on Kamino. Plunko's relay pays the network fee.
6. Take money out in one signature.
7. **Pay a code.** Tap **Pay** on Home and point the camera at a Solana Pay code. Plunko shows the address, the amount in USDC and in your currency, then your wallet signs. A code that asks for another token, a website or a memo is refused by name, and nothing is signed.
8. Turn on **Reminders and price news** on the Me tab. Android then wakes Plunko a few times a day, and the phone tells you when the dollar moved against your currency.

Google or email sign-in (a Coinbase CDP embedded wallet) is also offered, for savers without a wallet app. It is not the Mobile Wallet Adapter path.

## How Solana Mobile is used

- **Mobile Wallet Adapter** for sign-in and every signature from a wallet app, through the template's `MobileWalletProvider` ([src/features/core/data-access/app-providers.tsx](src/features/core/data-access/app-providers.tsx)). The identity the wallet shows is `https://www.plunko.app` ([lib/wallet/types.ts](lib/wallet/types.ts)).
- **Seed Vault** on the Seeker signs sign-in, the goal commitment, deposits and withdrawals, with the fingerprint.
- **Scan to pay**: the camera reads a Solana Pay code and Plunko pays it in USDC from the saver's own wallet, signed in Seed Vault ([app/money/scan.tsx](app/money/scan.tsx), [shared/pay-request.ts](shared/pay-request.ts)). Receive shows the matching code, with an optional amount, so two phones can pay each other.
- **`.skr` names**: Send accepts `name.skr` and shows the address it resolves to before you sign ([shared/skr.ts](shared/skr.ts)).
- **Seeker Genesis Token**: a read-only check for the "Seeker saver" badge ([server/services/seeker-genesis.ts](server/services/seeker-genesis.ts)).
- **On-device reminders**: a monthly deposit reminder and goal milestones, scheduled on the phone with no push server ([shared/reminders.ts](shared/reminders.ts)).
- **Price news from the phone**: a background task wakes the app a few times a day, reads CoinGecko prices through our backend and posts the notification itself: "The dollar rose 1.4% this week", or "USDC is off its price" ([shared/price-news.ts](shared/price-news.ts), [lib/notifications/price-news-task.native.ts](lib/notifications/price-news-task.native.ts)). No Firebase, no push token; the request carries the saver's currency and nothing else.
- **Verified identity**: `https://www.plunko.app/.well-known/assetlinks.json` carries the app's package and signing fingerprint, so a wallet can check that a request comes from Plunko ([site/.well-known/assetlinks.json](site/.well-known/assetlinks.json)).

## How the CoinGecko API is used

Every call goes through our backend ([server/services/coingecko-client.ts](server/services/coingecko-client.ts)); the API key lives only in the server environment and never reaches the APK. Every screen that shows the data credits it with CoinGecko's attribution mark.

| Endpoint | Where it is read | What it feeds |
| --- | --- | --- |
| `/simple/price?ids=usd-coin&vs_currencies=usd,brl` | server, `kobby.usdcPrice` (cached 60 s) | "USDC today", and USDC in reais for Brazil |
| `/simple/price?ids=usd-coin&vs_currencies=<brl, ars or eur>` | server, `kobby.usdcRate` | The onboarding's amount screen, and Scan to pay: the amount in the saver's currency before signing |
| `/coins/markets?ids=usd-coin&price_change_percentage=7d` | server, `kobby.weekNews` (cached 10 min) | The "This week" card, and the "USDC is off its price" notification |
| `/coins/markets` (7 d change, sparkline) and `/news` | server, `kobby.news` | The News screen (`/news` needs a paid plan; `KOBBY_CG_NEWS`) |
| `/coins/usd-coin/market_chart?vs_currency={brl,ars}&days=365` | server, `kobby.fxHistory` (cached 6 h) | "Your dollars vs your currency", and the weekly "The dollar rose / fell" notification |
| `/coins/usd-coin/market_chart?vs_currency={eur,gbp,sgd,xau}` | server, `kobby.strongHistory` (cached 6 h) | Simulate's "Dollars next to other strong money": the same monthly deposits in euros, pounds, Singapore dollars and gold |
| `/coins/{coin}/market_chart/range` | server, `kobby.backtest` (cached 1 h) | Simulate and profile backtests |
| `/coins/solana/market_chart/range` | server, `kobby.weather` (cached 1 h) | SOL's last 30 days |
| `/simple/price?ids=solana,jito-staked-sol,usd-coin` | server, `/api/sign-price` (cached 45 s); the phone falls back to the keyless public endpoint ([lib/wallet/device-reads.ts](lib/wallet/device-reads.ts)) | Prices shown before signing |
| `/simple/price?ids=solana,jito-staked-sol` | server, trade guard ([server/services/trade-price.ts](server/services/trade-price.ts)) | Not shown: the yardstick for the dollar cap |
| `/coins/solana/market_chart/range`, GeckoTerminal on-chain endpoints | bundled datasets in `shared/data/` | SOL replays, the Advanced pool and token checks, Learn examples |

## Who holds what

- **Your wallet app** holds your key; Plunko only asks it to sign.
- **The Coinbase CDP sign-in wallet** is held in Coinbase's embedded-wallet infrastructure; **Me > Export my account** moves it out of Plunko.
- **Vault shares** sit in your wallet. Plunko accepts only the two pinned Kamino vault addresses ([shared/vault.ts](shared/vault.ts)).
- **Plunko's server** holds no key to any saver's wallet. It builds unsigned transactions and simulates them; the phone rebuilds, checks and simulates the exact bytes again before the wallet is asked ([lib/wallet/vault-phone.ts](lib/wallet/vault-phone.ts)).
- **Fee:** deposits are free. Plunko takes 10% of the earnings on the part withdrawn, never principal, and only after a profit: if less comes out than the saver put in, the withdrawal carries no fee ([shared/earnings-fee.ts](shared/earnings-fee.ts)). The app can pin the treasury address at build time; the phone then refuses a fee sent anywhere else ([lib/wallet/phone-policy.ts](lib/wallet/phone-policy.ts)).
- **Caps:** a saver's vault deposits are held to a total (default $500, `KOBBY_VAULT_TOTAL_MAX_USD`), and the Advanced tools to $50 per transaction, while the app is new.

## Run it

You need Node 26, pnpm 9.12.0 (`corepack enable`), and an Android device or emulator with a development client (Expo Go cannot load the native wallet modules).

```bash
git clone https://github.com/GeckoVision/plunko-coingecko-hackathon.git && cd plunko-coingecko-hackathon && pnpm install
cp .env.example .env    # every variable is documented inline; none is needed to start
pnpm dev                # local KV stand-in, API on :3000, Metro on :8081
pnpm android            # build and install the development client
```

`pnpm check && pnpm lint && pnpm test` runs TypeScript, ESLint and the Vitest suite.

## Built from the Solana Mobile template

Commit [`2dc8030`](https://github.com/GeckoVision/plunko-coingecko-hackathon/commit/2dc8030) is the untouched output of `npx solana-mobile@latest create` with the `sample-expo-kit-privy` template, generated on 6 Dec 2026. Plunko is built on top of it; the template's Privy sign-in was replaced by Coinbase CDP embedded wallets, and its `MobileWalletProvider` wiring, Uniwind styling and native polyfills are kept.

## What existed before, and what this repository is

All of Plunko was built during the hackathon, starting 5 Dec 2026. The first version was a guide to Meteora liquidity pools; on 9 Dec it became a savings app. Those earlier pool tools are still reachable under **Ask Plunko > Advanced** and are not part of the savings flow.

This public repository is a curated copy of our private product repository, made for the submission. Payment-partner integrations (adding money with local payment rails) and business operations stay private and are not in this tree.

The release APK is built from the private repository at the matching commit, with the same app code as this tree. It therefore also contains that add-money code, which a saver sees only after picking Brazil.

## Limitations

- Android only. iOS is not built.
- Withdrawals larger than what the vault can release right now are refused, not queued.
- Rate limits are kept in memory per server instance.
- No crash reporting or device end-to-end tests yet.

## License

Apache License 2.0. See [LICENSE](LICENSE).

## Disclaimer

Plunko is not a bank and nothing here is financial advice. Your USDC goes into Kamino vaults, which lend it out and can lose money; USDC depends on its issuer, Circle. Rates shown are past rates. Balances are not deposits and are not insured.
