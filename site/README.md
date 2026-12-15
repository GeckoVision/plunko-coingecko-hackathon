# Plunko site

The public website for Plunko AI (www.plunko.app): a short landing page in three languages, the
Privacy Policy and the Terms of Use. Plain static HTML and CSS. No framework, no build step, no
dependencies, no scripts.

| URL | File |
|---|---|
| `/` | `index.html` (landing, Portuguese) |
| `/en` | `en/index.html` (landing, English) |
| `/es` | `es/index.html` (landing, Spanish) |
| `/privacy` | `privacy/index.html` |
| `/terms` | `terms/index.html` |
| `/.well-known/assetlinks.json` | `.well-known/assetlinks.json` (the app's package and signing fingerprint, so a wallet can verify Plunko) |

`vercel.json` turns on clean URLs (`/privacy`, not `/privacy/index.html`) and sets the security
headers (CSP limited to this site's own files, no scripts, `frame-ancestors 'none'`,
`nosniff`, a strict referrer policy). `.vercelignore` keeps this README off the site.

Fonts: TASA Orbiter (Display and Text), self-hosted in `fonts/` under the SIL Open Font
License (`fonts/OFL.txt`). Mascot: `img/kobby.{webp,png}` (the blue pufferfish; the file
name predates the rename), cut from the app's `assets/images/splash-icon.png`.

## The landing page

Three sections, kept short on purpose (founder, 12 Dec 2026): the hero, how it works (three
steps plus "Who does what"), and the FAQ. Light theme with the app's palette (`theme.config.js`);
its stylesheet is `home.css`. The legal pages keep `styles.css`. The three language versions
share one structure; change all three together. `tests/site-landing.test.ts` checks them: no
scripts or third-party assets, one `h1`, the Get started link, the language links, and the
copy rules. The words come from the app's own approved copy (`shared/i18n/`,
`shared/who-does-what.ts`, `shared/ask.ts`).

## Served by the app deployment

The app's own Vercel project already serves `/privacy` and `/terms` (for example
`https://plunkoai.vercel.app/privacy`). `pnpm export:web` runs `scripts/copy-legal.mjs`
after `expo export`, which copies the two pages, `styles.css`, `fonts/`, `img/` and the icons
from this folder into `web-dist/`. The repo's root `vercel.json` routes `/privacy` and `/terms`
to them before its catch-all to the app, and sets the same security headers on them. This
folder stays the one source: edit the pages here. The landing page (`index.html`) is not copied,
because `/` is the app.

With `EXPO_PUBLIC_SITE_URL` unset, the app links to its own deployment's `/privacy` and
`/terms`. The separate site project below is optional.

## Deploy as a separate site (optional, founder)

1. In Vercel, create a **new project** from this repository.
2. Set **Root Directory** to `site`.
3. Set **Framework Preset** to **Other**. Leave the build command, output directory and
   install command empty.
4. Deploy. Check that `/`, `/privacy` and `/terms` load over HTTPS.
5. Optional: add a custom domain to the project.
6. In the **app** project, set `EXPO_PUBLIC_SITE_URL` to the site's address (for example
   `https://<site-domain>`), so the app links to the live policies. Rebuild the APK after
   changing it: `EXPO_PUBLIC_*` values are baked in at build time.
7. In the dApp Publisher Portal, enter `https://<site-domain>` as the website,
   `https://<site-domain>/privacy` as the privacy policy and `https://<site-domain>/terms` as the
   terms of use.

## Placeholders to fill before submitting

- `privacy/index.html` section 1: Gecko's legal entity name, registration number and postal
  address (the GDPR and LGPD expect the controller to be identifiable).
- `terms/index.html` section 10: the liability cap amount.
- `privacy/index.html` section 6 names Helius as the server's RPC (`SOLANA_RPC_URL`) and the
  Solana Foundation's public `api.mainnet-beta.solana.com` as the phone's RPC
  (`EXPO_PUBLIC_SOLANA_RPC_URL` is unset in `eas.json`). Update the table if either changes.
- `index.html`: the "Get it on the Solana dApp Store" link uses the documented deep link
  `solanadappstore://details?id=app.plunko`. It opens only on a device with the
  dApp Store, and only after the listing is live.
- The "Começar / Get started / Empezar" button points to the app's deployment,
  `https://plunkoai.vercel.app`.

## Solana dApp Store requirements these pages meet

Checked 6 December 2026.

| Requirement | Source | Where it is met |
|---|---|---|
| A public website about the app, the company or the developer | [Submit a New App](https://docs.solanamobile.com/dapp-store/submit-new-app.md), prerequisites | `/` |
| A terms of service and a privacy policy, each on its own publicly reachable HTTPS page | Submit a New App, prerequisites and the dApp details step ("Every link must be a public HTTPS page; the portal checks each one") | `/terms`, `/privacy` |
| Broken or unreachable terms or privacy links are a common rejection reason | Submit a New App, common rejection reasons; [Listing Page Guidelines](https://docs.solanamobile.com/dapp-store/listing-page-guidelines.md), App Info | Static files, no build step, nothing that can fail at request time |
| Disclose how the dApp collects, uses and discloses User Data (including device information) in a privacy policy that complies with Applicable Law | [Publisher Policy](https://solanamobile.com/publisher-policy-web) (last updated 21 Jul 2026), Guidelines for User Data | Privacy sections 2 to 6 |
| Obligate third-party services with access to User Data to comply | Publisher Policy, Guidelines for User Data | Privacy section 6 names each service and what it receives. Gecko's contracts with these providers are their standard terms: confirm this is enough for your reading of the policy |
| Do not collect User Data from minors without parental consent | Publisher Policy, Guidelines for User Data | Privacy section 9, Terms section 6 |
| Provide a way to delete the account and its User Data | Publisher Policy, Guidelines for User Data | No accounts. Privacy section 5 ("Reset my progress", clear storage, uninstall) and section 8 (email request) |
| No deceptive or coercive consent | Publisher Policy, Guidelines for User Data | No consent prompts, no tracking |
| Regulated Data: collect the minimum | Publisher Policy, Regulated Data | Plunko collects no Regulated Data beyond IP addresses and public wallet addresses needed to answer a request |
| Regulated financial services must carry the documentation the law requires | Publisher Policy, Restricted Activities | Terms section 2 states Plunko is not a bank, broker, exchange, wallet or fund |
| Do not use a service in a way that breaks its terms of use | Publisher Policy, Restricted Activities | Terms section 7; the "Market data: CoinGecko" credit is in every footer |
| User-generated content rules | Publisher Policy, Guidelines for User-Generated Content | Not applicable: Plunko has no user-generated content |

Solana Mobile's example of a complete submission (app, listing assets, website with terms
and privacy): [beeman/pocket-address](https://github.com/beeman/pocket-address).
