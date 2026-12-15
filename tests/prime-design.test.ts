// The prime design pass (9 Dec 2026): the rules behind Welcome, the three goal questions, Plan,
// Backtest, Check, Sign, Home and the wallet states, and the review findings they fix.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS, copyFor } from "../shared/i18n/catalog";

import { INITIAL_STATE, parseStoredState } from "../lib/state/kobby-state";
import { WALLET_STATUS_COPY, plainWalletError, walletStatus } from "../lib/wallet/today-wallet";
import { profileSplit, suggestedProfile } from "../shared/profiles";
import { EMPTY_DRAFT, ONBOARDING_COPY, draftAmount, draftMonths, parseMonths, sanitizeDraft, stageFromParam } from "../shared/onboarding";
import { PATH_STAGES, pathStepLabel } from "../shared/plan";
import {
  FIRST_DEPOSIT_USD,
  backtestComparison,
  backtestCredits,
  backtestReadingLine,
  firstStepLine,
  firstStepUsd,
  goalProgress,
  signKind,
} from "../shared/plan";
import { VAULT_TOTAL_DEFAULT_USD } from "../shared/trade";
import { DEPOSITS_BANNER, DEPOSITS_OFF_INLINE, depositsState } from "../shared/vault";
import { WELCOME_EXAMPLE } from "../shared/welcome-example";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("Welcome: a real, dated example", () => {
  it("draws the bundled backtest, not a hand-drawn line", () => {
    const { result, fetchedAt, split } = WELCOME_EXAMPLE;
    expect(result.mode).toBe("live");
    expect(fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(result.path.length).toBeGreaterThan(30);
    expect(result.path[0].value).toBe(result.startValue);
    expect(result.path[result.path.length - 1].value).toBe(result.endValue);
    // It is Plunko's own suggestion for that goal (a year away: Balanced), and every source is dated.
    expect(split).toEqual(profileSplit(suggestedProfile(12)).parts);
    for (const source of result.sources) expect(source.fetchedAt).toBe(fetchedAt);
    // The vaults grow by Kamino's USDC per share, valued at USDC's CoinGecko price.
    expect(backtestCredits(result)).toEqual(["coingecko", "kamino"]);
    const preview = read("components/kobby/welcome-preview.tsx");
    expect(preview).toMatch(/WELCOME_EXAMPLE/);
    expect(preview).toMatch(/<PriceChart/);
    expect(preview).toMatch(/<BacktestCredits sources=\{backtestCredits\(result\)\}/);
    expect(preview).toMatch(/Example/);
    expect(preview).not.toMatch(/<Path d=|text-\[10px\]/);
    // Both parts of the example take guarded deposits, so none is marked "coming soon".
    expect(split.some((p) => signKind(p.id) === "vault")).toBe(false);
    expect(preview).not.toMatch(/coming soon/);
  });
});

describe("the quickstart (9 Dec 2026 evening)", () => {
  it("carries the 3-step path step on the goal screen", () => {
    const onboarding = read("app/onboarding.tsx");
    expect(onboarding).toContain('<PathStep stage="Goal" screen={stage} />');
    expect(PATH_STAGES).toEqual(["Goal", "Plan", "Sign"]);
    expect(pathStepLabel("Goal")).toBe("Step 1 of 3 · Goal");
  });

  it("reads the screen from the URL and the answers from the store", () => {
    expect(stageFromParam(undefined)).toBe(0);
    expect(stageFromParam("1")).toBe(1);
    expect(stageFromParam(["1"])).toBe(1);
    expect(stageFromParam("2")).toBe(2);
    expect(stageFromParam("3")).toBe(3);
    expect(stageFromParam("4")).toBe(0);
    const stored = JSON.stringify({ ...INITIAL_STATE, onboardingDraft: { ...EMPTY_DRAFT, goal: "trip", when: "12", typed: "1500", typing: true } });
    const draft = parseStoredState(stored).state.onboardingDraft;
    expect(draft?.goal).toBe("trip");
    expect(draft && draftAmount(draft)).toBe(1500);
    expect(draft && draftMonths(draft)).toBe(12);
    // An old draft's feeling and "unsure" are dropped; nothing else breaks.
    expect(sanitizeDraft({ goal: "yacht", currency: "XYZ", when: "unsure", feeling: "brave" })).toEqual({ ...EMPTY_DRAFT });
    expect(sanitizeDraft("nope")).toBeNull();
    expect(draftMonths({ when: "other", whenTyped: "18" })).toBe(18);
    expect(draftMonths({ when: "other", whenTyped: "" })).toBeNull();
    expect([parseMonths("0"), parseMonths("601"), parseMonths("7")]).toEqual([null, null, 7]);
    expect(read("app/onboarding.tsx")).toMatch(/onboardingDraft: null/);
  });

  it("reaches the plan through the welcome, the country, a goal card and the amount", () => {
    const onboarding = read("app/onboarding.tsx");
    expect(onboarding).toMatch(/<HowItWorks onStart=\{\(\) => goTo\(1\)\} \/>/);
    expect(onboarding).toMatch(/onPick=\{\(k\) => pickDream\(k\)\}/);
    expect(onboarding).toMatch(/<CountryStep selected=\{state\.country\} onPick=\{pickCountry\} \/>/);
    // Continue sits in the screen's footer since roast 1.0.7, outside the scroll.
    expect(onboarding).toMatch(/<Button label=\{COPY\.continue\} onPress=\{\(\) => goTo\(2\)\} disabled=\{state\.country === null\} \/>/);
    expect(onboarding).toMatch(/<Button label=\{COPY\.finish\} onPress=\{finish\} disabled=\{draft\.goal === null \|\| !gate\.ok\} \/>/);
    expect(ONBOARDING_COPY.finish).toBe("Choose a plan");
    // A disabled button always says why.
    expect(onboarding).toMatch(/<Reason>\{COPY\.reason\}<\/Reason>/);
    // No feeling question any more: the profile replaces it.
    expect(onboarding).not.toMatch(/FEELING_CHOICES|riskFeeling|feeling:/);
  });
});

describe("the profiles and their baskets show how each part can lose money", () => {
  // Summary first: that each profile and basket can lose money stays in sight; how it can lose,
  // and the rate, are one tap away in Details (tests/summary-first.test.ts).
  it("keeps the loss line visible, outside any disclosure", () => {
    const outside = (source: string) => source.replace(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g, "");
    const basket = read("components/kobby/basket-detail.tsx");
    expect(outside(basket.slice(basket.indexOf("export function PartCheck(")))).toMatch(/lose\.question\} \{lose\.answer\}/);
    expect(basket).toMatch(/outcomes\.filter\(\(row\) => row\.key !== "lose"\)/);
    expect(basket).toMatch(/<Text className="font-semibold">\{V\.canLose\} <\/Text>/);
    expect(copyFor("en").partView.canLose).toBe("Can you lose money? Yes.");
    expect(basket).toMatch(/\{V\.rate\(rates\.isPending/);
    expect(outside(read("components/kobby/profile-ui.tsx"))).toMatch(/\{canLose\}/);
    expect(outside(read("app/basket/[id].tsx"))).toMatch(/\{PART_CAN_LOSE\}/);
  });

  it("puts the CDB card before any dollar profile for a goal in reais", () => {
    const plan = read("app/plan/index.tsx");
    expect(plan.indexOf("<CdbCard")).toBeGreaterThan(0);
    expect(plan.indexOf("<CdbCard")).toBeLessThan(plan.indexOf("<ProfileChart "));
  });
});

describe("Backtest", () => {
  const base = { path: [{ day: "2026-01-01", value: 100 }, { day: "2026-02-01", value: 90 }, { day: "2026-03-01", value: 105 }], startValue: 100 };

  it("compares a dollar run with the same dollars kept, never called savings", () => {
    const usd = backtestComparison({ ...base, currency: "USD" });
    expect(usd.legend).toBe("Kept as dollars, no interest");
    expect(usd.values).toEqual([100, 100, 100]);
    expect(usd.legend).not.toMatch(/savings|mattress/i);
  });

  it("compares a reais run with the CDB line from the server, credited to Banco Central", () => {
    const cdb = { endValue: 110, returnPct: 10, path: [{ day: "2026-01-01", value: 100 }, { day: "2026-03-01", value: 110 }] };
    const brl = backtestComparison({ ...base, currency: "BRL", cdb });
    expect(brl.legend).toBe("A CDB at 100% of CDI (Banco Central), after income tax");
    expect(brl.values).toEqual([100, 110]);
    expect(backtestComparison({ ...base, currency: "BRL" }).legend).toBe("Kept in reais, no interest");
  });

  it("names only the sources the run reads while it loads", () => {
    expect(backtestReadingLine({ currency: "USD", parts: [{ id: "kvault:abc", pct: 100 }] })).toBe("Reading real past days from Kamino and CoinGecko…");
    expect(backtestReadingLine({ currency: "BRL", parts: [{ id: "kvault:abc", pct: 70 }, { id: "coingecko:jito-staked-sol", pct: 30 }] })).toBe(
      "Reading real past days from Kamino, CoinGecko and Banco Central…",
    );
  });

  it("prints the plan line's own high and low, and a date axis", () => {
    const chart = read("components/kobby/price-chart.tsx");
    expect(chart).toMatch(/const firstHigh = first\.length \? Math\.max\(\.\.\.first\) : 0;/);
    expect(chart).toMatch(/rangeWords\.high\(rangeLabel, formatValue\(firstHigh\)\)/);
    // Low on the left, high on the right: the natural reading order.
    expect(chart.indexOf("rangeWords.low(rangeLabel, formatValue(firstLow))")).toBeLessThan(chart.indexOf("rangeWords.high(rangeLabel, formatValue(firstHigh))"));
    expect(chart).toMatch(/midLabel/);
    const card = read("components/kobby/backtest-card.tsx");
    expect(card).toMatch(/B\.chartA11y\(from, to, m\(result\.startValue\), m\(result\.endValue\), comparison\.legend/);
    // "Past days, not a promise." sits with the number it qualifies.
    expect(CATALOGS.en.backtest.overDays("+4.20%", 365)).toMatch(/days\. Past days, not a promise\./);
  });
});

describe("Sign", () => {
  it("defaults to a first step toward the goal, never above the savings total, the same number Check reviews", () => {
    // One month's share is no longer clamped to the old $50 per transaction.
    expect(firstStepUsd({ currency: "USD", target: 1000, months: 12 })).toBe(84);
    // The savings total is the ceiling: the default, or the live one the screen passes.
    expect(firstStepUsd({ currency: "USD", target: 12_000, months: 12 })).toBe(VAULT_TOTAL_DEFAULT_USD);
    expect(firstStepUsd({ currency: "USD", target: 12_000, months: 12 }, 2_000)).toBe(1_000);
    expect(firstStepUsd({ currency: "USD", target: 12_000, months: 12 }, 300)).toBe(300);
    expect(firstStepUsd({ currency: "USD", target: 250, months: 12 })).toBe(21);
    expect(firstStepUsd({ currency: "USD", target: 100, months: 24 })).toBe(FIRST_DEPOSIT_USD);
    expect(firstStepUsd({ currency: "USD", target: 10, months: 6 })).toBe(10);
    expect(firstStepUsd({ currency: "USD", target: 1000, months: null })).toBe(84);
    expect(firstStepUsd({ currency: "BRL", target: 5000, months: 12 })).toBe(FIRST_DEPOSIT_USD);
    expect(firstStepUsd({ currency: "USD", target: null, months: 12 })).toBe(FIRST_DEPOSIT_USD);
    expect(firstStepLine({ currency: "USD", target: 1000, months: 12 }, 50)).toBe("A first step of $50 toward your $1,000. Up to $500 in total while Plunko is new.");
    expect(firstStepLine({ currency: "USD", target: 1000, months: 12 }, 50, undefined, 2_000)).toBe("A first step of $50 toward your $1,000. Up to $2,000 in total while Plunko is new.");
    expect(firstStepLine({ currency: "BRL", target: 5000, months: 12 }, 20)).toMatch(/^A first step of \$20, not your whole goal\./);
    // Sign starts from it, and the profile detail's "How fast it comes out" checks the same amount.
    expect(read("app/plan/sign.tsx")).toMatch(/firstStepUsd\(goal\)/);
    expect(read("app/profile/[id].tsx")).toMatch(/firstStepUsd\(\{ currency: state\.currency, target: state\.target, months \}\)/);
  });

  it("shows who pays the network fee after the amount, before any review", () => {
    const sign = read("app/plan/sign.tsx");
    const screen = sign.slice(sign.indexOf("export default function SignScreen"));
    // The line is signFeeLine's: the SOL line for a wallet app, "Plunko pays it" for the sign-in wallet.
    const sol = screen.indexOf("{fee.line}");
    expect(sol).toBeGreaterThan(0);
    expect(sol).toBeLessThan(screen.indexOf("<Card key={`${current.id}"));
    expect(screen.indexOf("<AmountField")).toBeLessThan(sol);
    // The preview goes to sign-in instead (friction audit, 12 Dec 2026); a real session connects.
    expect(sign).toMatch(/onConnect=\{\(\) => \(previewSession \? router\.push\(upgradeHref\(hereHref\) as Href\) : void wallet\.connect\(\)\)\}/);
    // A different wallet starts the part over, so a review never carries a stale owner.
    expect(sign).toMatch(/key=\{`\$\{current\.id\}-\$\{total\}-\$\{wallet\.address \?\? "none"\}`\}/);
  });

  it("fails closed on the deposits switch and never says the user is practising", () => {
    expect(depositsState({ isPending: false, isError: false, data: { enabled: true } })).toBe("on");
    expect(depositsState({ isPending: false, isError: false, data: { enabled: false } })).toBe("off");
    expect(depositsState({ isPending: true, isError: false })).toBe("checking");
    expect(depositsState({ isPending: false, isError: true })).toBe("unknown");
    for (const copy of [...Object.values(DEPOSITS_BANNER).flatMap((c) => [c.title, c.body]), DEPOSITS_OFF_INLINE]) {
      expect(copy).not.toMatch(/practi[cs]e|safe|guarantee/i);
    }
    expect(DEPOSITS_BANNER.off.body).toMatch(/still real/);
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/signDepositsBanner\(\{ steady: hasSteady \? deposits : null, higher: hasHigher \? higherDeposits : null \}, t\)/);
    expect(sign).not.toMatch(/data\?\.enabled === false;/);
  });
});

describe("Home progress", () => {
  it("shows 0% before a wallet is connected, and never an unread wallet as 0%", () => {
    const base = { currency: "USD" as const, target: 1000, owner: "x", saved: 0 };
    // No wallet yet: nothing has been counted, so 0% and how to count it, never "Can't tell".
    expect(goalProgress({ ...base, owner: null, reading: "ok" })).toEqual({ pct: 0, saved: null, label: "0%", detail: "Your plan is ready. Your first deposit starts the count." });
    expect(goalProgress({ ...base, reading: "pending" }).label).not.toBe("Can't tell");
    expect(goalProgress({ ...base, reading: "error" }).label).not.toBe("Can't tell");
    expect(goalProgress({ ...base, reading: "pending" }).pct).toBeNull();
    expect(goalProgress({ ...base, reading: "error" }).pct).toBeNull();
    expect(goalProgress({ ...base, currency: "BRL", reading: "ok" }).label).toBe("Not counted");
    // A missing target is never a bare "No target": it says what to add.
    expect(goalProgress({ ...base, target: null, reading: "ok" }).label).toBe("Add an amount");
    expect(goalProgress({ ...base, reading: "ok", saved: 250 })).toEqual({ pct: 25, saved: 250, label: "25%", detail: "$250 of $1,000 counted." });
    expect(goalProgress({ ...base, reading: "ok", saved: 5000 }).pct).toBe(100);
  });

  it("has one primary button", () => {
    const home = read("app/(tabs)/index.tsx");
    // One primary button; Figma 6a (R1-b, 11 Dec 2026) adds a secondary "Take it out" beside it.
    expect(home.match(/<Button (?![^>]*variant=)[^>]*>/g)?.length).toBe(1);
    // R1-b (11 Dec 2026, Figma 6a): the ring became a bar inside the goal card.
    expect(home).toMatch(/<GoalCard progress=\{progress\} \/>/);
    expect(read("components/kobby/goal-card.tsx")).toMatch(/accessibilityRole="progressbar"/);
  });
});

describe("wallet states the code can tell apart", () => {
  it("maps what the provider exposes, and no more", () => {
    const base = { mode: "wallet" as const, address: null, connecting: false, error: null };
    expect(walletStatus({ ...base, mode: "preview" })).toBe("unavailable");
    expect(walletStatus(base)).toBe("idle");
    expect(walletStatus({ ...base, connecting: true })).toBe("connecting");
    expect(walletStatus({ ...base, address: "abc" })).toBe("connected");
    expect(walletStatus({ ...base, error: "Found no installed wallet that supports the mobile wallet protocol." })).toBe("not-installed");
    expect(walletStatus({ ...base, error: "Wallet connection was cancelled. Nothing changed." })).toBe("cancelled");
    expect(walletStatus({ ...base, error: "boom" })).toBe("failed");
    expect(Object.keys(WALLET_STATUS_COPY)).not.toContain("wrong-account");
    expect(Object.keys(WALLET_STATUS_COPY)).not.toContain("expired");
    expect(plainWalletError("SolanaMobileWalletAdapterError: ERROR_WALLET_NOT_FOUND")).toMatch(/^No Solana wallet on this phone/);
    // Connecting sends nothing, so no state says "nothing was sent".
    for (const copy of Object.values(WALLET_STATUS_COPY)) expect(`${copy.title} ${copy.body}`).not.toMatch(/nothing was sent/i);
  });

  it("is one shared row on Sign and Me", () => {
    expect(read("app/plan/sign.tsx")).toMatch(/<WalletStatusRow /);
    expect(read("components/kobby/wallet-card.tsx")).toMatch(/<WalletStatusRow /);
  });
});

describe("Learn and Me", () => {
  it("draws Learn as a path and keeps one counter", () => {
    const learn = read("app/(tabs)/ask.tsx");
    expect(learn).toMatch(/function LessonStop/);
    expect(learn).toMatch(/backgroundColor: done \? K\.accent : K\.border/);
    expect(learn).not.toMatch(/Your path/);
    expect(learn.indexOf("TRACKS.map")).toBeLessThan(learn.indexOf("ADVANCED_LINKS.map"));
  });

  it("shows badges in two columns, earned first, locked by word and icon not opacity", () => {
    const me = read("app/(tabs)/me.tsx");
    expect(me).toMatch(/width: "48%"/);
    expect(me).toMatch(/\[\.\.\.earnedBadges, \.\.\.lockedShown\]/);
    expect(me).not.toMatch(/opacity: earned/);
    expect(me.indexOf("<SavingsPlanCard")).toBeGreaterThan(-1);
    expect(me.indexOf("<SavingsPlanCard")).toBeLessThan(me.indexOf("{ME.badges("));
  });
});

describe("the pufferfish assets", () => {
  it("uses only assets that exist, and none of the retired ones", () => {
    const config = read("app.config.ts");
    for (const match of config.matchAll(/"\.\/(assets\/images\/[^"]+)"/g)) expect(existsSync(join(root, match[1])), match[1]).toBe(true);
    expect(config).not.toMatch(/android-icon-background/);
    expect(config).toMatch(/favicon: "\.\/assets\/images\/favicon\.png"/);
    expect(read("app/+html.tsx")).not.toMatch(/rel="icon"/);
    for (const gone of ["kobby-idle.png", "kobby-thinking.png", "kobby-celebrating.png", "plunko-logo.png"]) {
      expect(existsSync(join(root, "assets/images", gone)), gone).toBe(false);
    }
  });

  it("says Plunko AI to a screen reader on the wordmark", () => {
    expect(read("components/kobby/ui.tsx")).toMatch(/accessibilityLabel="Plunko AI"/);
  });
});
