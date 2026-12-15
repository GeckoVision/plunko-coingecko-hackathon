// The "account" and "planCard" sections in English (12 Dec 2026). account: the Me tab's way in and
// wallet, linking a second way in, and the sign-in screen's "Last time" hint. Coinbase CDP opens a
// different account for each way in unless they are linked; the founder hit it with Google on the
// phone and email on the web. planCard: the plan screen's suggestion card and the plan path's words
// that were still English. The plan part prose is read from shared/best-fit.ts so it cannot drift.
import { planPart } from "../../best-fit";
import { SIGN_STOP_LINE } from "../../trust-copy";

const steady = planPart("steady");

export const ACCOUNT_EN = {
  account: {
    /** "Signed in with Google · wallet AD4H…A9b". */
    signedInWith: (way: string, short: string) => `Signed in with ${way} · wallet ${short}`,
    way: { google: "Google", email: "email", apple: "Apple" },
    sameWay: "Use the same way to sign in on every device. Google and email open different accounts unless you link them.",
    linkedTitle: "Ways in to this account",
    /** "Opens this account: Google, ana@example.com". */
    linkedLine: (ways: string) => `Opens this account: ${ways}`,
    addTitle: "Add another way to sign in",
    addGoogle: "Add Google",
    addEmail: "Add an email",
    emailLabel: "Email",
    emailPlaceholder: "you@example.com",
    sendCode: "Send me a code",
    codeLabel: "Code from the email",
    codePlaceholder: "6-digit code",
    confirm: "Add this email",
    cancel: "Cancel",
    waitingGoogle: "Waiting for the Google page…",
    linked: {
      google: "Google now opens this account too.",
      email: "That email now opens this account too.",
    },
    taken: {
      google: "That Google account already opens another Plunko account. Sign in with it to see that account.",
      email: "That email already opens another Plunko account. Sign in with it to see that account.",
    },
    cancelled: "Nothing changed.",
    failed: "That didn't finish, so nothing changed. Try again.",
    /** "Last time: Google", next to that button on the sign-in screen. */
    lastTime: (way: string) => `Last time: ${way}`,
    lastWay: { google: "Google", email: "email", apple: "Apple", wallet: "your wallet" },
  },
  planCard: {
    readingRate: "Reading Kamino's rate…",
    rateUnread: "The rate could not be read right now.",
    /** "At that rate: $1,040 by March 2027". */
    atThatRate: (line: string) => `At that rate: ${line}`,
    pastRates: "Past rates, not a promise",
    steady: { whoPays: steady.whoPays, howLose: steady.howLose, takeOut: steady.takeOut },
    partTitle: {
      keep: planPart("keep").title,
      steady: steady.title,
      higher: planPart("higher").title,
      jitosol: planPart("jitosol").title,
    },
    signStop: SIGN_STOP_LINE,
    /** Track's Details in pt-BR and es; English keeps shared/dream.ts dreamLine and its verbs. */
    dreamReach: (amount: string, phrase: string, by: string) => `${amount} a month gets you to ${phrase} by ${by}.`,
  },
};
