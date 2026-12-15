// The 3-step journey (founder, 9 Dec 2026 evening): Quickstart -> Profile -> Sign, the Baskets tab,
// the three-line chart with its projection, the months question, and the rules that must not move:
// the queue tick before anything is prepared, one primary button per screen, and short first-level
// cards. Migration of old state is in tests/mix.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS, copyFor } from "../shared/i18n/catalog";

import { BASKET_IDS, BASKETS, basketRateLine, basketRatePct, visibleBaskets } from "../shared/baskets";
import { cdbNetPct } from "../shared/best-fit";
import { chartGeometry, gradientId } from "../shared/chart";
import { lumpSeries, projectSeries, projectedInterest } from "../shared/dream";
import { HOW_IT_WORKS, MONTH_CHIPS, MONTHS_QUESTION, WHEN_CHOICES } from "../shared/onboarding";
import { PATH_STAGES, pathStepLabel, planLead } from "../shared/plan";
import {
  EXAMPLE_LUMP_USD,
  EXAMPLE_MONTHS,
  PROFILE_IDS,
  PROFILES,
  exampleFor,
  exampleGain,
  exampleLine,
  holdsHigher,
  lumpInterest,
  profileSplit,
  suggestedProfile,
} from "../shared/profiles";
import { FIRST_LEVEL_MAX_WORDS, wordCount } from "../shared/summary";
import type { VaultRates } from "../shared/vault";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const RATES: VaultRates = {
  ok: true,
  parts: { steady: { todayPct: 2.8, last90dPct: 4.4 }, higher: { todayPct: 6.8, last90dPct: 6.2 } },
  readAt: "2026-12-09T17:00:00Z",
  stale: false,
  source: "Kamino API",
};

