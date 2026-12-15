// Where Plunko AI lives on the web: the one origin every default points at (the API an APK
// reaches, the badge metadata, the site).
// An env value can still override each where the code allows it; this is only the default.
// The earlier address was retired on 9 Dec 2026 and is not kept as an alias.
// The wallet identity is not here: it is www.plunko.app (lib/wallet/types.ts, APP_IDENTITY_DEFAULT_URI).

/** The deployed web app and API, from 9 Dec 2026. No trailing slash. */
export const PLUNKO_SITE_URL = "https://plunkoai.vercel.app";

/** The host alone ("plunkoai.vercel.app"), as Sign-In-With-Solana writes it. */
export const PLUNKO_SITE_HOST = new URL(PLUNKO_SITE_URL).host;
