import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { planPart } from "../shared/best-fit";
import {
  SUGGESTION_COPY,
  exploreButtonLabel,
  exploreOpenAtStart,
  exploreProfiles,
  exploreSelection,
  profileTodayPct,
  suggestionCard,
  todayRateLine,
} from "../shared/plan-suggestion";
import { exampleFor, suggestedProfile } from "../shared/profiles";
import type { VaultRates } from "../shared/vault";

// UX review, 11 Dec 2026: the plan screen leads with one decision. Plunko's suggestion, in plain
// words, its past 90-day rate, today's rate as a second line, what the user's own example reaches
// by the goal date, and the one primary button. The chart and the higher-return profiles wait behind
// a tap each.
const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

const RATES: VaultRates = {
  ok: true,
  parts: { steady: { todayPct: 11.9, last90dPct: 4.5 }, higher: { todayPct: 6.8, last90dPct: 6.2 } },
  readAt: "2026-12-11T12:00:00Z",
  stale: false,
  source: "Kamino API",
};
const MONTHLY = exampleFor({ currency: "USD", monthly: 200, months: 3 });

describe("the suggestion card's numbers", () => {
  it("leads with the 90-day rate, and puts today's rate on its own line, never in parentheses", () => {
    const card = suggestionCard({ profile: "conservative", rates: RATES, example: MONTHLY, goalBy: "2027-03" });
    expect(card.rate).toBe("About 4.5% a year over the last 90 days");
    expect(card.today).toBe("Today: 11.9%. It changes every day; past rates are not a promise.");
    expect(card.rate).not.toMatch(/today|\(/i);
  });

  it("says what the user's own example reaches by the goal date at that rate", () => {
    const card = suggestionCard({ profile: "conservative", rates: RATES, example: MONTHLY, goalBy: "2027-03" });
    // $200 a month for 3 months at 4.5%: 600 + 200 * 0.00375 * 3 * 2 / 2 = 602.25, shown as $602.
    expect(card.atGoal).toBe("Your $200/month → about $602 by March 2027");
    expect(card.button).toBe("Choose Steady dollars");
    expect(card.name).toBe("Steady dollars");
  });

  it("shows no number before Kamino answers", () => {
    for (const rates of [null, undefined, { ok: false as const, reason: "Kamino did not answer." }]) {
      const card = suggestionCard({ profile: "conservative", rates, example: MONTHLY, goalBy: "2027-03" });
      expect(card.rate).toBeNull();
      expect(card.today).toBeNull();
      expect(card.atGoal).toBeNull();
    }
    expect(todayRateLine(Number.NaN)).toBeNull();
  });

  it("weights today's rate by the profile's split, like the 90-day figure", () => {
    expect(profileTodayPct("conservative", RATES)).toBeCloseTo(11.9, 6);
    expect(profileTodayPct("balanced", RATES)).toBeCloseTo(9.35, 6);
    expect(profileTodayPct("aggressive", RATES)).toBeCloseTo(6.8, 6);
    expect(profileTodayPct("conservative", null)).toBeNull();
  });
});

describe("the suggestion card's words", () => {
  it("names the plan in one plain sentence, with the out and lose lines", () => {
    expect(SUGGESTION_COPY).toMatchObject({
      eyebrow: "Plunko's suggestion",
      what: "Steady dollars: a conservative dollar lending fund, managed by Steakhouse on Kamino.",
      out: "Usually out the same day",
      lose: "Can lose money",
      explore: "Explore a higher return",
      projection: "See the projection",
    });
    for (const line of Object.values(SUGGESTION_COPY)) expect(line, line).not.toMatch(/!|\bsafe\b|guarantee|risk[- ]free/i);
  });

  it("keeps the vault's own name and the honesty lines in Details, not the headline", () => {
    const card = read("components/kobby/suggestion-card.tsx");
    const details = card.slice(card.indexOf("<AdvancedDisclosure title={t.copy.onboarding.details}>"));
    const headline = card.slice(0, card.indexOf("<AdvancedDisclosure title={t.copy.onboarding.details}>"));
    expect(details).toMatch(/\{extra\.partTitle\.steady\}/);
    expect(headline).not.toMatch(/partTitle|Kamino\)/);
    expect(headline).toMatch(/\{card\.name\}/);
    expect(headline).toMatch(/\{extra\.pastRates\}/);
    // The manager keeps 5%, and 617 days without a withdrawal queue: both still said, in Details.
    expect(details).toMatch(/a=\{extra\.steady\.whoPays\}/);
    expect(details).toMatch(/a=\{extra\.steady\.takeOut\}/);
    expect(details).toMatch(/a=\{extra\.steady\.howLose\}/);
    expect(planPart("steady").whoPays).toMatch(/keeps 5% of the earnings/);
    expect(planPart("steady").takeOut).toMatch(/617 days/);
    // The card shows the rate headline first, then today's line under it.
    expect(headline.indexOf("{card.rate")).toBeLessThan(headline.indexOf("{card.today}"));
    // The primary button is the screen's, passed in; the card has none of its own.
    expect(card).not.toMatch(/<Button /);
    expect(headline).toMatch(/\{children\}/);
  });
});

describe("Explore a higher return", () => {
  it("lists every profile but the suggestion", () => {
    expect(suggestedProfile(12)).toBe("conservative");
    expect(exploreProfiles("conservative")).toEqual(["balanced", "aggressive"]);
  });

  it("starts closed for a saver on the suggestion, open for one who chose a higher profile", () => {
    expect(exploreOpenAtStart("conservative", "conservative")).toBe(false);
    expect(exploreOpenAtStart("balanced", "conservative")).toBe(true);
  });

  it("picks nothing until a card is tapped, unless a higher profile is already in force", () => {
    expect(exploreSelection(null, "conservative")).toBeNull();
    expect(exploreSelection(null, "aggressive")).toBe("aggressive");
    expect(exploreSelection("balanced", "aggressive")).toBe("balanced");
    expect(exploreButtonLabel(null)).toBe("Pick one above");
    expect(exploreButtonLabel("balanced")).toBe("Choose Balanced");
  });
});

describe("the plan screen source order", () => {
  const plan = read("app/plan/index.tsx");
  const screen = plan.slice(plan.indexOf("export default function ProfileScreen"));
  const at = (piece: string) => screen.indexOf(piece);

  it("puts the recommendation card and its button before the chart and before the other profiles", () => {
    expect(at("<SuggestionCard ")).toBeGreaterThan(-1);
    expect(at("<Button label={suggestion.button}")).toBeGreaterThan(at("<SuggestionCard "));
    expect(at("<Button label={suggestion.button}")).toBeLessThan(at("</SuggestionCard>"));
    expect(at("</SuggestionCard>")).toBeLessThan(at("<ProfileChart "));
    expect(at("</SuggestionCard>")).toBeLessThan(at("exploreProfiles("));
    expect(at("</SuggestionCard>")).toBeLessThan(at("<ProfileCard"));
  });

  it("uses the new heading and no metaphor", () => {
    expect(plan).toMatch(/\{words\.profiles\.heading\}/);
    expect(plan).not.toMatch(/How should it wait/);
  });
});