describe("profile mapping and Plunko's suggestion", () => {
  it("maps each profile to its split, and none holds JitoSOL", () => {
    expect(profileSplit("conservative").parts).toEqual([{ id: "steady", pct: 100 }]);
    expect(profileSplit("balanced").parts).toEqual([{ id: "steady", pct: 50 }, { id: "higher", pct: 50 }]);
    expect(profileSplit("aggressive").parts).toEqual([{ id: "higher", pct: 100 }]);
    for (const id of PROFILE_IDS) expect(profileSplit(id).parts.some((p) => p.id === "jitosol"), id).toBe(false);
  });

  it("suggests Conservative for every goal, so the money is ready on the date", () => {
    expect([null, 0, 5, 6, 12, 240].map(suggestedProfile)).toEqual(["conservative", "conservative", "conservative", "conservative", "conservative", "conservative"]);
  });

  it("marks the suggestion on the cards and the detail as Plunko's suggestion", () => {
    expect(read("components/kobby/profile-ui.tsx")).toMatch(/\{suggested \? \(\s*<TonePill tone="info" compact>\s*\{CHART\.suggestion\}\s*<\/TonePill>\s*\) : null\}/);
    expect(read("app/profile/[id].tsx")).toMatch(/chosen\.suggested === id \? <TonePill tone="info" compact>\{t\.copy\.plan\.suggestion\.eyebrow\}<\/TonePill> : null/);
    expect(copyFor("en").plan.suggestion.eyebrow).toBe("Plunko's suggestion");
    // The plan screen leads with the suggestion's own card; the explored cards are never the suggestion.
    const plan = read("app/plan/index.tsx");
    expect(plan).toMatch(/suggestionCard\(\{ profile: plan\.profile\.suggested,/);
    expect(plan).toMatch(/<Button label=\{suggestion\.button\} onPress=\{\(\) => choose\(plan\.profile\.suggested\)\} \/>/);
    expect(plan).toMatch(/suggested=\{false\}/);
    expect(read("components/kobby/suggestion-card.tsx")).toMatch(/<Eyebrow>\{words\.eyebrow\}<\/Eyebrow>/);
  });

  it("counts three steps", () => {
    expect(PATH_STAGES).toEqual(["Goal", "Plan", "Sign"]);
    expect(PATH_STAGES.map((stage) => pathStepLabel(stage))).toEqual(["Step 1 of 3 · Goal", "Step 2 of 3 · Plan", "Step 3 of 3 · Sign"]);
  });
});

describe("the projection behind the chart (hand-computed)", () => {
  it("adds a deposit at each month's end, each earning rate / 12 for every whole month after it", () => {
    // $100 a month at 12% a year (1% a month): month 1 = 100; month 2 = 200 + 1 = 201; month 3 = 300 + 1 + 2 = 303.
    expect(projectSeries(100, 3, 12)).toEqual([0, 100, 201, 303]);
    // The last value's interest is projectedInterest exactly: 100 * 0.01 * 3 * 2 / 2 = 3.
    expect(projectSeries(100, 3, 12)[3] - 300).toBeCloseTo(projectedInterest(100, 3, 12) ?? 0, 10);
    const series = projectSeries(167, 18, 4.4);
    expect(series).toHaveLength(19);
    expect(series[18] - 167 * 18).toBeCloseTo(projectedInterest(167, 18, 4.4) ?? 0, 1);
  });

  it("holds a sum put in once at simple interest: $1,000 for 12 months at 4.4% is $1,044", () => {
    expect(lumpSeries(1000, 12, 4.4)[0]).toBe(1000);
    expect(lumpSeries(1000, 12, 4.4)[12]).toBe(1044);
    expect(lumpInterest(1000, 12, 4.4)).toBeCloseTo(44, 10);
  });

  it("draws nothing it cannot work out", () => {
    for (const bad of [projectSeries(0, 12, 4), projectSeries(100, 0, 4), projectSeries(100, 12, Number.NaN), lumpSeries(-1, 12, 4)]) expect(bad).toEqual([]);
  });

  it("gives every screen an example: the user's own month and months in dollars, else $1,000 for 12 months", () => {
    expect(exampleFor({ currency: "USD", monthly: 167, months: 9 })).toEqual({ kind: "monthly", monthly: 167, months: 9 });
    for (const input of [
      { currency: "USD", monthly: null, months: 9 },
      { currency: "USD", monthly: 167, months: null },
      { currency: "BRL", monthly: 900, months: 9 },
    ]) {
      expect(exampleFor(input)).toEqual({ kind: "lump", amount: EXAMPLE_LUMP_USD, months: EXAMPLE_MONTHS });
    }
    expect(exampleLine(exampleFor({ currency: "USD", monthly: null, months: null }), 4.4)).toBe("$1,000 for 12 months → about $1,044");
    expect(exampleGain({ kind: "lump", amount: 1000, months: 12 }, 4.4)).toBeCloseTo(44, 10);
    // The Goal tab dropped its example line on 11 Dec 2026 (Figma 6a); its card shows the plan's rate instead.
    for (const file of ["app/plan/index.tsx", "app/profile/[id].tsx"]) expect(read(file), file).toMatch(/exampleFor\(\{ currency: state\.currency/);
    expect(read("app/basket/[id].tsx")).toMatch(/P\.example\(usd\(EXAMPLE_LUMP_USD\), EXAMPLE_MONTHS, usd\(gain\)\)/);
    expect(CATALOGS.en.baskets.page.example("$1,000", 12, "$44")).toMatch(/at this rate ≈ \+\$44/);
    expect(read("app/onboarding.tsx")).toMatch(/interestLine\(\{/);
  });
});

describe("the chart takes n series", () => {
  it("puts every series on one scale, each with its own path", () => {
    const geometry = chartGeometry(
      [
        { id: "a", values: [0, 50, 100] },
        { id: "b", values: [0, 25, 50] },
        { id: "c", values: [10, 10, 10] },
      ],
      320,
      100,
      10,
    );
    expect(geometry.min).toBe(0);
    expect(geometry.max).toBe(100);
    expect(geometry.lines.map((l) => l.id)).toEqual(["a", "b", "c"]);
    // The highest value sits at the top padding, the lowest at the bottom, for every line.
    expect(geometry.lines[0].points[2]).toEqual({ x: 310, y: 10 });
    expect(geometry.lines[1].points[2]).toEqual({ x: 310, y: 50 });
    expect(geometry.lines[0].points[0]).toEqual({ x: 10, y: 90 });
    expect(geometry.lines[2].d).toBe("M10,82 L160,82 L310,82");
    // A one-point series is drawn as a flat line; an empty or broken one is left out.
    expect(chartGeometry([{ id: "one", values: [5] }, { id: "empty", values: [] }, { id: "nan", values: [1, Number.NaN] }], 320, 100, 10).lines.map((l) => l.id)).toEqual(["one"]);
  });

  it("gives each chart its own gradient id, so two charts on one screen never share a fill", () => {
    expect(gradientId(":r1:", "plan")).toBe("fill-r1-plan");
    expect(gradientId(":r2:", "plan")).not.toBe(gradientId(":r1:", "plan"));
    const chart = read("components/kobby/price-chart.tsx");
    expect(chart).toMatch(/const chartId = useId\(\);/);
    expect(chart).toMatch(/id=\{gradientId\(chartId, filled\.id\)\}/);
    expect(chart).not.toMatch(/id="kobbyFill"/);
    expect(chart).not.toMatch(/\bcompare\b/);
  });

  it("draws one line per profile on the profile chart, and two on the past-days chart", () => {
    const ui = read("components/kobby/profile-ui.tsx");
    // One interest line per profile (10 Dec 2026): the math lives in shared/profile-chart.ts.
    expect(read("shared/profile-chart.ts")).toMatch(/PROFILE_IDS\.flatMap\(\(id\) => \{/);
    expect(ui).toMatch(/interestLines\(example, rates, usdcUsd, t\)/);
    expect(ui).toMatch(/<PriceChart height=\{170\} series=\{series\}/);
    const card = read("components/kobby/backtest-card.tsx");
    expect(card).toMatch(/\{ id: "plan", values: result\.path\.map/);
    expect(card).toMatch(/\{ id: "compare", values: comparison\.values/);
  });
});

describe("the months question", () => {
  it("asks the same words with chips 3, 6, 12, 24 and Other", () => {
    expect(MONTHS_QUESTION).toBe("How many months until your goal?");
    expect([...MONTH_CHIPS]).toEqual([3, 6, 12, 24]);
    expect(WHEN_CHOICES.map((w) => w.label)).toEqual(["3", "6", "12", "24", "Other"]);
    const question = read("components/kobby/months-question.tsx");
    expect(question).toMatch(/MONTH_CHIPS\.map\(\(m\) => \(/);
    expect(question).toMatch(/<Chip label=\{ONBOARDING_COPY\.whenOther\}/);
    expect(question).toMatch(/\{MONTHS_QUESTION\}/);
  });

  it("is shown wherever months are needed and the goal has no date", () => {
    for (const file of ["app/plan/index.tsx", "app/profile/[id].tsx", "app/(tabs)/index.tsx"]) {
      expect(read(file), file).toMatch(/state\.goalBy === null \? <MonthsQuestion card months=\{null\} onMonths=\{\(m\) => update\(\{ goalBy: addMonths\(new Date\(\), m\) \}\)\} \/> : null/);
    }
    expect(read("app/onboarding.tsx")).toMatch(/<MonthsQuestion\n/);
  });
});

describe("the queue tick whenever the profile holds the higher-yield vault", () => {
  it("is asked for every profile with a higher part, and only those", () => {
    for (const id of PROFILE_IDS) {
      const hasHigher = planLead({ currency: "USD", months: 12 }, id).split.parts.some((p) => p.id === "higher");
      expect(hasHigher, id).toBe(PROFILES[id].higherPct > 0);
      expect(holdsHigher(id), id).toBe(hasHigher);
    }
  });

  it("sits on Sign before anything is prepared, and locks every step until it is ticked", () => {
    const sign = read("app/plan/sign.tsx");
    const screen = sign.slice(sign.indexOf("export default function SignScreen"));
    expect(screen).toMatch(/const hasHigher = plan\.split\.parts\.some\(\(p\) => p\.id === "higher"\);/);
    expect(screen).toMatch(/\{hasHigher \? \(\n\s*<QueueTick/);
    expect(screen).toMatch(/const queueLocked = hasHigher && !acknowledged;/);
    // Locked: the step card (every Prepare and every quote) is not rendered at all.
    expect(screen).toMatch(/\{current && queueLocked \? \(\n\s*<Text[^>]*>\n\s*\{SIGN_COPY\.tickFirst\}/);
    expect(screen.indexOf("<QueueTick")).toBeLessThan(screen.indexOf("<Card key={`${current.id}"));
    // The deposit itself still refuses without it, and passes the yes to the server.
    expect(sign).toMatch(/vaultDepositAsk\(owner, usd, part, VAULT_TOTAL_CEILING_USD, \{ queueAcknowledged: acknowledged \}\)/);
    expect(sign).toMatch(/disabled=\{action\.addMoneyFirst \|\| !owner \|\| prepare\.isPending \|\| usd <= 0 \|\| \(needsAck && !acknowledged\)\}/);
  });
});

describe("one primary button per screen", () => {
  const primary = (code: string) => (code.match(/<Button (?![^>]*variant=)[^>]*>/g) ?? []).length;

  it("has exactly one on each screen of the journey, and none in the shared pieces", () => {
    const onboarding = read("app/onboarding.tsx");
    const between = (from: string, to: string) => onboarding.slice(onboarding.indexOf(from), onboarding.indexOf(to));
    // The welcome, the country step and the goal cards each have one primary button; the option card none.
    // The option card lives in components/kobby/option-card.tsx since 11 Dec 2026 (Me reuses it).
    expect(primary(between("function HowItWorks(", "function CountryStep("))).toBe(1);
    expect(primary(read("components/kobby/option-card.tsx"))).toBe(0);
    // The country step's Continue lives in the screen's footer since roast 1.0.7 (out of the scroll).
    expect(primary(between("function CountryStep(", "function GoalCards("))).toBe(0);
    expect(primary(between("function GoalCards(", "function Row("))).toBe(1);
    // Choose a plan (stage 3) and the country footer's Continue (stage 1): never on screen together.
    expect(primary(onboarding.slice(onboarding.indexOf("export default function Onboarding"))) ).toBe(2);
    // The Goal tab dropped its example line on 11 Dec 2026 (Figma 6a); its card shows the plan's rate instead.
    for (const file of ["app/plan/index.tsx", "app/profile/[id].tsx"]) expect(primary(read(file)), file).toBe(1);
    for (const file of ["app/baskets.tsx", "app/basket/[id].tsx", "components/kobby/months-question.tsx", "components/kobby/profile-ui.tsx", "components/kobby/backtest-card.tsx"]) {
      expect(primary(read(file)), file).toBe(0);
    }
  });
});

describe("short first-level text on the new screens", () => {
  it("holds every first-level line to about 12 words", () => {
    const lines = [
      ...HOW_IT_WORKS.map((card) => card.line),
      ...PROFILE_IDS.map((id) => PROFILES[id].line),
      ...BASKET_IDS.flatMap((id) => [BASKETS[id].out, basketRateLine(id, RATES)]),
      MONTHS_QUESTION,
    ];
    for (const line of lines) expect(wordCount(line), line).toBeLessThanOrEqual(FIRST_LEVEL_MAX_WORDS);
  });

  it("keeps the longer words of each card behind Learn more or Details", () => {
    // The welcome shows each card's line and body in full (Figma, 11 Dec 2026): nothing is hidden.
    const onboarding = read("app/onboarding.tsx");
    expect(onboarding).toMatch(/\{card\.body\}/);
    const basket = read("app/basket/[id].tsx");
    expect(basket.replace(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g, "")).not.toMatch(/<PartDetails |cdb\.howLose/);
  });
});

describe("the Baskets tab", () => {
  it("lists Steady dollars, Higher yield and Ready dollars, and the CDB only for Brazil", () => {
    expect(visibleBaskets("USD", { locales: ["en-US"], timeZone: "America/New_York" })).toEqual(["steady", "higher", "keep"]);
    expect(visibleBaskets("BRL", null)).toEqual(["steady", "higher", "keep", "cdb"]);
    expect(visibleBaskets("USD", { locales: ["pt-BR"], timeZone: "America/Sao_Paulo" })).toEqual(["steady", "higher", "keep", "cdb"]);
    expect(BASKET_IDS).not.toContain("jitosol");
  });

  it("shows each basket's rate honestly: live for the vaults, 0 kept, the CDB after tax, nothing made up", () => {
    expect(basketRatePct("steady", RATES)).toBe(4.4);
    expect(basketRatePct("higher", RATES)).toBe(6.2);
    expect(basketRatePct("steady", null)).toBeNull();
    expect(basketRatePct("keep", null)).toBe(0);
    expect(basketRatePct("cdb", null)).toBe(cdbNetPct(12));
    expect(basketRateLine("steady", RATES)).toBe("About 4.4% a year");
    expect(basketRateLine("steady", null)).toBe("Reading the rate…");
    expect(basketRateLine("keep", RATES)).toBe("0% a year. It does not grow.");
  });

  it("opens each basket's page, built from the plan part's own facts", () => {
    const tab = read("app/baskets.tsx");
    expect(tab).toMatch(/router\.push\(basketHref\(id\) as Href\)/);
    const page = read("app/basket/[id].tsx");
    expect(page).toMatch(/<PartDetails id=\{basket\.part\}/);
    expect(page).toMatch(/<PartCheck id=\{basket\.part\}/);
    expect(page).toMatch(/<PriceChart\n/);
  });
});
