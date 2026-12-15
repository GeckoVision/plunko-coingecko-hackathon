# ADR 0003: CoinGecko is called only from our backend, and credited wherever it is shown

- Status: Accepted (already built)
- Date: 2026-12-12

## Context

The rules: CoinGecko data is at the core of the product and credited wherever it is shown;
no API key ships in the APK or in the repository. Anything bundled in an APK can be
extracted, and a leaked key disqualifies the entry.

## Decision

- The app never calls CoinGecko directly. It calls our backend (`kobby.*` tRPC routes on
  Vercel), which holds `COINGECKO_API_KEY` in the server environment and calls CoinGecko.
- Responses are cached on the server (prices about 60 s, news 10 min, charts 1 h) so a
  room of judges does not exhaust the plan.
- Every screen that shows CoinGecko data shows the CoinGecko logo credit and the time the
  data was read (`shared/attribution.ts`).
- No `EXPO_PUBLIC_*` variable holds a secret. A test fails if a known secret name appears
  in client code.

## Where CoinGecko data drives the product

| Screen | CoinGecko data | What the user does with it |
|---|---|---|
| Home balance | USDC price, USD to local currency | Sees savings in their own currency |
| "Your dollars vs your currency" | Historical prices back a year | Sees what saving in dollars did against BRL or ARS |
| Plan and Simulate | Historical prices, vault history | Chooses a plan with past numbers, not promises |
| This week and News | BTC, SOL, USDC 7-day prices and sparklines, CoinGecko news | Understands what moved this week |
| Baskets | Token prices and charts | Compares conservative and higher-risk options |

## Consequences

- If the backend is down, CoinGecko sections hide rather than show stale or made-up
  values.
- The backend is part of the public repository so judges can verify the proxy.
