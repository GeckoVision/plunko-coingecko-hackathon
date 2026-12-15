/**
 * Every word on the sign-in screen and the Me tab's sign-in card, in one place so the copy
 * test (tests/goals-copy.test.ts) reads it.
 */
export const LOGIN_COPY = {
  headline: "Sign in to start saving for your goal",
  /**
   * The value line under the headline: what Plunko is, before any way in (UX review, 11 Dec 2026).
   */
  lead: "Save in dollars for a date that matters. Your money stays in your name.",
  disclosure: "Plunko suggests; you decide. Signing in never moves money.",
  social: {
    google: "Continue with Google",
    apple: "Continue with Apple",
    busy: "Waiting for the sign-in page…",
    explain:
      "Sign in with Google, email or a wallet app you already use. With Google or email, Plunko creates your dollar account for you; only your sign-in opens it. You can add money later.",
    cancelled: "Sign-in was cancelled. Nothing changed.",
    failed: "That sign-in didn't finish. Try again, or use another way in.",
    finishing: "Signing you in and opening your wallet…",
    back: "Back to sign-in",
  },
  /** The collapsed disclosure that holds the wallet-app ways in, below "Look around first" (iOS and web; Android shows the wallet open). */
  more: {
    title: "More ways to sign in",
    body: "Already use a Solana wallet such as Phantom, Solflare or the Seeker wallet? Sign in with it here.",
  },
  wallet: {
    button: "Sign in with your wallet",
    /** Android, open right after Google: MWA lets any installed Solana wallet answer it. */
    seeker: {
      button: "Continue with Seeker wallet",
      sub: "Seed Vault, Phantom, Solflare or any Solana wallet app",
    },
    busy: "Waiting for your wallet…",
    explain:
      "Your wallet app asks you to sign a short message that says “Sign in to Plunko”. It is a message, not a transaction: nothing is sent and no fee is paid.",
    cancelled: "Sign-in was cancelled. Nothing changed.",
    failed: "Your wallet didn't finish signing in. Try again.",
    checkFailed: "Plunko couldn't check the wallet's signature, so you are not signed in. Try again.",
  },
  email: {
    button: "Continue with email",
    emailLabel: "Email",
    emailPlaceholder: "you@example.com",
    sendCode: "Send me a code",
    codeLabel: "Code from the email",
    codePlaceholder: "6-digit code",
    verify: "Sign in",
    back: "Use a different email",
    creatingWallet: "Setting up your Plunko wallet…",
    walletRetry: "Try again",
    walletFailed: "Signed in, but your Plunko wallet couldn't be set up. Try again.",
    buyNote: "A code arrives by email. Plunko creates your dollar account for you; only your sign-in opens it.",
    failed: "That didn't work. Check the email or the code and try again.",
  },
  none: {
    title: "No way to sign in on this phone yet",
    body: "Plunko signs you in through a Solana wallet app on this phone, and none answered. Install or open Phantom, Solflare or the Seeker wallet, then try again.",
    retry: "Try again",
  },
  preview: {
    line: "Not ready to sign in? Build your whole plan first.",
    button: "Look around first",
  },
  web: {
    walletButton: (name: string) => `Sign in with ${name}`,
    noWalletTitle: "Open Plunko in your wallet app",
    noWalletBody:
      "This browser has no Solana wallet. On a phone, open this page inside your wallet app's own browser, then sign in there. On a computer, install a wallet extension and reload.",
    openIn: (name: string) => `Open in ${name}`,
  },
  me: {
    eyebrow: "Signed in",
    signOut: "Sign out",
  },
} as const;

/** "Sign in to save for Lisbon": the headline once the goal has a name of its own. */
export function loginSavingFor(name: string): string {
  return `Sign in to save for ${name}`;
}

/**
 * "Sign in to save for Lisbon"; the plain headline until the goal has a name of its own. `copy` is
 * the screen's language (useCopy().login); English when left out.
 */
export function loginHeadline(
  goalName: string | null | undefined,
  copy: { headline: string; savingFor: (name: string) => string } = { headline: LOGIN_COPY.headline, savingFor: loginSavingFor },
): string {
  const name = goalName?.trim();
  return name ? copy.savingFor(name) : copy.headline;
}

/** The Me tab's three plain facts and the words around "Start over". */
export const ME_COPY = {
  monthsKept: "Months kept",
  lessonsDone: "Lessons done",
  restDays: "Rest days",
  monthsKeptNote: "Months kept counts the months with a deposit from this app. It is a fact about your plan, not a score.",
  restDayNote: "A rest day covers one missed day in your lesson streak.",
  startOver: "Delete my data and start over",
  startOverConfirm: "This deletes everything Plunko kept on this phone and your plan saved on Plunko's server, and disconnects your wallet. It moves no money.",
  startOverYes: "Yes, delete it",
  startOverNo: "Keep everything",
  /** Said once the delete is done, on the screen the user lands on. */
  deleted: "Everything Plunko kept on this phone and your saved plan are deleted. Your money is in your own wallet and vaults; nothing there changed.",
  keepsTitle: "What Plunko keeps",
  keepsPhoneLead: "On this phone:",
  keepsPhone: [
    "Your goal: its name, picture, amount, month and currency, and the mix you chose.",
    "The lessons you finished, your lesson streak and your badges.",
    "Only here: a receipt for each deposit or withdrawal you signed here: the part, the amount, the date and the transaction.",
    "The last reading of your savings, with its date.",
    "Your signed promise. It holds your wallet address.",
    "How you signed in, and with which wallet.",
  ],
  keepsServer: "On Plunko's server, under your wallet address: your plan (goal, amounts, month, currency, mix), your lessons, streak and badges, so they follow you to the web or a new phone. Receipts and your signed promise stay on this phone. You can erase the saved plan below. It is never sold or shared. The preview keeps everything on this device.",
  keepsElsewhere: "Your money is on Solana, in your own wallet and in the vaults, under your key. Deleting here does not touch it.",
  lessonStreak: lessonStreakLine,
  /** "Badges · 2 of 9". */
  badges: (earned: number, total: number) => `Badges · ${earned} of ${total}`,
  earned: "Earned",
  locked: "Locked",
  showAllBadges: (total: number) => `Show all ${total} badges`,
  changeCountry: "Change country",
  signIn: "Sign in",
  signInWallet: "Sign in with your wallet",
  yourData: "Your data",
  pretendMoney: "Lessons use pretend money.",
  /** The Me tab's "Country and currency" card (shared/me-country.ts reads these). */
  country: {
    eyebrow: "Country and currency",
    none: "Not chosen yet",
    /** "Bolivia · amounts also in BOB". */
    alsoIn: (country: string, currency: string) => `${country} · amounts also in ${currency}`,
    inDollars: (country: string) => `${country} · amounts in dollars`,
  },
  /** How the user signed in, on the Me tab's sign-in card (lib/state/session.ts sessionLabel). */
  session: {
    none: "Not signed in",
    wallet: (short: string) => `Signed in with your wallet ${short}`,
    google: "Signed in with Google",
    apple: "Signed in with Apple",
    email: "Signed in with email",
    start: "Sign in to start saving",
  },
} as const;

/** "Lesson streak: 3 days." */
export function lessonStreakLine(days: number): string {
  return `Lesson streak: ${days} ${days === 1 ? "day" : "days"}.`;
}
