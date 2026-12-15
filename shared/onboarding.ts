// The quickstart (founder, 9 Dec 2026 evening; reshaped to the wireframes 11 Dec 2026): three
// welcome cards, one at a time and skippable; "Where do you save?"; the goal as option cards with
// a suggested date; then how much and by when, in dollars and the local currency. Then "Choose a
// plan". The answers live in a draft until the last button, so a reload or a step back keeps
// them. Pure, no React.
import { CURRENCIES, GOAL_KIND_IDS, LOCAL_CURRENCIES, type Currency, type GoalKind, type LocalCurrency } from "./goals";

export type WhenId = "3" | "6" | "12" | "24" | "other";

/** The months chips every screen that needs a date asks with, then "Other" (a typed number). */
export const MONTH_CHIPS: readonly number[] = Object.freeze([3, 6, 12, 24]);

export const WHEN_CHOICES: readonly { id: WhenId; label: string; months: number | null }[] = Object.freeze([
  ...MONTH_CHIPS.map((m) => ({ id: String(m) as WhenId, label: String(m), months: m })),
  { id: "other" as const, label: "Other", months: null },
]);

export const TARGET_CHOICES: readonly number[] = Object.freeze([250, 1000, 5000]);

/** The most months a typed answer may hold: 50 years. */
export const MAX_MONTHS = 600;

/** Quickstart's screens: 0 welcome, 1 country, 2 goal cards, 3 amount and date. */
export type OnboardingStage = 0 | 1 | 2 | 3;

export const LAST_STAGE: OnboardingStage = 3;

/** The answers so far. Kept in the store (KobbyState.onboardingDraft) and cleared on finish. */
export interface OnboardingDraft {
  goal: GoalKind | null;
  /** The user's own words for the goal ("Lisbon"); empty until typed. */
  name: string;
  target: number | null;
  typed: string;
  typing: boolean;
  currency: Currency;
  /** The currency the amount is typed in (local first). The goal is saved in dollars. */
  entry: LocalCurrency;
  when: WhenId | null;
  /** The months typed after "Other"; empty until typed. */
  whenTyped: string;
}

export const EMPTY_DRAFT: OnboardingDraft = Object.freeze({
  goal: null,
  name: "",
  target: null,
  typed: "",
  typing: false,
  currency: "USD",
  entry: "USD",
  when: null,
  whenTyped: "",
}) as OnboardingDraft;

/** The one question any screen asks when the goal has no date. */
export const MONTHS_QUESTION = "How many months until your goal?";

/** The welcome (Figma wireframes, 11 Dec 2026): three cards, one at a time, a title and one line each. */
export const HOW_IT_WORKS: readonly { icon: "calendar-outline" | "wallet-outline" | "lock-closed-outline"; line: string; body: string }[] = Object.freeze([
  {
    icon: "calendar-outline",
    line: "Save for your date.",
    body: "Set a goal with a date. Your money waits in dollars, in your own wallet, until then.",
  },
  {
    icon: "wallet-outline",
    line: "No bank, cooperative or app holds your money.",
    body: "Your wallet signs every move. Plunko can't lend, spend or freeze it.",
  },
  {
    icon: "lock-closed-outline",
    line: "What can go wrong, said plainly.",
    body: "Rates change every day, and you can lose money. The company behind a digital dollar can block one account on a court order; Plunko can't.",
  },
]);

/** What each goal card says under its name: one line, then the suggested date. */
export const GOAL_CARD_LINE: Readonly<Record<GoalKind, string>> = Object.freeze({
  school: "Fees, books and uniforms for the next term.",
  yearend: "Gifts, travel and the bills at the end of the year.",
  housing: "The deposit for a new place to live.",
  reserve: "A few months of costs, for when something goes wrong.",
  trip: "A trip with a date and a price.",
  phone: "A new phone, paid in full.",
  own: "Anything else, in your own words.",
});

export const ONBOARDING_COPY = {
  howTitle: "Welcome to Plunko",
  learnMore: "Learn more",
  next: "Next",
  skip: "Skip",
  start: "Get started",
  /** Sign-in comes before onboarding, so the account already exists here; no wallet promise. */
  startNote: "About a minute.",
  /** Only on a Seeker, and only after a wallet-app sign-in (showSeekerNote). */
  seekerNote: "On Seeker, you'll sign with your Seed Vault at the end.",
  walletFound: "Wallet found. You'll sign here at the end.",
  countryTitle: "Where do you save?",
  countryIntro: "This sets your currency, how you add money, and which bank we compare with.",
  continue: "Continue",
  amountTitle: "Amount and date",
  goalTitle: "Your goal",
  suggested: "Suggested",
  what: "What are you saving for?",
  name: "Give it a name (optional)",
  amount: "How much?",
  amountIn: "Amount in",
  byWhen: "By when?",
  savingsInDollars: "Your savings stay in dollars (USDC). The other currency is shown at the rate below.",
  months: MONTHS_QUESTION,
  monthsOther: "Months, for example 18",
  finish: "Choose a plan",
  reason: "Go back and tap what you are saving for to continue.",
  noRate: "Switch to dollars: there is no rate to convert this amount right now.",
  monthly: "Each month",
  by: "By",
} as const;

