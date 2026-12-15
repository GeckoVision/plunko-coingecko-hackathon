import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS, copyFor } from "../shared/i18n/catalog";

import { BANNED_WORDS, checkExplanation, rulesExplanation } from "../server/services/explain";
import { DREAM_COPY, dreamPreview } from "../shared/dream";
import { GOAL_KINDS } from "../shared/goals";
import { MIX_RATES_NOTE, mixWaitLine } from "../shared/mix";
import { BASKET_IDS, BASKETS, basketRateLine } from "../shared/baskets";
import { HOW_IT_WORKS, MONTHS_QUESTION, ONBOARDING_COPY } from "../shared/onboarding";
import { PAST_RATES_LABEL, PROFILE_IDS, PROFILES, aboutRateLine, exampleFor, exampleLine, profileRatePct, profileSplit } from "../shared/profiles";
import { explainRequest, firstStepLine, partRateLine, partVerdict } from "../shared/plan";
import { PLAN_PART_IDS, planPart } from "../shared/best-fit";
import { whyDollarsLines } from "../shared/reais";
import { DETAILS_TITLE, FIRST_LEVEL_MAX_WORDS, PART_CAN_LOSE, PART_CAN_LOSE_SHORT, SUMMARY_MAX_CHARS, SUMMARY_MAX_WORDS, fitsSummary, wordCount } from "../shared/summary";
import { MEMORY_COPY, momentText, receiptsSummary, returnCard, stillThereLine } from "../shared/memory";
import { SIGN_COPY, approvalPreview, balanceLines, signDepositsBanner } from "../shared/sign-preview";
import { COMMITMENT_COPY, COMMITMENT_COPY_PLUNKO } from "../shared/commitment";
import { firstDepositLine, milestoneText } from "../shared/track-copy";
import { SIGN_STOP_LINE, trustBadgeLine } from "../shared/trust-copy";
import { QUEUE_ACCEPT_LABEL, QUEUE_ACCEPT_REASON, type VaultRates } from "../shared/vault";

// Founder feedback, 9 Dec 2026, after seeing Plan on the phone: "really informative, but too much
// text. Summary first, and a button: Details." A card shows one headline, one number and one short
// line; the rest sits behind one Details, closed by default. Some things are never behind it.

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
/** A screen's source with every Details disclosure (and what is inside it) taken out. */
const outsideDetails = (source: string) => source.replace(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g, "");
/** Only what sits inside a Details disclosure. */
const insideDetails = (source: string) => (source.match(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g) ?? []).join("\n");

const RATES: VaultRates = {
  ok: true,
  parts: { steady: { todayPct: 2.8, last90dPct: 4.4 }, higher: { todayPct: 6.8, last90dPct: 6.2 } },
  readAt: "2026-12-09T17:00:00Z",
  stale: false,
  source: "Kamino API",
};
const MONTHLY = exampleFor({ currency: "USD", monthly: 167, months: 9 });
const LUMP = exampleFor({ currency: "USD", monthly: null, months: null });

