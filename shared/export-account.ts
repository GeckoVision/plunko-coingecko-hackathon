// "Export my account" (founder, 11 Dec 2026): a saver who signed in with Google, email or Apple
// can take the Coinbase sign-in wallet out of Plunko, into Phantom or Solflare, without Plunko.
// How it works, from Coinbase's docs (docs.cdp.coinbase.com/wallets/using-wallets/import-and-export,
// "Export user wallets"): the export always runs inside Coinbase's secure iframe, which copies the
// key straight to the clipboard; the app's code never holds it. That iframe needs a browser page:
// Coinbase forbids rendering it inside a React Native WebView, and names "host a web app that
// embeds the export iframe and open it in a browser" as the preferred path. So the web build shows
// the iframe at /me/export, and the phone opens that same page in the browser, where the saver
// signs in again with the same Google, email or Apple (same CDP project, same Solana account).
// Pure, no React; who may export is canExportAccount in lib/wallet/wallet-source.ts.
import { PLUNKO_SITE_URL } from "./site";

/** The in-app route; tests/export-account.test.ts checks it has a screen file. */
export const EXPORT_ROUTE = "/me/export";

/** The same screen on the web, where Coinbase's secure iframe can run. */
export const EXPORT_WEB_URL = `${PLUNKO_SITE_URL}${EXPORT_ROUTE}`;

/** "Or open <url> on a computer, ...": the URL is a value so each language writes the sentence around it. */
export function exportElsewhere(url: string): string {
  return `Or open ${url} on a computer, sign in the same way, and go to Me, then Export my account.`;
}

export const EXPORT_COPY = Object.freeze({
  /** The Me tab row. */
  row: "Export my account",
  title: "Export my account",
  warning:
    "This copies your account's secret key. Anyone with it can take your money. Plunko never sees it. Use it only to move your account to a wallet app like Phantom or Solflare.",
  understand: "I understand",
  /** Above Coinbase's button, once the box is ticked. */
  howLead: "Coinbase copies the key for you. Plunko's code never touches it.",
  steps: [
    "Tap Copy my key below.",
    "Open Phantom or Solflare and add a wallet with Import private key.",
    "Paste the key there, then copy any other text so the key leaves your clipboard.",
  ],
  /** The label on Coinbase's own button, inside its iframe. */
  copyLabel: "Copy my key",
  copiedLabel: "Key copied",
  copied: "Key copied. Paste it into Phantom or Solflare now, then copy any other text to clear it.",
  stillHere: "Your account also stays in Plunko. Both apps open the same account.",
  loading: "Opening Coinbase's secure export…",
  failed: "Coinbase could not open the export. Sign out, sign in again with the same Google, email or Apple, and try once more.",
  expired: "The export window closed. Go back and open it again.",
  signInAgain: "Sign in again with the same Google, email or Apple to export this account.",
  notEmbedded:
    "You signed in with your own wallet app, so your account already lives there. There is nothing to export from Plunko.",
  noAccount: "Export is for the account made when you sign in with Google, email or Apple. Sign in that way first.",
  /** The phone: Coinbase's export runs only in a browser page. */
  phoneLead: "Coinbase runs the export in a browser page, not inside the app. It takes a minute:",
  phoneSteps: [
    "Tap Open in the browser.",
    "Sign in with the same Google, email or Apple you use here.",
    "Tick I understand, then tap Copy my key.",
  ],
  openBrowser: "Open in the browser",
  phoneElsewhere: exportElsewhere(EXPORT_WEB_URL),
  notConfigured: "Export is not available in this build.",
});
