import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS } from "../shared/i18n/catalog";
import { WALLET_IDLE_AT_SIGN, WALLET_STATUS_COPY } from "../lib/wallet/today-wallet";
import type { BacktestReais } from "../shared/backtest";
import { LEARNED_PART, LESSON_DONE_LINE, LESSON_PLAN_NOTE, TRACKS, learnedLessonFor, lessonStatusLine, trackBlurb } from "../shared/lessons";
import { LOGIN_COPY, ME_COPY, lessonStreakLine, loginHeadline } from "../shared/login-copy";
import { mixWaitLine } from "../shared/mix";
import { HOW_IT_WORKS, MONTHS_QUESTION, ONBOARDING_COPY } from "../shared/onboarding";
import { PART_WHY, PLAN_COPY } from "../shared/plan";
import { PROFILES, profileSplit } from "../shared/profiles";
import { annualisedPct, whyDollarsLines, WHY_DOLLARS_TITLE } from "../shared/reais";
import {
  MOMENT_COPY,
  WELCOME_BACK_DAYS,
  addLabel,
  depositLandedLine,
  firstDepositLine,
  milestoneCelebrates,
  milestoneMoment,
  milestoneReached,
  milestoneText,
  missedMonth,
  missedMonthText,
  monthDoneLine,
  monthName,
  monthsSaving,
  recordDeposit,
  shiftMonth,
  welcomeBackLine,
  withdrawMoveLine,
} from "../shared/track-copy";
import { DEPOSITS_BANNER, DEPOSITS_OFF_INLINE, QUEUE_ACK_LABEL, VAULT_OFF_REASON, depositsBanner, vaultRefusalLine } from "../shared/vault";
import { SIGN_LINES, signDepositsBanner } from "../shared/sign-preview";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const DEC_9 = new Date(2026, 11, 9);

describe("milestones: which one, and what it says", () => {
  it("picks the highest milestone the counted savings have reached", () => {
    expect(milestoneReached(0, 1500)).toBe(0);
    expect(milestoneReached(374.99, 1500)).toBe(0);
    expect(milestoneReached(375, 1500)).toBe(25);
    expect(milestoneReached(749, 1500)).toBe(25);
    expect(milestoneReached(750, 1500)).toBe(50);
    expect(milestoneReached(1125, 1500)).toBe(75);
    expect(milestoneReached(1499.99, 1500)).toBe(75);
    expect(milestoneReached(1500, 1500)).toBe(100);
    expect(milestoneReached(2000, 1500)).toBe(100);
    expect(milestoneReached(500, null)).toBe(0);
    expect(milestoneReached(500, 0)).toBe(0);
    expect(milestoneReached(Number.NaN, 1500)).toBe(0);
  });

  const base = { phrase: "Lisbon", phraseCap: "Lisbon", target: 1500, monthsLeft: 9, monthsSaving: 17, holdsHigher: false };

  it("says each milestone with the goal's name and amounts counted from what was put in", () => {
    expect(milestoneText({ ...base, milestone: 0, saved: 100 })).toBeNull();
    expect(milestoneText({ ...base, milestone: 25, saved: 400 })).toEqual({ milestone: 25, line: "A quarter of Lisbon is saved: $375 of $1,500.", next: null });
    expect(milestoneText({ ...base, milestone: 50, saved: 760 })?.line).toBe("Half of Lisbon is saved: $750 of $1,500. 9 months left.");
    expect(milestoneText({ ...base, milestone: 50, saved: 760, monthsLeft: 1 })?.line).toBe("Half of Lisbon is saved: $750 of $1,500. 1 month left.");
    expect(milestoneText({ ...base, milestone: 50, saved: 760, monthsLeft: null })?.line).toBe("Half of Lisbon is saved: $750 of $1,500.");
    expect(milestoneText({ ...base, milestone: 75, saved: 1125 })).toEqual({ milestone: 75, line: "Three quarters saved. $375 left for Lisbon.", next: null });
    expect(milestoneText({ ...base, milestone: 100, saved: 1500 })).toEqual({
      milestone: 100,
      line: "Lisbon is saved. $1,500, in dollars, in 17 months.",
      next: "Take it out when you are ready.",
    });
    // Without a known first deposit the line makes no claim about how long it took.
    expect(milestoneText({ ...base, milestone: 100, saved: 1500, monthsSaving: null })?.line).toBe("Lisbon is saved. $1,500, in dollars.");
    // A goal with no name of its own reads naturally mid-sentence and at the start of one.
    expect(milestoneText({ ...base, phrase: "your trip", phraseCap: "Your trip", milestone: 100, saved: 1500 })?.line).toBe("Your trip is saved. $1,500, in dollars, in 17 months.");
  });

  it("reminds about the queue only when money sits in the higher part", () => {
    expect(milestoneText({ ...base, milestone: 75, saved: 1125, holdsHigher: true })?.next).toBe(
      "Planning to use it soon? Start the higher part's withdrawal early. It can wait in a queue.",
    );
    expect(milestoneText({ ...base, milestone: 100, saved: 1500, holdsHigher: true })?.next).toBe("Take it out when you are ready. The higher part can wait in a queue.");
  });

  it("lets the fish celebrate half and the whole, each under its own once-only id", () => {
    expect([0, 25, 50, 75, 100].map((m) => milestoneCelebrates(m as 0 | 25 | 50 | 75 | 100))).toEqual([false, false, true, false, true]);
    expect(milestoneMoment(50)).toBe("milestone-50");
    expect(milestoneMoment(100)).toBe("milestone-100");
  });
});

