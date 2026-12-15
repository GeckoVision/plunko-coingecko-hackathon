// English, the source language. The words stay in their own modules (LOGIN_COPY, ONBOARDING_COPY,
// COUNTRIES, ...) so the existing copy tests keep reading them; this file gathers them into the
// shape every other language must fill (Catalog = Widen<typeof en>, shared/i18n/catalog.ts).
// A module gathered here must never import the catalog back at run time (a type import is fine):
// en.ts imports it, so the cycle would read a half-built module.
import { GOAL_EDIT_EN } from "./sections/goalEdit.en";
import { COMMON_EN } from "./sections/common.en";
import { PART_VIEW_EN } from "./sections/partView.en";
import { PARTS_EN } from "./sections/parts.en";
import { COMMITMENT_COPY, COMMITMENT_COPY_PLUNKO, COMMITMENT_LINES } from "../commitment";
import { COUNTRIES, RATE_COPY, type CountryId } from "../country";
import { DREAM_COPY } from "../dream";
import { AMOUNT_COPY } from "../goal-amount";
import { DATE_WORDS, GOAL_KIND_IDS, GOAL_PHRASE, LOCAL_CURRENCIES, goalKindLabel, type GoalKind, type LocalCurrency } from "../goals";
import { HIGHER_LINES, HIGHER_WARNING_COPY } from "../higher-yield";
import { LOGIN_COPY, ME_COPY, loginSavingFor } from "../login-copy";
import { MONEY_LINES } from "../money";
import { GOAL_CARD_LINE, HOW_IT_WORKS, NAME_HINT, ONBOARDING_COPY, goalNamedEnglish } from "../onboarding";
import { PLAN_COPY } from "../plan";
import { SUGGESTION_COPY, SUGGESTION_LINES } from "../plan-suggestion";
import { PLAN_SCREEN_COPY, PROFILE_LINES } from "../profiles";
import { SIGN_COPY, SIGN_LINES } from "../sign-preview";
import { WHO_COPY, WHO_LINES } from "../who-does-what";
import { ACCOUNT_EN } from "./sections/account.en";
import { PART2B_EN } from "./sections/part2b.en";
import { PROFILE_SYNC_EN } from "./sections/profileSync.en";
import { REMINDERS_EN } from "./sections/reminders.en";
import { JUDGE_PATH_EN } from "./sections/judgePath.en";
import { PART2C_EN } from "./sections/part2c";

function countryWords(): Record<CountryId, { label: string; line: string }> {
  const out = {} as Record<CountryId, { label: string; line: string }>;
  for (const c of COUNTRIES) out[c.id] = { label: c.label, line: c.line };
  return out;
}

function goalLabels(): Record<GoalKind, string> {
  const out = {} as Record<GoalKind, string>;
  for (const kind of GOAL_KIND_IDS) out[kind] = goalKindLabel(kind) ?? kind;
  return out;
}

/** Each currency mid-sentence: "reais", "bolivianos", "argentine pesos". */
function currencyNames(): Record<LocalCurrency, string> {
  const out = {} as Record<LocalCurrency, string>;
  for (const c of LOCAL_CURRENCIES) out[c.id] = c.label.toLowerCase();
  return out;
}

export const en = {
  ...PART2C_EN,
  language: {
    label: "Language",
    hint: "Choose the language Plunko uses",
  },
  login: {
    ...LOGIN_COPY,
    savingFor: loginSavingFor,
  },
  onboarding: {
    ...ONBOARDING_COPY,
    /** The three welcome cards' words; the icons stay in HOW_IT_WORKS. */
    howItWorks: HOW_IT_WORKS.map(({ line, body }) => ({ line, body })),
    goalCardLine: GOAL_CARD_LINE as Record<GoalKind, string>,
    nameHint: NAME_HINT as Record<GoalKind, string>,
    goalLabel: goalLabels(),
    whenOther: "Other",
    named: goalNamedEnglish,
    /** "1 of 3" over a welcome card. */
    counter: (index: number, total: number) => `${index} of ${total}`,
    cardA11y: (index: number, total: number) => `Card ${index} of ${total}`,
    details: "Details",
    example: (amount: string) => `e.g. ${amount}`,
    monthsButton: (months: number) => `Use ${months} ${months === 1 ? "month" : "months"}`,
    typeMonths: "Type a number of months",
    monthsA11y: "Months until your goal",
    /** The monthly card and its rate line (shared/country.ts). */
    rate: RATE_COPY,
    /** The goal's own sentences (shared/dream.ts). */
    dream: DREAM_COPY,
    /** Why "Choose a plan" waits (shared/goal-amount.ts). */
    amountGate: AMOUNT_COPY,
  },
  country: countryWords(),
  currencyName: currencyNames(),
  dates: DATE_WORDS,
  goalPhrase: GOAL_PHRASE as Record<GoalKind, string>,
  tabs: {
    index: { title: "Home", a11y: "Home, your goal" },
    simulate: { title: "Simulate", a11y: "Simulate, what if you had saved before" },
    ask: { title: "Ask Plunko", a11y: "Ask Plunko, questions and lessons" },
    earnings: { title: "Earnings", a11y: "Earnings, what your money earned" },
    me: { title: "Me", a11y: "Me, your account" },
  },
  me: ME_COPY,
  plan: {
    ...PLAN_COPY,
    profiles: { ...PLAN_SCREEN_COPY, ...PROFILE_LINES },
    suggestion: { ...SUGGESTION_COPY, ...SUGGESTION_LINES },
  },
  higher: { ...HIGHER_WARNING_COPY, ...HIGHER_LINES },
  sign: { ...SIGN_COPY, ...SIGN_LINES },
  commitment: { wallet: COMMITMENT_COPY, plunko: COMMITMENT_COPY_PLUNKO, ...COMMITMENT_LINES },
  who: { ...WHO_COPY, ...WHO_LINES },
  money: MONEY_LINES,
  ...PART2B_EN,
  ...PROFILE_SYNC_EN,
  ...REMINDERS_EN,
  ...JUDGE_PATH_EN,
  ...ACCOUNT_EN,
  ...GOAL_EDIT_EN,
  ...PARTS_EN,
  ...PART_VIEW_EN,
  ...COMMON_EN,
};