/** Where the name field points, per dream. */
export const NAME_HINT: Readonly<Record<GoalKind, string>> = Object.freeze({
  school: "For whom? For example, February school costs",
  yearend: "For what? For example, gifts and the holidays",
  housing: "Which home? For example, the deposit on a flat",
  trip: "Where to? For example, Lisbon",
  phone: "Which phone, or what to buy?",
  reserve: "What is it for? For example, three months of rent",
  own: "Name your goal",
});

/** A typed goal name as the store keeps it: trimmed, at most 40 characters, or null. */
export function cleanGoalName(text: string | null | undefined): string | null {
  const name = (text ?? "").trim().slice(0, 40).trim();
  return name ? name : null;
}

/** "Lisbon. Now it has a name." and, once a month is picked, "Lisbon. Now it has a name and a date." */
export function goalNamedLine(
  name: string | null | undefined,
  hasDate: boolean,
  named: (name: string, hasDate: boolean) => string = goalNamedEnglish,
): string | null {
  const clean = cleanGoalName(name);
  if (!clean) return null;
  return named(clean, hasDate);
}

/** The English goalNamedLine, for a name already cleaned; the catalog's `onboarding.named`. */
export function goalNamedEnglish(name: string, hasDate: boolean): string {
  return `${name}. Now it has a name${hasDate ? " and a date" : ""}.`;
}

/** The stage in the URL (?q=2), so a web reload and the browser's Back land on the same screen. */
export function stageFromParam(q: string | string[] | undefined): OnboardingStage {
  const value = Array.isArray(q) ? q[0] : q;
  return value === "1" ? 1 : value === "2" ? 2 : value === "3" ? 3 : 0;
}

/** The screen Back leads to: one step earlier, never before the welcome. */
export function previousStage(stage: OnboardingStage): OnboardingStage {
  return stage === 0 ? 0 : ((stage - 1) as OnboardingStage);
}

export function parseTarget(text: string): number | null {
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000_000) : null;
}

/** Typed months as a whole number from 1 to MAX_MONTHS, or null. */
export function parseMonths(text: string | null | undefined): number | null {
  const digits = (text ?? "").replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isInteger(n) && n >= 1 && n <= MAX_MONTHS ? n : null;
}

/** The amount the draft holds: the typed one when typing, else the chosen chip. */
export function draftAmount(draft: OnboardingDraft): number | null {
  return draft.typing ? parseTarget(draft.typed) : draft.target;
}

/** The months the draft holds: a chip, the typed number after "Other", or null. */
export function draftMonths(draft: Pick<OnboardingDraft, "when" | "whenTyped">): number | null {
  if (draft.when === "other") return parseMonths(draft.whenTyped);
  return WHEN_CHOICES.find((w) => w.id === draft.when)?.months ?? null;
}

/** A stored draft that holds a value it cannot have falls back to the empty one, field by field. */
export function sanitizeDraft(value: unknown): OnboardingDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const d = value as Record<string, unknown>;
  const goal = GOAL_KIND_IDS.includes(d.goal as GoalKind) ? (d.goal as GoalKind) : null;
  const name = typeof d.name === "string" ? d.name.slice(0, 40) : "";
  const target = typeof d.target === "number" && Number.isFinite(d.target) && d.target > 0 ? d.target : null;
  const typed = typeof d.typed === "string" ? d.typed.replace(/[^\d.,\s]/g, "").slice(0, 16) : "";
  const currency = CURRENCIES.some((c) => c.id === d.currency) ? (d.currency as Currency) : "USD";
  // A draft saved before 9 Dec evening may hold "unsure" (or the feeling): both read as unanswered.
  const when = WHEN_CHOICES.some((w) => w.id === d.when) ? (d.when as WhenId) : null;
  const whenTyped = typeof d.whenTyped === "string" ? d.whenTyped.replace(/[^\d]/g, "").slice(0, 3) : "";
  const entry = LOCAL_CURRENCIES.some((c) => c.id === d.entry) ? (d.entry as LocalCurrency) : "USD";
  return { goal, name, target, typed, typing: d.typing === true, currency, entry, when, whenTyped };
}

/**
 * True when Android's build constants name a Solana Mobile Seeker. React Native exposes them as
 * Platform.constants (Brand, Manufacturer, Model); anything else, or a missing field, is false.
 */
export function isSeekerDevice(os: string, constants: { Brand?: unknown; Manufacturer?: unknown; Model?: unknown } | null | undefined): boolean {
  if (os !== "android" || !constants) return false;
  const text = [constants.Brand, constants.Manufacturer, constants.Model].filter((v): v is string => typeof v === "string").join(" ");
  return /\bseeker\b|solana ?mobile/i.test(text);
}

/**
 * The Seed Vault line: a Seeker whose user signed in with a wallet app. A Google or email user
 * signs with Plunko's dollar account, never the Seed Vault, and the preview signs nothing.
 */
export function showSeekerNote(onSeeker: boolean, method: string | null | undefined): boolean {
  return onSeeker && method === "wallet";
}