describe("the summary rule: at most 20 words a line, about three lines at phone width", () => {
  it("counts words the plain way", () => {
    expect(SUMMARY_MAX_WORDS).toBe(20);
    expect(SUMMARY_MAX_CHARS).toBe(130);
    expect(wordCount("Can lose money. See how in Details.")).toBe(7);
    expect(wordCount("  one   two\nthree ")).toBe(3);
    expect(fitsSummary("word ".repeat(21))).toBe(false);
    expect(fitsSummary("x".repeat(131))).toBe(false);
    expect(DETAILS_TITLE).toBe("Details");
  });

  it("holds every summary line a card shows to the rule", () => {
    const why = whyDollarsLines({
      currency: "USD",
      hints: { locales: ["pt-BR"], timeZone: "America/Sao_Paulo" },
      reais: { planReturnPct: 12.4, cdbNetReturnPct: 10.2, cdbTaxRatePct: 20, usdBrlStart: 5.2, usdBrlEnd: 5.6, usdBrlLow: 4.9, usdBrlHigh: 5.97 },
      planReturnPct: 4.083,
      days: 329,
      start: "2026-01-14",
      end: "2026-12-09",
      target: 1500,
      phrase: "a very long goal name of forty characters",
    });
    const milestone = (m: 25 | 50 | 75 | 100) =>
      milestoneText({ milestone: m, phrase: "Lisbon", phraseCap: "Lisbon", saved: 1125, target: 1500, monthsLeft: 9, monthsSaving: 17, holdsHigher: true });
    const lines: string[] = [
      PART_CAN_LOSE,
      PART_CAN_LOSE_SHORT,
      PAST_RATES_LABEL,
      MONTHS_QUESTION,
      ...HOW_IT_WORKS.map((card) => card.line),
      ...PROFILE_IDS.flatMap((id) => [PROFILES[id].line, aboutRateLine(profileRatePct(id, RATES)) ?? "", exampleLine(MONTHLY, profileRatePct(id, RATES), "2027-09") ?? "", exampleLine(LUMP, profileRatePct(id, RATES)) ?? ""]),
      ...BASKET_IDS.flatMap((id) => [basketRateLine(id, RATES), BASKETS[id].out]),
      ...(["off", "checking", "unknown"] as const).flatMap((state) => {
        const banner = signDepositsBanner({ steady: state, higher: state });
        return banner ? [banner.title, banner.body] : [];
      }),
      why?.summary ?? "missing",
      ...GOAL_KINDS.flatMap((k) => [dreamPreview(k.id, new Date(2026, 11, 9), { startValue: 1000, endValue: 1040.83 }).line, dreamPreview(k.id, new Date(2026, 11, 9), { startValue: 1000, endValue: 1040.83 }).sub]),
      DREAM_COPY.contributionsOnlyWhy,
      DREAM_COPY.needAmount,
      DREAM_COPY.needMonth,
      ...PLAN_PART_IDS.map((id) => partVerdict(id).body),
      firstStepLine({ currency: "USD", target: 1500, months: 18 }, 50),
      firstStepLine({ currency: "BRL", target: 9000, months: 18 }, 20),
      trustBadgeLine(0),
      SIGN_STOP_LINE,
      QUEUE_ACCEPT_LABEL,
      QUEUE_ACCEPT_REASON,
      COMMITMENT_COPY.signedMoment,
      COMMITMENT_COPY_PLUNKO.signedMoment,
      firstDepositLine("Lisbon", 50, 1500),
      ...([25, 50, 75, 100] as const).flatMap((m) => [milestone(m)?.line ?? "", milestone(m)?.next ?? ""]),
    ].filter(Boolean);
    expect(lines.length).toBeGreaterThan(50);
    for (const line of lines) {
      expect(wordCount(line), line).toBeLessThanOrEqual(SUMMARY_MAX_WORDS);
      expect(line.length, line).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    }
  });

  it("keeps a profile card's first level to a headline, one number and one line of about 12 words", () => {
    for (const id of PROFILE_IDS) {
      const rate = aboutRateLine(profileRatePct(id, RATES)) ?? "";
      const example = exampleLine(MONTHLY, profileRatePct(id, RATES), "2027-09") ?? "";
      for (const line of [PROFILES[id].line, example]) expect(wordCount(line), line).toBeLessThanOrEqual(FIRST_LEVEL_MAX_WORDS);
      const body = [PROFILES[id].name, rate, example, PART_CAN_LOSE_SHORT].join(" ");
      expect(wordCount(body), body).toBeLessThanOrEqual(SUMMARY_MAX_WORDS);
    }
    // By hand: steady at 4.4% a year; $1,000 for 12 months earns 1000 * 0.044 / 12 * 12 = $44.
    expect(aboutRateLine(profileRatePct("conservative", RATES))).toBe("About 4.4% a year");
    expect(exampleLine(LUMP, profileRatePct("conservative", RATES))).toBe("$1,000 for 12 months → about $1,044");
    // Balanced: (4.4 + 6.2) / 2 = 5.3%. $167 a month for 9 months: 1503 + 167 * 0.053 / 12 * 36 = 1503 + 26.55, so $1,530.
    expect(exampleLine(MONTHLY, profileRatePct("balanced", RATES), "2027-09")).toBe("Your $167/month → about $1,530 by September 2027");
    expect(aboutRateLine(null)).toBeNull();
    expect(exampleLine(MONTHLY, null)).toBeNull();
  });

  it("the longer texts exist, and are longer than a summary: that is why they sit in Details", () => {
    expect(wordCount(MIX_RATES_NOTE)).toBeGreaterThan(SUMMARY_MAX_WORDS);
    for (const card of HOW_IT_WORKS) expect(wordCount(card.body), card.line).toBeLessThanOrEqual(25);
    expect(wordCount(planPart("higher").howLose)).toBeGreaterThan(SUMMARY_MAX_WORDS);
  });
});