describe("a month with no deposit: which month, and what it says", () => {
  const state = { firstDepositDay: "2026-09-10", depositMonths: ["2026-09", "2026-10"], missedAck: null };

  it("names last month only when it passed with no deposit and the note is unanswered", () => {
    expect(missedMonth({ now: DEC_9, ...state })).toBe("2026-11");
    expect(missedMonth({ now: DEC_9, ...state, depositMonths: ["2026-09", "2026-10", "2026-11"] })).toBeNull();
    // A deposit this month already answers it.
    expect(missedMonth({ now: DEC_9, ...state, depositMonths: ["2026-09", "2026-12"] })).toBeNull();
    expect(missedMonth({ now: DEC_9, ...state, missedAck: "2026-11" })).toBeNull();
    // An older answer does not silence a new month.
    expect(missedMonth({ now: DEC_9, ...state, missedAck: "2026-10" })).toBe("2026-11");
    // Never before a first deposit, and never for the month the saving started in.
    expect(missedMonth({ now: DEC_9, firstDepositDay: null, depositMonths: [], missedAck: null })).toBeNull();
    expect(missedMonth({ now: DEC_9, firstDepositDay: "2026-11-20", depositMonths: ["2026-11"], missedAck: null })).toBeNull();
    expect(missedMonth({ now: DEC_9, firstDepositDay: "2026-12-01", depositMonths: ["2026-12"], missedAck: null })).toBeNull();
    // Across a year's end.
    expect(missedMonth({ now: new Date(2027, 0, 5), firstDepositDay: "2026-09-10", depositMonths: ["2026-11"], missedAck: null })).toBe("2026-12");
  });

  it("states the fact, what is still there, and the two ways on, with no blame", () => {
    // By hand: $1,500 goal, $300 saved, June 2027 is 6 months after December 2026.
    // Keep the date: 1200 / 6 = 200 a month. Keep the step: 1200 / 7 = 171.43 -> 172, one month later.
    const text = missedMonthText({ month: "2026-11", phrase: "Lisbon", saved: 300, target: 1500, currency: "USD", goalBy: "2027-06", now: DEC_9 });
    expect(text.line).toBe("No deposit through Plunko in November. What you saved is still there. $200 a month keeps June 2027. Or keep $172, and Lisbon moves to July 2027.");
    expect(text.keepLabel).toBe("Keep June 2027");
    expect(text.moveLabel).toBe("Move the date");
    expect(text.movedGoalBy).toBe("2027-07");
    expect(text.line).not.toMatch(/missed|behind|streak|late|!|sorry|fail/i);
  });

  it("falls back to the plain fact when there is no date or amount to work with", () => {
    const plain = "No deposit through Plunko in November. What you saved is still there.";
    const base = { month: "2026-11", phrase: "Lisbon", saved: 300, target: 1500, currency: "USD" as const, goalBy: "2027-06", now: DEC_9 };
    expect(missedMonthText({ ...base, goalBy: null })).toEqual({ line: plain, keepLabel: null, moveLabel: null, movedGoalBy: null });
    expect(missedMonthText({ ...base, target: null }).line).toBe(plain);
    expect(missedMonthText({ ...base, goalBy: "2026-12" }).line).toBe(plain);
    // Already saved in full: nothing to catch up.
    expect(missedMonthText({ ...base, saved: 1500 }).line).toBe(plain);
  });

  it("does month arithmetic across a year's end", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("soon", 1)).toBeNull();
    expect(monthName("2026-11")).toBe("November");
    expect(monthsSaving("2026-09-10", DEC_9)).toBe(3);
    expect(monthsSaving("2026-12-01", DEC_9)).toBe(0);
    expect(monthsSaving(null, DEC_9)).toBeNull();
  });
});

