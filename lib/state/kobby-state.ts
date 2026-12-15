// Pure state rules for the Plunko store: no React, no storage. The provider in
// kobby-store.tsx only wires these to AsyncStorage, so every rule here is testable.
import { isCountryId, type CountryId } from "../../shared/country";
import { isLocale, type Locale } from "../../shared/i18n/locale";
import {
  CURRENCIES,
  GOAL_KINDS,
  GOAL_KIND_IDS,
  GOAL_PICTURES,
  SAVING_OPTIONS,
  type Currency,
  type GoalKind,
  type GoalPicture,
  type SavingOptionId,
} from "../../shared/goals";
import { XP_PER_LESSON, badgesFor } from "../../shared/lessons";
import { appendReceipt, nextReading, sanitizeReading, sanitizeReceipts, type LastReading, type ReadingInput, type Receipt } from "../../shared/memory";
import { sanitizeDraft, type OnboardingDraft } from "../../shared/onboarding";
import { POT_ID, POT_MAX_PER_WALLET } from "../../shared/pots";

export const STORAGE_KEY = "kobby:state:v1";
/** A record we could not read is copied here (plus a timestamp) before we start fresh. */
export const BACKUP_KEY_PREFIX = "kobby:state:backup:";
export const STATE_VERSION = 3;

export type GoalId = GoalKind;
import { isProfileId, profileFromHigherPct, type ProfileId } from "../../shared/profiles";
export type { ProfileId };
export type { Currency, GoalPicture, SavingOptionId };

export interface KobbyState {
  version: typeof STATE_VERSION;
  onboarded: boolean;
  goal: GoalId | null;
  /** The user's own words for the goal ("Lisbon"). null shows the kind's label. */
  goalName: string | null;
  goalPicture: GoalPicture | null;
  /** The goal's currency. Amounts are never converted between currencies. */
  currency: Currency;
  /**
   * Where the user saves, from the onboarding's country step (11 Dec 2026, no version bump: a
   * record saved before it reads null). It only picks the local currency shown next to dollars.
   */
  country: CountryId | null;
  /**
   * The language the user picked on the sign-in screen, the country step or Me (12 Dec 2026, no
   * version bump: a record saved before it reads null). Null follows the country, then the phone.
   */
  language: Locale | null;
  /** Target month, "YYYY-MM". A month rather than a count, so it does not go stale. */
  goalBy: string | null;
  /**
   * The goal that already showed "You kept your date." (shared/take-out goalReachedKey), so it shows
   * once per goal. Added 11 Dec 2026 without a version bump: a record saved before it reads null.
   */
  goalReachedFor: string | null;
  /** Target in the goal's currency. null means "not sure yet". */
  target: number | null;
  /**
   * The profile the user chose (Conservative, Balanced, Aggressive); null means Plunko's
   * suggestion. Added on 9 Dec 2026 without a version bump, the way `higherPct` was: a record saved
   * before it reads its old mix instead (higherPct 0 -> Conservative, 30 or 50 -> Balanced, none ->
   * null). The old `riskFeeling` and `higherPct` fields are read once for that and then dropped.
   */
  profile: ProfileId | null;
  /** Pretend savings, in the goal's currency. */
  pretendSaved: number;
  /** The option last replayed in Practice. Never set by Plunko, only by the user's own tap. */
  practiceOption: SavingOptionId | null;
  streak: number;
  /** Rest days left: each covers one missed day of the lesson streak ("rest day" in the copy). */
  freezeTokens: number;
  lastActiveDay: string | null;
  xp: number;
  completedLessons: string[];
  badges: string[];
  jarTried: boolean;
  seekerPromptSeen: boolean;
  /** The goal questions' answers before "Show my plan"; null once onboarding finishes. */
  onboardingDraft: OnboardingDraft | null;
  /**
   * The small moments already shown once ("backtest-seen", "first-signature", "first-deposit",
   * "milestone-50"), so each is marked a single time. This and the four fields below were added
   * without a version bump: a record saved before them reads as the initial values.
   */
  moments: string[];
  /** The last local day the app was opened, "YYYY-MM-DD": the "welcome back" line reads it. */
  lastOpenDay: string | null;
  /** Local months ("YYYY-MM") in which a deposit made from this app landed. A plain fact, never scored. */
  depositMonths: string[];
  /** The local day the first deposit made from this app landed, "YYYY-MM-DD". */
  firstDepositDay: string | null;
  /** The month ("YYYY-MM") whose "no deposit" note the user has already answered. */
  missedAck: string | null;
  /**
   * One receipt per deposit or withdrawal the user signed here that landed and matched what Plunko
   * checked (kind, part, amount, date, signature). Kept on the phone only. This and `lastReading`
   * were added without a version bump: a record saved before them reads as [] and null.
   */
  receipts: Receipt[];
  /** What Track last read from the wallet and the vaults, with its day. Null until a first read. */
  lastReading: LastReading | null;
  /**
   * The shared pots this phone joined or started, by code (newest last). Added on 10 Dec 2026
   * without a version bump: a record saved before it reads as []. Membership itself lives on the
   * server; this list only says which pots to show here.
   */
  pots: string[];
  /**
   * When the saved plan last changed, ms since the epoch (12 Dec 2026, no version bump: a record
   * saved before it reads null). Bumped only when a field that follows the wallet changes
   * (lib/state/profile-merge.ts), so the newer copy wins between devices.
   */
  updatedAt: number | null;
  /**
   * The wallet whose server copy this record was last matched with. Kept on this device only. A
   * record matched with another wallet is never pushed to this one: two people can share a phone.
   */
  syncedFor: string | null;
  /**
   * Where Sign starts, as the saver last left it: "$1 to try" or "My first step" and its amount
   * (13 Dec 2026, no version bump: a record saved before it reads null). Kept on this device only,
   * so a force-stop does not turn "$1 to try" back into the wallet's whole balance. Cleared when a
   * deposit lands.
   */
  signStartChoice: SignStartChoice | null;
}