describe("Profiles: summary first", () => {
  const plan = read("app/plan/index.tsx");
  const ui = read("components/kobby/profile-ui.tsx");
  const card = ui.slice(ui.indexOf("export function ProfileCard("));

  it("puts the decision first: the suggestion card and its button, then the projection, then the other profiles", () => {
    const at = (piece: string) => plan.indexOf(piece);
    for (const piece of ["<SuggestionCard ", "<Button label={suggestion.button}", "<ProfileChart ", "<ProfileCard", "label={words.suggestion.explore}"]) {
      expect(at(piece), piece).toBeGreaterThan(-1);
    }
    expect(at("<SuggestionCard ")).toBeLessThan(at("<Button label={suggestion.button}"));
    expect(at("<Button label={suggestion.button}")).toBeLessThan(at("<ProfileChart "));
    expect(at("<Button label={suggestion.button}")).toBeLessThan(at("<ProfileCard"));
    expect(at("label={words.suggestion.explore}")).toBeLessThan(at("<ProfileCard"));
  });

  it("keeps the chart behind See the projection, and the other profiles behind Explore, both closed at the start", () => {
    const projection = plan.slice(plan.indexOf("<AdvancedDisclosure title={words.suggestion.projection}>"));
    expect(projection.indexOf("<ProfileChart ")).toBeGreaterThan(-1);
    expect(projection.indexOf("<ProfileChart ")).toBeLessThan(projection.indexOf("</AdvancedDisclosure>"));
    // The disclosure itself opens on a tap only.
    expect(read("components/kobby/trust.tsx")).toMatch(/const \[open, setOpen\] = useState\(false\);/);
    expect(plan).toMatch(/useState\(exploreOpenAtStart\(plan\.profile\.id, plan\.profile\.suggested\)\)/);
    expect(plan.indexOf("{exploring ? (")).toBeLessThan(plan.indexOf("<ProfileCard"));
    // A profile from Explore still passes the higher-yield warning; its button is secondary.
    expect(plan).toMatch(/<Button label=\{exploreButtonLabel\(explored, t\)\} variant="secondary"/);
  });

  it("shows on each card the name, the rate, the example line, the split bar and that it can lose money, with no Details inside", () => {
    for (const piece of [/\{name\}/, /\{rate \?\? "…"\}/, /\{line\}/, /<SplitBar split=\{profileSplit\(id\)\} \/>/, /\{canLose\}/, /\{CHART\.suggestion\}/]) {
      expect(card, String(piece)).toMatch(piece);
    }
    expect(card).not.toMatch(/AdvancedDisclosure|howLose|whoPays|takeOut/);
    // The radio is the card; "What's inside" is its sibling, never a button inside a button.
    expect(card.indexOf("</Pressable>")).toBeLessThan(card.indexOf("{CHART.inside}"));
  });

  it("labels every rate figure as past rates with their read date", () => {
    expect(ui).toMatch(/\{pastRates\}/);
    expect(ui).toMatch(/<DataCredits sources=\{\["kamino"\]\} detail=\{readAt \? CHART\.ratesRead\(readAt\) : null\} \/>/);
    expect(PAST_RATES_LABEL).toBe("Past rates, not a promise");
  });

  it("reads each vault's rate live, the same figures the profiles show, and dates the fixed reading when it must fall back", () => {
    const basket = read("components/kobby/basket-detail.tsx");
    expect(basket).toMatch(/trpc\.kobby\.vaultRates\.useQuery\(undefined, \{ staleTime: 10 \* 60_000, retry: 1 \}\)/);
    expect(basket).toMatch(/partRateLine\(id, rates\.isError \? null : rates\.data, t\)/);
    expect(basket).not.toMatch(/Rate: \{part\.rate\}/);
    expect(plan).toMatch(/trpc\.kobby\.vaultRates\.useQuery\(undefined, \{ staleTime: 10 \* 60_000, retry: 1 \}\)/);
    const live = partRateLine("steady", RATES);
    expect(live).toEqual({
      text: "About 4.4% a year over the last 90 days.",
      today: "Today: 2.8%. It changes every day; past rates are not a promise.",
      live: true,
      source: { ...planPart("steady").source, at: "2026-12-09T17:00:00Z" },
    });
    expect(partRateLine("higher", RATES).text).toBe("About 6.2% a year over the last 90 days.");
    expect(partRateLine("higher", RATES).today).toBe("Today: 6.8%. It changes every day; past rates are not a promise.");
    // Today's rate is never in parentheses beside the headline, live or fixed.
    for (const id of ["steady", "higher"] as const) {
      for (const r of [RATES, null]) expect(partRateLine(id, r).text, id).not.toMatch(/\(\d+(\.\d+)?% today\)|today/i);
    }
    expect(read("components/kobby/basket-detail.tsx")).toMatch(/\{rate\.today && !rates\.isPending \? <Text[^>]*>\{rate\.today\}<\/Text> : null\}/);
    expect(profileRatePct("conservative", RATES)).toBeCloseTo(4.4, 6);
    for (const missing of [null, undefined, { ok: false as const, reason: "Kamino did not answer." }]) {
      const fixed = partRateLine("steady", missing);
      expect(fixed.live).toBe(false);
      expect(fixed.text).toMatch(/^About 4\.1% a year over the last 12 months/);
      expect(fixed.text).toMatch(/A fixed reading from 9 Dec 2026: the live rate could not be read\.$/);
      expect(fixed.source).toEqual(planPart("steady").source);
    }
    expect(partRateLine("keep", RATES)).toMatchObject({ text: "0%.", live: false });
    expect(partRateLine("jitosol", RATES).live).toBe(false);
  });

  it("has no stray separator dots: none leading a wrapped title, a bullet or the credit's footer", () => {
    expect(plan).not.toMatch(/· \{line\}/);
    expect(plan).not.toMatch(/\.join\(" · "\)/);
    const credits = read("components/kobby/trust.tsx");
    expect(credits).not.toMatch(/` · \$\{detail\}`/);
    expect(credits).toMatch(/w-full pl-5 text-\[12px\] leading-5 text-muted">\{detail\.charAt\(0\)\.toUpperCase\(\) \+ detail\.slice\(1\)\}/);
  });

  it("gives the CDB card the same shape: the rate, one line, the button, then Details", () => {
    const cdb = plan.slice(plan.indexOf("function CdbCard("), plan.indexOf("export default function ProfileScreen"));
    expect(outsideDetails(cdb)).toMatch(/<Button label=\{words\.cdbDollarAnyway\}/);
    expect(outsideDetails(cdb)).not.toMatch(/why\.map|howLose/);
    expect(insideDetails(cdb)).toMatch(/why\.map/);
  });
});

describe("the profile detail: summary first", () => {
  const detail = read("app/profile/[id].tsx");

  it("keeps the rate, the example, the queue line, the past-days chart and the baskets in sight", () => {
    const visible = outsideDetails(detail);
    for (const piece of [/aboutRateLine\(pct, t\)/, /\{line\}/, /\{wait\.lead\} /, /\{wait\.rest\}/, /<ProfileBacktest /, /<Eyebrow>\{D\.inside\}<\/Eyebrow>/, /basketHref\(p\.id\)/]) {
      expect(visible, String(piece)).toMatch(piece);
    }
  });

  it("puts how it can lose and how fast it comes out behind Details", () => {
    const hidden = insideDetails(detail);
    expect(hidden).toMatch(/<PartDetails /);
    expect(hidden).toMatch(/<PartCheck /);
    expect(outsideDetails(detail)).not.toMatch(/<PartDetails |<PartCheck /);
    expect(mixWaitLine(null).rest).toMatch(/can wait in a queue/);
  });
});

describe("never behind Details", () => {
  it("Sign: the queue warning and its tick, the banners, refusals, the reviews, the wallet and the signer line", () => {
    const sign = read("app/plan/sign.tsx");
    const visible = outsideDetails(sign);
    for (const piece of [
      /\{t\.copy\.sign\.queueTitle\}/,
      /\{queueWarningLine\(reading, t\)\}/,
      /accessibilityRole="checkbox"/,
      /accessibilityLabel=\{t\.copy\.review\.vaultScreen\.queueAckLabel\}/,
      /\{SIGN_COPY\.tickFirst\}/,
      /<DepositsBanner\n\s*banner=\{banner\}/,
      /<QueueTick\n/,
      /\{t\.copy\.review\.vaultScreen\.depositsOffInline\}/,
      /S\.stopped\(vaultRefusalLine\("deposit", prepared\.reason, t\)\)/,
      /S\.stopped\(nothingSentLine\(prepared\.reason\)\)/,
      /<VaultReview/,
      /<TradeReview /,
      /<WalletStatusRow /,
      /<SignerLine feeBps=\{PLUNKO_FEE_BPS\} \/>/,
      /\{t\.copy\.planCard\.signStop\}/,
      /\{usdText\(current\.usd\)\}/,
      /\{S\.deposit\(formatLocal\(usd, "USD", t\.locale, \{ decimals: 2 \}\), vault\.name\)\}/,
    ]) {
      expect(visible, String(piece)).toMatch(piece);
      expect(insideDetails(sign), String(piece)).not.toMatch(piece);
    }
  });

  it("the reviews before signing: the amount and destination rows, and the refusal reason, are not in a disclosure", () => {
    const vault = read("components/kobby/vault-review.tsx");
    expect(outsideDetails(vault)).toMatch(/vaultReviewRows\(request, prepared, sharesExpected, t\)\.map\(/);
    expect(vault).not.toMatch(/<AdvancedDisclosure/);
    const trade = read("components/kobby/trade-review.tsx");
    expect(outsideDetails(trade)).toMatch(/<Row key=\{row\.label\} label=\{row\.label\} value=\{row\.value\} \/>/);
    expect(outsideDetails(trade)).toMatch(/<SignerLine feeBps=\{PLUNKO_FEE_BPS\} \/>/);
  });

  it("a basket's check (once the Check screen): the queue sentence, the verdict and the loss line", () => {
    const check = read("components/kobby/basket-detail.tsx");
    const part = check.slice(check.indexOf("export function PartCheck("));
    const visible = outsideDetails(part);
    for (const piece of [
      /\{V\.queueWarning\}/,
      /\{lose\.question\} \{lose\.answer\}\./,
      /<VerdictBanner verdict=\{partVerdict\(id, t\)\} \/>/,
    ]) {
      expect(visible, String(piece)).toMatch(piece);
    }
    expect(copyFor("en").partView.queueWarning).toBe("Before you sign this part, Plunko asks you to confirm that a withdrawal can wait in a queue.");
    // How it can lose, the figure and who pays are one tap away, in one Details per part.
    expect(part.match(/<AdvancedDisclosure /g)?.length).toBe(1);
    expect(insideDetails(part)).toMatch(/\{lose\.detail\}/);
    expect(insideDetails(part)).toMatch(/\{instant\.line\}/);
  });

  it("Track: the withdrawal's queue warning, refusals and review", () => {
    const track = read("app/plan/track.tsx");
    const visible = outsideDetails(track);
    for (const piece of [/queueWarningLine\(/, /vaultRefusalLine\("withdraw", prepared\.reason\)/, /<VaultReview/, /<GoalBar /, /missedText\.line/]) {
      expect(visible, String(piece)).toMatch(piece);
      expect(insideDetails(track), String(piece)).not.toMatch(piece);
    }
  });

  it("the past-days chart (once the Backtest screen): the result, its number and the credit; the why-dollars line", () => {
    const backtest = read("components/kobby/backtest-card.tsx");
    const visible = outsideDetails(backtest);
    expect(visible).toMatch(/\{m\(result\.endValue\)\}/);
    expect(visible).toMatch(/<BacktestCredits sources=\{backtestCredits\(result\)\} \/>/);
    expect(visible).toMatch(/\{why\.summary\}/);
    expect(visible).toMatch(/B\.overDays\(/);
    expect(CATALOGS.en.backtest.overDays("+4.20%", 365)).toMatch(/Past days, not a promise\./);
    expect(insideDetails(backtest)).toMatch(/B\.worst\(/);
    expect(insideDetails(backtest)).toMatch(/reaisLines\(result\.reais\)/);
    expect(insideDetails(backtest)).toMatch(/why\.details\.map/);
  });
});

describe("nobody rated any part: no 'low risk' from the explainer or in the app", () => {
  const split = profileSplit("balanced");
  const input = explainRequest(split, { currency: "USD", months: 12, feeling: "curious" }, null) as Parameters<typeof checkExplanation>[1];

  it("rejects an AI text that says a part is rated low risk, in any form", () => {
    for (const bad of [
      "The steady part is rated low risk and fits a short goal. You choose; your own wallet signs.",
      "Steady dollars is a low-risk part. You choose; your own wallet signs.",
      "This is low risk. You choose; your own wallet signs.",
      "Steady dollars is the lowest risk part here. You choose; your own wallet signs.",
      "Higher yield is rated medium. You choose; your own wallet signs.",
    ]) {
      expect(BANNED_WORDS.test(bad), bad).toBe(true);
      expect(checkExplanation(bad, input), bad).toBe("banned-word");
    }
    // Saying how a part can lose, or that one part is the riskiest, is still allowed.
    expect(BANNED_WORDS.test("Steady dollars can lose money if loans are left unpaid.")).toBe(false);
    expect(BANNED_WORDS.test("The riskiest part is Higher yield.")).toBe(false);
    expect(BANNED_WORDS.test("Lower your monthly step and the date moves.")).toBe(false);
  });

  it("the rules text that stands in never says it either, and the model is told not to", () => {
    expect(BANNED_WORDS.test(rulesExplanation(input))).toBe(false);
    expect(read("server/services/explain.ts")).toMatch(/Never write "low risk", "low-risk" or "rated": nobody rated these parts\./);
  });
});

describe("the landed moment, the receipts and the return card: summary first", () => {
  it("holds each card's visible lines to the rule", () => {
    const moment = momentText({ kind: "deposit", part: "higher", usd: 49.99, trial: false, saved: 12_345.67, target: 150_000, pct: 8, phrase: "a very long goal name of forty characters" });
    const lastReading = { savedUsd: 12_345.67, vaultUsd: 12_000, tokensPerShare: "1.04", outNowUsd: 345.67, day: "2026-12-16", since: { savedUsd: 12_300.01, day: "2026-12-09" } };
    const card = (today: string, monthKept: boolean) =>
      returnCard({ today, firstDepositDay: "2026-11-09", receipts: [], lastReading, currency: "USD", monthly: 1234, monthKept, monthName: "September" });
    const lines = [
      moment.line,
      moment.saved ?? "",
      momentText({ kind: "deposit", part: "steady", usd: 1, trial: true, saved: null, target: null, pct: null, phrase: "Lisbon" }).line,
      momentText({ kind: "withdraw", part: "steady", usd: 1, trial: true, saved: null, target: null, pct: null, phrase: "Lisbon" }).line,
      receiptsSummary(Array.from({ length: 200 }, () => ({ kind: "deposit" as const, part: "steady" as const, usd: 1, at: "2026-12-09T15:00:00.000Z", signature: "A".repeat(88) }))),
      stillThereLine(lastReading),
      card("2026-11-12", true)?.line ?? "",
      card("2026-11-12", true)?.sub ?? "",
      card("2026-12-16", true)?.line ?? "",
      card("2026-12-16", true)?.sub ?? "",
      card("2026-12-16", false)?.sub ?? "",
      MEMORY_COPY.takeTrialOutLine,
      MEMORY_COPY.receiptsEmpty,
    ];
    expect(lines.every(Boolean)).toBe(true);
    for (const line of lines) expect(fitsSummary(line), line).toBe(true);
  });

  it("gives the moment card and the receipts card one Details each, with the transaction link outside it", () => {
    const moment = read("components/kobby/moment-card.tsx");
    expect(moment.match(/<AdvancedDisclosure /g)?.length).toBe(1);
    expect(outsideDetails(moment)).toMatch(/\{line \?\? text\.line\}/);
    expect(outsideDetails(moment)).toMatch(/MEMORY_COPY\.viewTransaction/);
    expect(insideDetails(moment)).toMatch(/MEMORY_COPY\.momentDetails/);
    const receipts = read("components/kobby/receipts-card.tsx");
    expect(receipts.match(/<AdvancedDisclosure /g)?.length).toBe(1);
    expect(outsideDetails(receipts)).toMatch(/receiptsSummary\(receipts, t\)/);
    expect(insideDetails(receipts)).toMatch(/receiptLine\(/);
  });
});

describe("Sign's lighter cards: summary first, and the approvals never behind Details", () => {
  it("holds the preview's headline and each approval line to the rule", () => {
    const preview = approvalPreview({
      promise: "sign",
      phrase: "a very long goal name of forty characters",
      steps: [{ id: "steady", usd: 25 }, { id: "higher", usd: 24.99 }, { id: "jitosol", usd: 0.01 }, { id: "keep", usd: 10 }],
      wallet: "7xKpQm3fVhT9aB2cD4eF6gH8jK1mN5pR7sT9uV3wX3fQa",
    });
    const balances = balanceLines({ usdcAtomic: 12_345_678n, lamports: 1_234_567n, needUsd: 50, needSol: 0.006433 });
    const lines = [preview.headline, ...preview.items.map((item) => item.line), ...preview.notes, balances.holds, ...balances.short, SIGN_COPY.promiseLead, SIGN_COPY.promiseSub, SIGN_COPY.promiseNeedsGoal, SIGN_COPY.trialSub, SIGN_COPY.balancesFailed, SIGN_COPY.balancesEnough];
    expect(preview.items).toHaveLength(4);
    expect(balances.short).toHaveLength(2);
    for (const line of lines) expect(fitsSummary(line), line).toBe(true);
    // What the list cannot show is longer, which is why it sits in Details.
    expect(preview.details.some((line) => wordCount(line) > SUMMARY_MAX_WORDS)).toBe(true);
  });

  it("keeps the approvals, the balances and the $1 choice outside any disclosure", () => {
    const cards = read("components/kobby/sign-cards.tsx");
    const visible = outsideDetails(cards);
    for (const piece of [/\{preview\.headline\}/, /\{item\.line\}/, /\{note\}/, /\{lines\.holds\}/, /lines\.short\.map/, /SIGN_COPY\.trialTitle/]) {
      expect(visible, String(piece)).toMatch(piece);
      expect(insideDetails(cards), String(piece)).not.toMatch(piece);
    }
    expect(cards.match(/<AdvancedDisclosure /g)?.length).toBe(1);
    expect(insideDetails(cards)).toMatch(/preview\.details\.map/);
    const sign = read("app/plan/sign.tsx");
    for (const piece of [/<ApprovalPreviewCard /, /<WalletBalances /, /<FirstStepChoice/, /<GoalCommitment/, /<MomentCard /]) {
      expect(outsideDetails(sign), String(piece)).toMatch(piece);
      expect(insideDetails(sign), String(piece)).not.toMatch(piece);
    }
  });
});