describe("deposits, withdrawals and coming back", () => {
  it("records a landed deposit as two plain facts, once per month", () => {
    const first = recordDeposit({ depositMonths: [], firstDepositDay: null }, "2026-12-09");
    expect(first).toEqual({ depositMonths: ["2026-12"], firstDepositDay: "2026-12-09" });
    expect(recordDeposit(first, "2026-12-20")).toEqual(first);
    expect(recordDeposit(first, "2027-01-03")).toEqual({ depositMonths: ["2026-12", "2027-01"], firstDepositDay: "2026-12-09" });
  });

  it("says what landed, and that the goal has started only the first time", () => {
    expect(depositLandedLine({ usd: 35, part: "steady", first: true, phrase: "Lisbon" })).toBe("Done. $35.00 is in the steady part. You started saving for Lisbon.");
    expect(depositLandedLine({ usd: 15, part: "higher", first: false, phrase: "Lisbon" })).toBe("Done. $15.00 is in the higher part.");
    expect(firstDepositLine("Lisbon", 50, 1500)).toBe("You started saving for Lisbon. $50 of $1,500 is saved in dollars.");
    expect(firstDepositLine("your trip", null, 1500)).toBe("You started saving for your trip.");
    expect(monthDoneLine({ now: DEC_9, monthsLeft: 17, phrase: "Lisbon" })).toBe("December is done. 17 months left to Lisbon.");
    expect(monthDoneLine({ now: DEC_9, monthsLeft: 0, phrase: "Lisbon" })).toBe("December is done.");
  });

  it("names the month's step on Track's button", () => {
    expect(addLabel({ now: DEC_9, monthly: 84, currency: "USD" })).toBe("Add December's $84");
    expect(addLabel({ now: DEC_9, monthly: null, currency: "USD" })).toBe("Add to my plan");
    expect(addLabel({ now: DEC_9, monthly: 0, currency: "USD" })).toBe("Add to my plan");
  });

  it("says where a withdrawal moves the goal's month, counting only what is put in", () => {
    const base = { saved: 300, target: 1500, currency: "USD" as const, goalBy: "2027-06", now: DEC_9, phraseCap: "Lisbon" };
    // By hand: 6 months left, 1200 to go, 200 a month. Take out 200: 1400 / 200 = 7 months -> July 2027.
    expect(withdrawMoveLine({ ...base, amountUsd: 200 })).toBe("Taking out $200 now moves Lisbon to about July 2027.");
    // 1210 to go is 202 a month (rounded up), so $1 less still fits in 6 months: the date does not move.
    expect(withdrawMoveLine({ ...base, saved: 290, amountUsd: 1 })).toBeNull();
    expect(withdrawMoveLine({ ...base, amountUsd: 0 })).toBeNull();
    expect(withdrawMoveLine({ ...base, amountUsd: 200, goalBy: null })).toBeNull();
    expect(withdrawMoveLine({ ...base, amountUsd: 200, target: null })).toBeNull();
    expect(withdrawMoveLine({ ...base, amountUsd: 200, currency: "BRL" })).toBeNull();
  });

  it("welcomes back after a gap, with what was counted when it is known", () => {
    expect(WELCOME_BACK_DAYS).toBe(14);
    const base = { today: "2026-12-09", phraseCap: "Lisbon", saved: 340, target: 1500 };
    expect(welcomeBackLine({ ...base, lastOpenDay: "2026-11-20" })).toBe("Welcome back. Lisbon is where you left it: $340 of $1,500.");
    expect(welcomeBackLine({ ...base, lastOpenDay: "2026-11-20", saved: null })).toBe("Welcome back. Lisbon is where you left it.");
    expect(welcomeBackLine({ ...base, lastOpenDay: "2026-11-26" })).toBeNull();
    expect(welcomeBackLine({ ...base, lastOpenDay: "2026-12-09" })).toBeNull();
    expect(welcomeBackLine({ ...base, lastOpenDay: null })).toBeNull();
  });

  it("keeps the moments' words plain", () => {
    expect(MOMENT_COPY.backtestSeen).toBe("This is your mix on real past days.");
    expect(MOMENT_COPY.backtestWorst).toBe("The worst day is on the chart too.");
  });

  it("marks a deposit only when it landed and matched, and never scores it", () => {
    const review = read("components/kobby/vault-review.tsx");
    expect(review).toMatch(/if \(landed\.every\(\(check\) => check\?\.ok === true\)\) onVerified\?\.\(\);/);
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/onVerified=\{\(signatures\) => \{/);
    expect(sign).toMatch(/update\(\{ \.\.\.recordDeposit\(state, dayKey\(\)\), signStartChoice: null \}\);/);
    // Deposits add no XP, no streak and no badge.
    expect(sign).not.toMatch(/completeLesson|advanceStreak|xp:|streak:|badges:/);
    expect(read("shared/track-copy.ts")).not.toMatch(/\bxp\b|advanceStreak|badge/i);
    // The fish stays off Sign and the basket checks.
    expect(sign).not.toMatch(/<Mascot/);
    expect(read("components/kobby/basket-detail.tsx")).not.toMatch(/<Mascot/);
    const track = read("app/plan/track.tsx");
    expect(track).toMatch(/useMoment\(MOMENTS\.firstDeposit,/);
    expect(track).toMatch(/milestoneText\(/);
    expect(track).toMatch(/missedMonthText\(/);
  });
});

const REAIS: BacktestReais = { planReturnPct: 12.4, cdbNetReturnPct: 10.2, cdbTaxRatePct: 20, usdBrlStart: 5.2, usdBrlEnd: 5.6, usdBrlLow: 4.9, usdBrlHigh: 5.97 };
const BRAZIL = { locales: ["pt-BR"], timeZone: "America/Sao_Paulo" };

describe("why dollars, if a CDB pays more", () => {
  it("turns a return over some days into a yearly rate", () => {
    expect(annualisedPct(10, 365)).toBeCloseTo(10, 6);
    // Half a year at 5% compounds to 10.25% a year.
    expect(annualisedPct(5, 182.5)).toBeCloseTo(10.25, 6);
    expect(annualisedPct(1, 20)).toBeNull();
    expect(annualisedPct(Number.NaN, 365)).toBeNull();
  });

  const base = { currency: "USD" as const, hints: BRAZIL, reais: REAIS, planReturnPct: 4.083, days: 329, start: "2026-01-14", end: "2026-12-09", target: 1500, phrase: "Lisbon" };

  it("says first that the CDB paid more, with the rate from the CDI the backtest read, then why dollars", () => {
    // By hand: 10.2% over 329 days is 1.102 ^ (365 / 329) - 1 = 11.4% a year. 1500 * 4.90 = 7,350; 1500 * 5.97 = 8,955.
    expect(annualisedPct(10.2, 329)).toBeCloseTo(11.38, 1);
    expect(whyDollarsLines(base)).toEqual({
      summary: "A CDB pays more: about 11.4% a year after tax, in reais. Plunko does not beat it on rate.",
      details: [
        "That CDB rate is 100% of CDI from 14 Jan 2026 to 9 Dec 2026, after income tax. It is a past rate.",
        "From 14 Jan 2026 to 9 Dec 2026 the dollar cost between R$4.90 and R$5.97. So $1,500 cost between R$7,350 and R$8,955.",
        "Saved in dollars, Lisbon stays the same distance away when the dollar jumps.",
        "Buy a little every month.",
      ],
    });
    expect(WHY_DOLLARS_TITLE).toBe("Why dollars, if a CDB pays more?");
    // The rate follows the data it is given.
    expect(whyDollarsLines({ ...base, reais: { ...REAIS, cdbNetReturnPct: 8 } })?.summary).toMatch(/about 8\.9% a year after tax/);
    expect(whyDollarsLines({ ...base, target: null })?.details[1]).toBe("From 14 Jan 2026 to 9 Dec 2026 the dollar cost between R$4.90 and R$5.97.");
  });

  it("makes no claim that a timing rule was tested, and gives no advice on when to buy", () => {
    const why = whyDollarsLines(base);
    const text = [why?.summary ?? "", ...(why?.details ?? [])].join(" ");
    expect(text).not.toMatch(/tested|rules? for picking|none beat|better day|20 years|cheaper next week|wait/i);
    expect(text).not.toMatch(/did not get more expensive/i);
  });

  it("shows only to a saver in Brazil with a dollar goal, and only when the CDB really paid more", () => {
    expect(whyDollarsLines({ ...base, hints: { locales: ["en-US"], timeZone: "America/New_York" } })).toBeNull();
    expect(whyDollarsLines({ ...base, hints: null })).toBeNull();
    expect(whyDollarsLines({ ...base, currency: "BRL" })).toBeNull();
    expect(whyDollarsLines({ ...base, currency: "EUR" })).toBeNull();
    expect(whyDollarsLines({ ...base, reais: null })).toBeNull();
    expect(whyDollarsLines({ ...base, reais: { ...REAIS, cdbNetReturnPct: null } })).toBeNull();
    expect(whyDollarsLines({ ...base, planReturnPct: 12 })).toBeNull();
    expect(whyDollarsLines({ ...base, days: 20 })).toBeNull();
    const screen = read("components/kobby/backtest-card.tsx");
    expect(screen).toMatch(/whyDollarsLines\(\{/);
    expect(screen).toMatch(/reais: query\.data\.reais,/);
    // Banco Central is credited wherever a reais figure shows.
    expect(screen.match(/<DataCredits sources=\{\["bcb"\]\} \/>/g)?.length).toBe(2);
    expect(screen).toMatch(/\{why \? <WhyDollars why=\{why\} \/> : null\}/);
  });
});

describe("Profile and Sign words", () => {
  it("names the three profiles and says what the higher part is for", () => {
    expect(Object.values(PROFILES).map((p) => p.name)).toEqual(["Conservative", "Balanced", "Aggressive"]);
    expect(PROFILES.conservative.line).toBe("All in Steady dollars. It usually comes out the same day.");
    expect(PROFILES.balanced.line).toBe("Half Steady dollars, half Higher yield. That half can wait to come out.");
    expect(PROFILES.aggressive.line).toBe("All in Higher yield. Taking it out can wait in a queue.");
    expect(mixWaitLine("June 2027")).toEqual({
      lead: "The higher part is for money you will not need before June 2027.",
      rest: "A withdrawal from it can wait in a queue until loans are repaid. Plunko cannot tell you how long.",
    });
    expect(mixWaitLine(null).lead).toBe("The higher part is for money you will not need soon.");
    expect(read("app/plan/index.tsx")).toMatch(/explored && holdsHigher\(explored\) \? mixWaitLine\(/);
    expect(read("app/profile/[id].tsx")).toMatch(/holdsHigher\(id\) \? mixWaitLine\(/);
  });

  it("describes the past as past: the higher part has paid more, it is not promised to", () => {
    expect(PART_WHY.higher).toBe("Higher yield: it has paid more, and a withdrawal can wait in a queue until loans are repaid.");
    expect(profileSplit("conservative").why).toBe(PROFILES.conservative.line);
    for (const p of Object.values(PROFILES)) expect(p.line).not.toMatch(/earns more|will earn|you will get/);
    for (const card of HOW_IT_WORKS) expect(card.body).not.toMatch(/earns more|will earn/);
  });

  it("asks the months question in plain words, and no feeling question any more", () => {
    expect(MONTHS_QUESTION).toBe("How many months until your goal?");
    expect(ONBOARDING_COPY.months).toBe(MONTHS_QUESTION);
    expect("q3" in ONBOARDING_COPY).toBe(false);
  });

  it("has the wait accepted on Sign with its tick before anything is prepared", () => {
    expect(QUEUE_ACK_LABEL).toBe("I understand my withdrawal from this vault can wait in a queue.");
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/vaultDepositAsk\(owner, usd, part, VAULT_TOTAL_CEILING_USD, \{ queueAcknowledged: acknowledged \}\)/);
    expect(sign).toMatch(/disabled=\{action\.addMoneyFirst \|\| !owner \|\| prepare\.isPending \|\| usd <= 0 \|\| \(needsAck && !acknowledged\)\}/);
    expect(sign).toMatch(/\{SIGN_COPY\.tickFirst\}/);
    expect(SIGN_LINES.tickFirst).toBe("Tick the box above first. Until you do, nothing is prepared and nothing is sent.");
  });

  it("says Sign's one banner short, and still that nothing was sent", () => {
    const off = signDepositsBanner({ steady: "off", higher: "off" });
    expect(off).toEqual({ state: "off", title: "Steady and higher-yield vault deposits are off right now", body: "Nothing was sent. Keep that money as USDC in your own wallet for now." });
    expect(signDepositsBanner({ steady: "on", higher: "off" })?.title).toBe("Higher-yield vault deposits are off right now");
    expect(signDepositsBanner({ steady: "off", higher: null })?.title).toBe("Steady vault deposits are off right now");
    // The least certain state wins, so the banner never reads calmer than the reads behind it.
    expect(signDepositsBanner({ steady: "off", higher: "unknown" })?.state).toBe("unknown");
    expect(signDepositsBanner({ steady: "checking", higher: "off" })?.state).toBe("checking");
    expect(signDepositsBanner({ steady: "on", higher: "on" })).toBeNull();
    expect(signDepositsBanner({ steady: "on", higher: null })).toBeNull();
  });

  it("keeps every fact of the deposit banners, and adds that the plan is kept", () => {
    expect(DEPOSITS_BANNER.off.title).toBe("Vault deposits are switched off right now");
    expect(DEPOSITS_BANNER.off.body).toBe(
      "Your plan is kept and nothing was sent. Keep the steady part as USDC in your own wallet until deposits are back on. Swaps on this screen are still real and still need your signature.",
    );
    expect(DEPOSITS_BANNER.unknown.title).toBe("Plunko can't confirm vault deposits are on");
    expect(DEPOSITS_BANNER.unknown.body).toBe(
      "Plunko will not guess. If deposits are off, Plunko stops the deposit before your wallet opens, and nothing is sent. Swaps on this screen are still real and still need your signature.",
    );
    for (const state of ["off", "checking", "unknown"] as const) expect(DEPOSITS_BANNER[state].body).toMatch(/real/);
    expect(depositsBanner("off", "higher").body).toMatch(/Keep the higher-yield part as USDC in your own wallet/);
    expect(DEPOSITS_OFF_INLINE).toBe("Deposits are off right now (see the note at the top). Keep this part as USDC in your own wallet.");
    expect(vaultRefusalLine("deposit", VAULT_OFF_REASON)).toBe("Vault deposits are switched off right now. Nothing was sent.");
  });

  it("words the wallet's first appearance on Sign, and leaves every other wallet state alone", () => {
    expect(WALLET_IDLE_AT_SIGN).toEqual({ title: "Now your wallet comes in", body: "Your wallet signs. Plunko never holds your money or your keys." });
    expect(WALLET_STATUS_COPY.idle.title).toBe("No wallet connected");
    // The row reads the same status words through the catalog (en.review.walletRow.status is WALLET_STATUS_COPY).
    expect(read("components/kobby/wallet-status.tsx")).toMatch(/status === "idle" && idleCopy \? idleCopy : W\.status\[status\]/);
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/idleCopy=\{WALLET_IDLE_AT_SIGN\}/);
    expect(sign).toMatch(/adding \? SIGN_COPY\.nextStepToward\(phrase\) : SIGN_COPY\.firstStepToward\(phrase\)/);
  });

  it("uses the goal's own name where the path speaks of it, and a plain label on the button", () => {
    // Device walk: "See my plan for your trip" became "See my plan"; the goal is the header above it.
    expect(read("shared/plan.ts")).toMatch(/label: words\.seePlan, href: PLAN_ROUTES\.plan/);
    expect(PLAN_COPY.home.seePlan).toBe("See my plan");
    expect(read("app/plan/sign.tsx")).toMatch(/adding \? SIGN_COPY\.nextStepToward\(phrase\) : SIGN_COPY\.firstStepToward\(phrase\)/);
    expect(read("app/plan/track.tsx")).toMatch(/dreamLine\(\{ kind: state\.goal, name: state\.goalName,/);
    // Goal tab (Figma 6a, 11 Dec 2026): the card's Plan and Next deposit rows replace the dream line.
    expect(read("app/(tabs)/index.tsx")).not.toMatch(/dreamLine\(/);
  });
});

describe("Me, sign-in and Learn", () => {
  it("shows months kept as a plain fact, and says truly what a rest day covers", () => {
    expect([ME_COPY.monthsKept, ME_COPY.lessonsDone, ME_COPY.restDays]).toEqual(["Months kept", "Lessons done", "Rest days"]);
    expect(ME_COPY.monthsKeptNote).toMatch(/a fact about your plan, not a score/);
    // In code a rest day (freezeTokens) covers one missed day of the lesson streak, so that is what the line says.
    expect(ME_COPY.restDayNote).toBe("A rest day covers one missed day in your lesson streak.");
    expect(lessonStreakLine(1)).toBe("Lesson streak: 1 day.");
    expect(lessonStreakLine(4)).toBe("Lesson streak: 4 days.");
    const me = read("app/(tabs)/me.tsx");
    expect(me).toMatch(/\[ME\.monthsKept, `\$\{state\.depositMonths\.length\}`\]/);
    expect(me).toMatch(/\[ME\.lessonsDone, `\$\{state\.completedLessons\.length\}`\]/);
  });

  it("asks before starting over, and says it moves no money", () => {
    expect(ME_COPY.startOver).toBe("Delete my data and start over");
    expect(ME_COPY.startOverConfirm).toBe("This deletes everything Plunko kept on this phone and your plan saved on Plunko's server, and disconnects your wallet. It moves no money.");
    const me = read("app/(tabs)/me.tsx");
    expect(me.indexOf("setConfirmReset(true)")).toBeGreaterThan(-1);
    expect(me.match(/reset\(\);/g)?.length).toBe(1);
    expect(me.indexOf("reset();")).toBeGreaterThan(me.indexOf("{ME.startOverConfirm}"));
  });

  it("names the goal on sign-in once it has a name", () => {
    expect(loginHeadline("Lisbon")).toBe("Sign in to save for Lisbon");
    expect(loginHeadline(null)).toBe(LOGIN_COPY.headline);
    expect(loginHeadline("  ")).toBe("Sign in to start saving for your goal");
    expect(LOGIN_COPY.preview.line).toBe("Not ready to sign in? Build your whole plan first.");
    expect(LOGIN_COPY.preview.button).toBe("Look around first");
    expect(LOGIN_COPY.email.buyNote).toBe("A code arrives by email. Plunko creates your dollar account for you; only your sign-in opens it.");
    // The value line comes before any way in, and it speaks of dollars, not crypto: the country is
    // not known yet (founder, 12 Dec 2026).
    expect(LOGIN_COPY.lead).toBe("Save in dollars for a date that matters. Your money stays in your name.");
    // Social first, wallets for people who already have one, named so a stranger recognises theirs.
    expect(LOGIN_COPY.social.google).toBe("Continue with Google");
    expect(LOGIN_COPY.social.apple).toBe("Continue with Apple");
    expect(LOGIN_COPY.more.title).toBe("More ways to sign in");
    expect(LOGIN_COPY.more.body).toBe("Already use a Solana wallet such as Phantom, Solflare or the Seeker wallet? Sign in with it here.");
    // The explainer names every way in (the wallet is open on Android since 12 Dec 2026), then talks
    // about the Google or email user's account, not crypto.
    expect(LOGIN_COPY.social.explain).toBe(
      "Sign in with Google, email or a wallet app you already use. With Google or email, Plunko creates your dollar account for you; only your sign-in opens it. You can add money later.",
    );
    expect(LOGIN_COPY.social.explain).not.toMatch(/crypto|solana|coinbase/i);
    for (const line of [LOGIN_COPY.lead, LOGIN_COPY.email.buyNote, LOGIN_COPY.preview.line]) {
      expect(line).not.toMatch(/crypto|solana|wallet|coinbase/i);
    }
    expect(LOGIN_COPY.disclosure).toBe("Plunko suggests; you decide. Signing in never moves money.");
  });

  it("links the saving lessons to the user's own plan", () => {
    expect(lessonStatusLine("what-lending", false, true)).toBe("Up next · how your steady part earns");
    expect(lessonStatusLine("rate-moves", false, false)).toBe("Later · why your plan's rate changes every day");
    expect(lessonStatusLine("rate-risk", false, false)).toBe("Later · why your higher part can make you wait");
    expect(lessonStatusLine("what-lending", true, false)).toBe("Done");
    expect(lessonStatusLine("swap-jar", false, false)).toBe("Later");
    expect(Object.keys(LESSON_DONE_LINE)).toEqual(Object.keys(LESSON_PLAN_NOTE));
    expect(LESSON_DONE_LINE["what-lending"]).toBe("Done. Now you know who pays your steady part.");
    expect(LEARNED_PART).toBe("You learned this part");
    expect(learnedLessonFor("steady", ["what-lending"])).toBe("what-lending");
    expect(learnedLessonFor("steady", [])).toBeNull();
    expect(learnedLessonFor("higher", ["what-lending", "rate-risk"])).toBe("rate-risk");
    expect(learnedLessonFor("keep", ["what-lending"])).toBeNull();
    const save = TRACKS.find((t) => t.id === "save");
    expect(save && trackBlurb(save, "Lisbon")).toBe("How your plan for Lisbon earns, how it can stop, and who can freeze it.");
    expect(save && trackBlurb(save, null)).toBe("Where interest comes from, how it can stop, and who can freeze it.");
    const words = TRACKS.find((t) => t.id === "words");
    expect(words && trackBlurb(words, "Lisbon")).toBe(words?.blurb);
    const learn = read("app/(tabs)/ask.tsx");
    expect(learn).toMatch(/A\.moreToExplore/);
    expect(CATALOGS.en.ask.moreToExplore).toBe("More to explore");
    // The saver's track shows first; the pool and price tracks wait, closed, under Advanced.
    expect(learn).toMatch(/TRACKS\.filter\(\(t\) => SAVER_TRACKS\.includes\(t\.id\)\)\.map\(trackPath\)/);
    expect(learn).toMatch(/A\.advancedTitle/);
    expect(CATALOGS.en.ask.advancedTitle).toBe("Advanced: pools and prices");
    expect(learn).toMatch(/const \[advanced, setAdvanced\] = useState\(false\)/);
    expect(learn).toMatch(/A\.disclosure/);
    expect(CATALOGS.en.ask.disclosure).toBe("Lessons simplify the maths. Past numbers are not a promise.");
  });
});