export type SignStartChoice = { choice: "trial" | "full"; usd: number };

function sanitizeSignStart(value: unknown): SignStartChoice | null {
  if (!value || typeof value !== "object") return null;
  const { choice, usd } = value as Record<string, unknown>;
  if (choice !== "trial" && choice !== "full") return null;
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0 || usd > 1_000_000) return null;
  return { choice, usd: Math.round(usd * 100) / 100 };
}

export const INITIAL_STATE: KobbyState = {
  version: STATE_VERSION,
  onboarded: false,
  goal: null,
  goalName: null,
  goalPicture: null,
  currency: "USD",
  country: null,
  language: null,
  goalBy: null,
  goalReachedFor: null,
  target: null,
  profile: null,
  pretendSaved: 0,
  practiceOption: null,
  streak: 0,
  freezeTokens: 1,
  lastActiveDay: null,
  xp: 0,
  completedLessons: [],
  badges: [],
  jarTried: false,
  seekerPromptSeen: false,
  onboardingDraft: null,
  moments: [],
  lastOpenDay: null,
  depositMonths: [],
  firstDepositDay: null,
  missedAck: null,
  receipts: [],
  lastReading: null,
  pots: [],
  updatedAt: null,
  syncedFor: null,
  signStartChoice: null,
};

/** The user's LOCAL calendar day as YYYY-MM-DD. A UTC key would roll the streak at 21:00 in Brazil. */
export function dayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function daysBetween(a: string, b: string): number {
  // Both keys are calendar days; parse them as UTC midnights so DST never shifts the gap.
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Pure streak update used when a lesson is finished. */
export function advanceStreak(
  state: Pick<KobbyState, "streak" | "freezeTokens" | "lastActiveDay">,
  today: string,
): Pick<KobbyState, "streak" | "freezeTokens" | "lastActiveDay"> {
  const { lastActiveDay } = state;
  if (lastActiveDay === today) return state;
  if (!lastActiveDay) return { streak: 1, freezeTokens: state.freezeTokens, lastActiveDay: today };
  const gap = daysBetween(lastActiveDay, today);
  if (gap === 1) return { streak: state.streak + 1, freezeTokens: state.freezeTokens, lastActiveDay: today };
  if (gap === 2 && state.freezeTokens > 0)
    return { streak: state.streak + 1, freezeTokens: state.freezeTokens - 1, lastActiveDay: today };
  return { streak: 1, freezeTokens: state.freezeTokens, lastActiveDay: today };
}

export interface LessonCompletion {
  next: KobbyState;
  firstEver: boolean;
  newBadges: string[];
}

export function applyLessonCompletion(prev: KobbyState, lessonId: string, today: string): LessonCompletion {
  if (prev.completedLessons.includes(lessonId)) return { next: prev, firstEver: false, newBadges: [] };
  const completedLessons = [...prev.completedLessons, lessonId];
  const badges = badgesFor(completedLessons);
  return {
    next: {
      ...prev,
      ...advanceStreak(prev, today),
      completedLessons,
      xp: prev.xp + XP_PER_LESSON,
      badges,
    },
    firstEver: prev.completedLessons.length === 0,
    newBadges: badges.filter((b) => !prev.badges.includes(b)),
  };
}

export interface ParsedState {
  state: KobbyState;
  /** The raw text to keep under a backup key, when we could not use it. */
  backup: string | null;
  reason: string | null;
}

type Migration = (record: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] turns a version-n record into a version-(n+1) record. */
const MIGRATIONS: Record<number, Migration> = {
  // v2 dropped the demo-mode switch and the unused activeDays list.
  1: ({ demoMode: _demoMode, activeDays: _activeDays, ...rest }) => ({ ...rest, version: 2 }),
  // v3 grew the goal: kinds trip / phone / own, a name, a picture, a currency and a month.
  // v2's "rainy" and "big" become "own" and keep their words; v2 targets were pretend dollars.
  2: (record) => {
    const legacy: Record<string, string> = { rainy: "A rainy day", big: "Something big" };
    const old = typeof record.goal === "string" ? record.goal : null;
    const goal: GoalId | null = old === "trip" ? "trip" : old && legacy[old] ? "own" : null;
    return {
      ...record,
      version: 3,
      goal,
      goalName: old && legacy[old] ? legacy[old] : null,
      goalPicture: goal ? (GOAL_KINDS.find((k) => k.id === goal)?.picture ?? null) : null,
      currency: "USD",
      goalBy: null,
      practiceOption: null,
    };
  },
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function stringList(value: unknown, pattern: RegExp, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const kept: string[] = [];
  for (const item of value) if (typeof item === "string" && pattern.test(item) && !kept.includes(item)) kept.push(item);
  return kept.slice(-max);
}

/** A stored field that holds a value it cannot have falls back to its initial value. */
function sanitize(state: KobbyState): KobbyState {
  const oneOf = <T>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  const finite = (value: unknown, fallback: number | null) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  return {
    ...state,
    goal: oneOf<GoalId | null>(state.goal, GOAL_KIND_IDS, null),
    goalName: typeof state.goalName === "string" && state.goalName.trim() ? state.goalName.slice(0, 40) : null,
    goalPicture: oneOf<GoalPicture | null>(state.goalPicture, GOAL_PICTURES, null),
    currency: oneOf<Currency>(state.currency, CURRENCIES.map((c) => c.id), "USD"),
    country: isCountryId(state.country) ? state.country : null,
    language: isLocale(state.language) ? state.language : null,
    goalBy: typeof state.goalBy === "string" && MONTH.test(state.goalBy) ? state.goalBy : null,
    goalReachedFor: typeof state.goalReachedFor === "string" && state.goalReachedFor.length <= 200 ? state.goalReachedFor : null,
    target: finite(state.target, null),
    profile: isProfileId(state.profile) ? state.profile : null,
    pretendSaved: finite(state.pretendSaved, 0) ?? 0,
    practiceOption: oneOf<SavingOptionId | null>(state.practiceOption, SAVING_OPTIONS.map((o) => o.id), null),
    onboardingDraft: sanitizeDraft(state.onboardingDraft),
    moments: stringList(state.moments, /^[a-z0-9-]{1,32}$/, 32),
    lastOpenDay: typeof state.lastOpenDay === "string" && DAY.test(state.lastOpenDay) ? state.lastOpenDay : null,
    depositMonths: stringList(state.depositMonths, MONTH, 240),
    firstDepositDay: typeof state.firstDepositDay === "string" && DAY.test(state.firstDepositDay) ? state.firstDepositDay : null,
    missedAck: typeof state.missedAck === "string" && MONTH.test(state.missedAck) ? state.missedAck : null,
    receipts: sanitizeReceipts(state.receipts),
    lastReading: sanitizeReading(state.lastReading),
    pots: stringList(state.pots, POT_ID, POT_MAX_PER_WALLET),
    updatedAt: typeof state.updatedAt === "number" && Number.isSafeInteger(state.updatedAt) && state.updatedAt >= 0 ? state.updatedAt : null,
    signStartChoice: sanitizeSignStart(state.signStartChoice),
    syncedFor: typeof state.syncedFor === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(state.syncedFor) ? state.syncedFor : null,
  };
}

export function parseStoredState(raw: string | null): ParsedState {
  if (!raw) return { state: INITIAL_STATE, backup: null, reason: null };
  let record: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    record = parsed as Record<string, unknown>;
  } catch (error) {
    return { state: INITIAL_STATE, backup: raw, reason: `could not parse stored state: ${String(error)}` };
  }
  let version = typeof record.version === "number" ? record.version : NaN;
  while (version < STATE_VERSION && MIGRATIONS[version]) {
    record = MIGRATIONS[version](record);
    version += 1;
  }
  if (version !== STATE_VERSION) {
    return { state: INITIAL_STATE, backup: raw, reason: `stored state has unknown version ${String(record.version)}` };
  }
  // A record saved before profiles holds its mix as `higherPct`: it becomes the profile once.
  if (!isProfileId(record.profile)) record = { ...record, profile: profileFromHigherPct(record.higherPct) };
  const known = Object.fromEntries(
    Object.entries(record).filter(([key]) => key in INITIAL_STATE),
  ) as Partial<KobbyState>;
  return { state: sanitize({ ...INITIAL_STATE, ...known, version: STATE_VERSION }), backup: null, reason: null };
}

/** The state with one more receipt; the same state when the receipt is malformed or already kept. */
export function withReceipt(prev: KobbyState, receipt: Receipt): KobbyState {
  const receipts = appendReceipt(prev.receipts, receipt);
  return receipts.length === prev.receipts.length ? prev : { ...prev, receipts };
}

/** The state with a new last reading; the same state when nothing in it changed. */
export function withReading(prev: KobbyState, reading: ReadingInput, today: string): KobbyState {
  const lastReading = nextReading(prev.lastReading, reading, today);
  return JSON.stringify(lastReading) === JSON.stringify(prev.lastReading) ? prev : { ...prev, lastReading };
}

/** The state with this pot listed (once, newest last); the same state when it already is. */
export function withPot(prev: KobbyState, id: string): KobbyState {
  if (!POT_ID.test(id) || prev.pots.includes(id)) return prev;
  return { ...prev, pots: [...prev.pots, id].slice(-POT_MAX_PER_WALLET) };
}

/** The state without this pot; the same state when it is not listed. */
export function withoutPot(prev: KobbyState, id: string): KobbyState {
  return prev.pots.includes(id) ? { ...prev, pots: prev.pots.filter((p) => p !== id) } : prev;
}
