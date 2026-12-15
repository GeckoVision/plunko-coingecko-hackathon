// Part 2c in English: Ask Plunko, the lessons, the words, Simulate and the baskets, the freeze
// screen, Export my account and the legal links. Like en.ts, it gathers the words from the modules
// that own them, so their own tests keep reading the same text; it must never import the catalog
// back at run time (those modules import its type only).
import { ASK_COPY, askTexts } from "../../ask";
import { BASKET_WORDS } from "../../baskets";
import { FREEZE_WORDS } from "../../freeze";
import { GLOSSARY_COPY, termTexts } from "../../glossary";
import {
  BADGES,
  DROP_WORDS,
  LEARNED_PART,
  LESSON_DONE_LINE,
  LESSON_PLAN_NOTE,
  LESSON_SEE_PLAN,
  LESSON_STATUS,
  TRACKS,
  lessonTexts,
  saveBlurb,
  type TrackId,
} from "../../lessons";
import { GOAL_PROGRESS_WORDS } from "../../plan";
import { SIM_COPY, SIM_LINES } from "../../simulate";
import { STRONG_COPY } from "../../strong-money";

function trackWords(): Record<TrackId, { title: string; blurb: string }> {
  const out = {} as Record<TrackId, { title: string; blurb: string }>;
  for (const t of TRACKS) out[t.id] = { title: t.title, blurb: t.blurb };
  return out;
}

function badgeWords(): Record<string, { title: string; description: string }> {
  const out: Record<string, { title: string; description: string }> = {};
  for (const b of BADGES) out[b.id] = { title: b.title, description: b.description };
  return out;
}

export const LEARN_EN = {
  ask: {
    ...ASK_COPY,
    questions: askTexts(),
    glossaryLink: GLOSSARY_COPY.link,
    advancedTitle: "Advanced: pools and prices",
    advancedLead: "For people already trading. Not needed to save for your goal.",
    moreToExplore: "More to explore",
    links: {
      check: { title: "Check a token", body: "Is it the real one? Search a token or a pool." },
      advanced: { title: "Advanced: pools", body: "The Jar, pool simulations and your pool positions." },
    },
    shelfTitle: "LP Army shelf",
    shelfLead: "A longer course is coming. Each Plunko lesson maps to an LP Army topic:",
    disclosure: "Lessons simplify the maths. Past numbers are not a promise.",
    stopA11y: (number: number, title: string, state: string) => `Lesson ${number}, ${title}, ${state}`,
    stopDone: "done",
    stopNext: "next",
    stopLater: "later",
    progressOf: (total: number) => `of ${total}`,
    progressA11y: (done: number, total: number) => `${done} of ${total} lessons done`,
  },
  learn: {
    tracks: trackWords(),
    saveBlurb,
    status: { ...LESSON_STATUS },
    planNote: { ...LESSON_PLAN_NOTE },
    doneLine: { ...LESSON_DONE_LINE },
    doneDefault: "Done. That is +10 XP.",
    seePlan: LESSON_SEE_PLAN,
    learnedPart: LEARNED_PART,
    badges: badgeWords(),
    lessons: lessonTexts(),
    drop: DROP_WORDS,
    /** The lesson screen. */
    screen: {
      tapToSwap: "Tap to make swaps.",
      replayEyebrow: "Pretend money · real past prices",
      notFoundTitle: "Lesson not found",
      notFoundBody: "That lesson does not exist.",
      backToAsk: "Back to Ask Plunko",
      practice: "Practice example",
      gotIt: "Got it",
      forReal: "Do it for real",
      next: "Next lesson",
      jar: "Try the Liquidity Jar",
      backToPath: "Back to my path",
    },
  },
  glossary: { ...GLOSSARY_COPY, terms: termTexts() },
  simulate: { ...SIM_COPY, ...SIM_LINES, strong: STRONG_COPY },
  baskets: BASKET_WORDS,
  freeze: FREEZE_WORDS,
  goalProgress: GOAL_PROGRESS_WORDS,
  /** The past-days chart on a profile (components/kobby/backtest-card.tsx). */
  backtest: {
    snapshot: (stamp: string) => `Snapshot from ${stamp}`,
    putInOn: (amount: string, day: string) => `${amount} put in on ${day} would be`,
    overDays: (pct: string, days: number) => `${pct} over ${days} days. Past days, not a promise.`,
    cdbSameDays: (amount: string) => `A CDB over the same days: ${amount}.`,
    thisProfile: "This profile",
    chartA11y: (from: string, to: string, start: string, end: string, compared: string) =>
      `Your plan's value every day from ${from} to ${to}, from ${start} to ${end}, compared with ${compared}.`,
    neverBelow: "It never went below where it started.",
    worst: (amount: string, day: string, pct: string) => `Worst moment: ${amount} on ${day} (${pct} below its high).`,
    cdbHalf: (legend: string, amount: string) => `${legend}: ${amount}. Dollars can beat or trail a CDB. Over 1 to 3 years since 2006 it was about half and half.`,
    inReais: "In reais",
    solAlone: (start: string, end: string, pct: string) => `The SOL part alone: ${start} became ${end} (${pct}).`,
    part: (pct: string, name: string, start: string, end: string, change: string) => `${pct} ${name}: ${start} to ${end} (${change})`,
    gap: (source: string, days: number, from: string, to: string, filled: boolean) =>
      `${source}: ${days} missing day${days === 1 ? "" : "s"} from ${from} to ${to}, ${filled ? "carried forward" : "left out"}.`,
    sourceRead: (label: string, stamp: string) => `${label} · read ${stamp}`,
    heldNote: "Bought once on the first day and held: no rebalancing, no fees counted.",
  },
  legal: {
    privacy: "Privacy",
    terms: "Terms",
  },
};
