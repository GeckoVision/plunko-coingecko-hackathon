// Quick start: the five first things a new saver does, in order, each ticked from what the app
// already knows (the goal, the plan, the wallet's dollars, the first deposit, the freeze lesson).
// Nothing here is stored except the saver's choice to hide the card (a moment id).
import type { Tr } from "./i18n/catalog";
import { hasDeposit, vaultHolds, type Receipt } from "./memory";
import { MONEY_ROUTES } from "./money";
import { PLAN_ROUTES } from "./plan";

export type QuickStepId = "goal" | "plan" | "fund" | "deposit" | "freeze";

export interface QuickStep {
  id: QuickStepId;
  title: string;
  /** Shown while the step is still to do. */
  hint: string;
  href: string;
  done: boolean;
}

export interface QuickStartInput {
  goal: string | null;
  profile: string | null;
  moments: readonly string[];
  receipts: readonly Receipt[];
  firstDepositDay: string | null;
  completedLessons: readonly string[];
  /** Dollars the app counted for the goal (wallet USDC and vault), null when not read. */
  savedUsd: number | null;
  /** Dollars in the vaults, read from Solana; null or absent when not read. */
  vaultUsd?: number | null;
}

/** Kept in KobbyState.moments once the saver hides the card. */
export const QUICKSTART_HIDDEN = "quickstart-hidden";
/** The lesson that answers "who can freeze your money?" (shared/lessons.ts). */
export const FREEZE_LESSON_ID = "who-can-freeze";
const PROMISE_SIGNED = "first-signature";

export const QUICKSTART_COPY = {
  title: "Quick start",
  hide: "Hide quick start",
  show: "Show quick start",
  done: "All five done. Your plan is running.",
  /** A ticked step, for a screen reader. */
  stepDone: "Done",
} as const;

/** Each step's words, in English (collected as en.home.quickstart.steps). */
export const QUICKSTART_STEPS: Readonly<Record<QuickStepId, { title: string; hint: string }>> = {
  goal: { title: "Set your goal", hint: "What you save for, how much, and by when." },
  plan: { title: "Choose a plan", hint: "How your dollars wait until your date." },
  fund: { title: "Add money", hint: "USDC sent from another wallet or an exchange." },
  deposit: { title: "Make your first deposit", hint: "Your wallet signs. Plunko never holds your money." },
  freeze: { title: "Who can touch your money? (2 min)", hint: "One short lesson." },
};

/** "2 of 5 done". */
export const quickStartProgressLine = (done: number, total: number) => `${done} of ${total} done`;

export function quickStartSteps(input: QuickStartInput, t?: Tr): QuickStep[] {
  const words = t?.copy.home.quickstart.steps ?? QUICKSTART_STEPS;
  const deposited = input.firstDepositDay !== null || hasDeposit(input.receipts) || vaultHolds(input.vaultUsd);
  const signed = input.moments.includes(PROMISE_SIGNED);
  const funded = deposited || (input.savedUsd !== null && input.savedUsd > 0);
  return [
    { id: "goal", title: words.goal.title, hint: words.goal.hint, href: "/goal/edit", done: input.goal !== null },
    { id: "plan", title: words.plan.title, hint: words.plan.hint, href: PLAN_ROUTES.plan, done: input.profile !== null || signed || deposited },
    { id: "fund", title: words.fund.title, hint: words.fund.hint, href: MONEY_ROUTES.add, done: funded },
    { id: "deposit", title: words.deposit.title, hint: words.deposit.hint, href: PLAN_ROUTES.sign, done: deposited },
    { id: "freeze", title: words.freeze.title, hint: words.freeze.hint, href: `/lesson/${FREEZE_LESSON_ID}`, done: input.completedLessons.includes(FREEZE_LESSON_ID) },
  ];
}

/** "2 of 5 done". */
export function quickStartProgress(steps: readonly QuickStep[], t?: Tr): string {
  return (t?.copy.home.quickstart.progress ?? quickStartProgressLine)(steps.filter((s) => s.done).length, steps.length);
}

/** The first step still to do, or null when all are done. */
export function nextQuickStep(steps: readonly QuickStep[]): QuickStep | null {
  return steps.find((s) => !s.done) ?? null;
}

/** The Goal tab shows the card until every step is done or the saver hides it. */
export function showQuickStartOnGoal(steps: readonly QuickStep[], moments: readonly string[]): boolean {
  return nextQuickStep(steps) !== null && !moments.includes(QUICKSTART_HIDDEN);
}
