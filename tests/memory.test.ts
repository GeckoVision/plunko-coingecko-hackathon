import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { INITIAL_STATE, STORAGE_KEY, parseStoredState, withReading, withReceipt, type KobbyState } from "../lib/state/kobby-state";
import { COMMITMENT_STORAGE_KEY } from "../shared/commitment";
import {
  MAX_RECEIPTS,
  MEMORY_COPY,
  appendReceipt,
  momentText,
  nextReading,
  outNowUsd,
  putInUsd,
  receiptLine,
  receiptsSummary,
  returnCard,
  sanitizeReading,
  sanitizeReceipts,
  shortSignature,
  trialOnly,
  trialStage,
  type LastReading,
  type Receipt,
} from "../shared/memory";
import { PART_LABEL, goalProgress, goalStep, nextStep } from "../shared/plan";
import { fitsSummary } from "../shared/summary";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const sig = (letter: string) => letter.repeat(88);
const deposit = (overrides: Partial<Receipt> = {}): Receipt => ({ kind: "deposit", part: "steady", usd: 50, at: "2026-12-09T15:00:00.000Z", signature: sig("A"), ...overrides });
const reading = (overrides: Partial<LastReading> = {}): LastReading => ({ savedUsd: 50.07, vaultUsd: 35.07, tokensPerShare: "1.0412", outNowUsd: 50.07, day: "2026-12-09", since: null, ...overrides });
/** A local noon, so the month never depends on the runner's time zone. */
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("the storage keys keep their names", () => {
  it("never renames kobby:state:v1 or kobby:commitment:v1", () => {
    expect(STORAGE_KEY).toBe("kobby:state:v1");
    expect(COMMITMENT_STORAGE_KEY).toBe("kobby:commitment:v1");
  });
});

describe("receipts and the last reading are added without breaking a stored record", () => {
  // A record exactly as PR #31 wrote it: no receipts, no lastReading.
  const before: Record<string, unknown> = {
    ...INITIAL_STATE,
    onboarded: true,
    goal: "trip",
    goalName: "Lisbon",
    goalBy: "2027-06",
    target: 1500,
    moments: ["first-signature"],
    depositMonths: ["2026-12"],
    firstDepositDay: "2026-12-09",
  };
  delete before.receipts;
  delete before.lastReading;

  it("reads an older record as no receipts and no reading, and loses nothing else", () => {
    const parsed = parseStoredState(JSON.stringify(before));
    expect(parsed.backup).toBeNull();
    expect(parsed.reason).toBeNull();
    expect(parsed.state.receipts).toEqual([]);
    expect(parsed.state.lastReading).toBeNull();
    expect(parsed.state).toEqual({ ...before, receipts: [], lastReading: null });
  });

  it("round-trips a record that holds receipts and a reading", () => {
    const withBoth = withReading(withReceipt(parseStoredState(JSON.stringify(before)).state, deposit()), { savedUsd: 50.07, vaultUsd: 35.07, tokensPerShare: "1.0412", outNowUsd: 50.07 }, "2026-12-09");
    const again = parseStoredState(JSON.stringify(withBoth));
    expect(again.backup).toBeNull();
    expect(again.state).toEqual(withBoth);
    expect(again.state.receipts).toEqual([deposit()]);
    expect(again.state.lastReading).toEqual(reading());
  });

  it("drops a malformed receipt or reading instead of throwing the record away", () => {
    const stored = {
      ...before,
      receipts: [deposit(), { kind: "interest", part: "steady", usd: 1, at: "2026-12-09T15:00:00.000Z", signature: sig("B") }, { ...deposit(), signature: "short" }, { ...deposit({ signature: sig("C") }), usd: -4 }, "text", deposit()],
      lastReading: { savedUsd: "50", day: "2026-12-09" },
    };
    const parsed = parseStoredState(JSON.stringify(stored));
    expect(parsed.backup).toBeNull();
    expect(parsed.state.goalName).toBe("Lisbon");
    expect(parsed.state.receipts).toEqual([deposit()]);
    expect(parsed.state.lastReading).toBeNull();
  });

  it("keeps one receipt per signature, the newest 200, and only a deposit can be the $1 try", () => {
    expect(appendReceipt([deposit()], deposit())).toEqual([deposit()]);
    expect(appendReceipt([deposit()], deposit({ signature: sig("B"), kind: "withdraw", usd: null }))).toHaveLength(2);
    expect(sanitizeReceipts([{ ...deposit({ kind: "withdraw" }), trial: true }])[0].trial).toBeUndefined();
    expect(sanitizeReceipts([deposit({ trial: true })])[0].trial).toBe(true);
    const many = Array.from({ length: MAX_RECEIPTS + 5 }, (_, i) => deposit({ signature: `${"123456789ABCDEFGHJKLMNPQRSTUVWXYZ"[i % 33]}${"123456789ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(i / 33)]}${"A".repeat(86)}` }));
    expect(sanitizeReceipts(many)).toHaveLength(MAX_RECEIPTS);
    const state = { ...INITIAL_STATE } as KobbyState;
    expect(withReceipt(state, { ...deposit(), signature: "bad" })).toBe(state);
    expect(withReceipt(withReceipt(state, deposit()), deposit()).receipts).toHaveLength(1);
  });

  it("keeps the reading before a new day's reading as `since`, and replaces a same-day reading", () => {
    const first = nextReading(null, { savedUsd: 50, vaultUsd: 35, tokensPerShare: "1.04", outNowUsd: 50 }, "2026-12-02");
    expect(first.since).toBeNull();
    const second = nextReading(first, { savedUsd: 50.07, vaultUsd: 35.07, tokensPerShare: "1.0412", outNowUsd: null }, "2026-12-09");
    expect(second).toEqual({ savedUsd: 50.07, vaultUsd: 35.07, tokensPerShare: "1.0412", outNowUsd: null, day: "2026-12-09", since: { savedUsd: 50, day: "2026-12-02" } });
    const third = nextReading(second, { savedUsd: 70.07, vaultUsd: 55.07, tokensPerShare: "1.0412", outNowUsd: 70.07 }, "2026-12-09");
    expect(third.since).toEqual({ savedUsd: 50, day: "2026-12-02" });
    expect(third.savedUsd).toBe(70.07);
    expect(sanitizeReading({ ...second, since: { savedUsd: 1, day: "2026-12-09" } })?.since).toBeNull();
    const state = withReading({ ...INITIAL_STATE } as KobbyState, first, "2026-12-02");
    expect(withReading(state, first, "2026-12-02")).toBe(state);
  });

  it("writes a receipt only from a verified move, and a reading only from Track's settled read", () => {
    const sign = read("app/plan/sign.tsx");
    const track = read("app/plan/track.tsx");
    // Track's withdrawal keeps its receipt through the shared hook, still only from onVerified.
    const hook = read("lib/wallet/use-vault-withdraw.ts");
    expect(hook.match(/addReceipt\(/g) ?? []).toHaveLength(1);
    expect(hook.slice(hook.indexOf("const onVerified =")).indexOf("addReceipt(")).toBeGreaterThan(0);
    const trackVerified = track.slice(track.indexOf("onVerified={(signatures) => {"));
    expect(trackVerified.indexOf("withdraw.onVerified(signatures)")).toBeGreaterThan(0);
    expect(trackVerified.indexOf("withdraw.onVerified(signatures)")).toBeLessThan(trackVerified.indexOf("/>"));
    for (const source of [sign]) {
      const calls = source.match(/addReceipt\(/g) ?? [];
      expect(calls).toHaveLength(1);
      const verified = source.slice(source.indexOf("onVerified={(signatures) => {"));
      expect(verified.indexOf("addReceipt(")).toBeGreaterThan(0);
      expect(verified.indexOf("addReceipt(")).toBeLessThan(verified.indexOf("/>"));
    }
    // onVerified still fires only when every transaction landed and matched.
    expect(read("components/kobby/vault-review.tsx")).toMatch(/if \(landed\.every\(\(check\) => check\?\.ok === true\)\) onVerified\?\.\(\);/);
    for (const file of ["components/kobby/add-money-flow.tsx", "components/kobby/trade-review.tsx"]) {
      expect(read(file), file).not.toMatch(/addReceipt|MomentCard/);
    }
    expect(track).toMatch(/if \(!settled \|\| usdc === null\) return;\n\s*saveReading\(/);
    expect(track.match(/saveReading\(/g)).toHaveLength(1);
    expect(sign).not.toMatch(/saveReading\(/);
  });
});

describe("the Goal tab's button follows the user's real state", () => {
  const now = at(2026, 12, 20);
  const goal = { goal: "trip" as const, goalName: "Lisbon", target: 1500, goalBy: "2027-06", currency: "USD" as const };

  it("no goal: set it", () => {
    expect(goalStep({ goal: null, target: null }, now)).toEqual({ kind: "set-goal", label: "Start with my goal", href: "/goal/edit" });
  });

  it("a goal and nothing signed: see the plan", () => {
    expect(goalStep(goal, now)).toEqual({ kind: "see-plan", label: "See my plan", href: "/plan" });
    expect(goalStep({ ...goal, moments: ["backtest-seen"], receipts: [], firstDepositDay: null }, now).kind).toBe("see-plan");
  });

  it("the promise signed and no deposit: make the first deposit", () => {
    expect(goalStep({ ...goal, moments: ["first-signature"] }, now)).toEqual({ kind: "first-deposit", label: "Make my first deposit", href: "/plan/sign" });
  });

  it("a deposit made, this month not kept: add this month's amount", () => {
    // $1,500 less the $50.07 last read, over the 6 months to June 2027: 1449.93 / 6 = 241.66, rounded up.
    const step = goalStep({ ...goal, receipts: [deposit({ at: "2026-11-09T15:00:00.000Z" })], firstDepositDay: "2026-11-09", depositMonths: ["2026-11"], lastReading: reading() }, now);
    expect(step).toEqual({ kind: "add-month", label: "Add December's $242", href: "/plan/sign?add=1" });
    // No amount or no date: the plain label.
    expect(goalStep({ ...goal, target: null, firstDepositDay: "2026-11-09", depositMonths: ["2026-11"] }, now).label).toBe("Add to my plan");
  });

  it("a deposit made and this month kept: see my progress", () => {
    expect(goalStep({ ...goal, receipts: [deposit()], firstDepositDay: "2026-12-09", depositMonths: ["2026-12"] }, now)).toEqual({ kind: "see-progress", label: "See my progress", href: "/plan/track" });
  });

  it("a deposit recorded before receipts existed still counts as a deposit", () => {
    expect(goalStep({ ...goal, firstDepositDay: "2026-12-09", depositMonths: ["2026-12"] }, now).kind).toBe("see-progress");
    expect(goalStep({ ...goal, firstDepositDay: "2026-10-09", depositMonths: ["2026-10"] }, now).kind).toBe("add-month");
  });

  it("only the $1 try so far: the full first deposit is still the step", () => {
    const tried = { ...goal, receipts: [deposit({ usd: 1, trial: true })], firstDepositDay: "2026-12-09", depositMonths: ["2026-12"] };
    expect(goalStep(tried, now).kind).toBe("first-deposit");
    expect(goalStep({ ...tried, receipts: [...tried.receipts, deposit({ signature: sig("B") })] }, now).kind).toBe("see-progress");
  });

  it("never points back at the plan after a deposit, in any state", () => {
    for (const moments of [[], ["first-signature"]]) {
      for (const depositMonths of [[], ["2026-11"], ["2026-12"]]) {
        for (const receipts of [[], [deposit()], [deposit({ trial: true, usd: 1 })], [deposit(), deposit({ kind: "withdraw", signature: sig("B") })]]) {
          const step = goalStep({ ...goal, moments, depositMonths, receipts, firstDepositDay: "2026-11-09" }, now);
          expect(step.kind, JSON.stringify({ moments, depositMonths, receipts })).not.toBe("see-plan");
          expect(step.label).not.toMatch(/plan for|see your plan/i);
        }
      }
    }
  });

  it("nextStep is the same step without its kind, and the Goal tab reads it", () => {
    expect(nextStep({ ...goal, moments: ["first-signature"] }, now)).toEqual({ label: "Make my first deposit", href: "/plan/sign" });
    // Home wraps the same step with what the wallet holds (homePrimary).
    expect(read("app/(tabs)/index.tsx")).toMatch(/const primary = homePrimary\(\{ \.\.\.state, walletUsdc, vaultUsd \}, now, t\);/);
  });
});

describe("the ring never says 0% to a saver the phone remembers", () => {
  const base = { currency: "USD" as const, target: 1500, owner: null, reading: "ok" as const, saved: 0 };

  it("shows the last reading with its date and how to refresh", () => {
    // 50.07 / 1500 = 3.3%, shown as 3%.
    expect(goalProgress({ ...base, memory: { lastReading: reading(), putInUsd: 50 } })).toEqual({
      pct: 3,
      saved: 50.07,
      label: "3%",
      detail: "Last read 9 Dec 2026: $50.07 of $1,500. Connect your wallet to refresh.",
    });
  });

  it("falls back to what was put in through Plunko when Track never read the wallet", () => {
    const progress = goalProgress({ ...base, memory: { lastReading: null, putInUsd: 50 } });
    expect(progress.label).toBe("3%");
    expect(progress.detail).toBe("You put in $50 through Plunko. Connect your wallet to refresh.");
  });

  it("keeps the first-visit line for a saver with no receipts", () => {
    expect(goalProgress({ ...base, memory: { lastReading: null, putInUsd: null } }).detail).toBe("Your plan is ready. Your first deposit starts the count.");
    expect(goalProgress(base).label).toBe("0%");
  });

  it("adds the last reading to a failed read, and a live read wins over memory", () => {
    expect(goalProgress({ ...base, owner: "w", reading: "error", memory: { lastReading: reading(), putInUsd: 50 } }).detail).toBe(
      "Plunko couldn't read your wallet right now. Last read 9 Dec 2026: $50.07 of $1,500.",
    );
    expect(goalProgress({ ...base, owner: "w", saved: 300, memory: { lastReading: reading(), putInUsd: 50 } }).label).toBe("20%");
  });

  it("no screen says 'Not counted yet' any more", () => {
    for (const file of ["app/(tabs)/index.tsx", "app/plan/track.tsx", "shared/plan.ts", "lib/data/use-goal-progress.ts"]) expect(read(file), file).not.toMatch(/Not counted yet/);
    expect(read("lib/data/use-goal-progress.ts")).toMatch(/memory = \{ lastReading: goalMemoryReading\(state\.lastReading\), putInUsd: putInUsd\(state\.receipts\) \}/);
  });
});

describe("the return card: chosen by days and by what the phone holds", () => {
  const base = { firstDepositDay: "2026-12-09", receipts: [deposit()], lastReading: reading(), currency: "USD" as const, monthly: 84, monthKept: true, monthName: "December" };

  it("nothing before a deposit, on the deposit's own day, without a reading, or for a goal in reais", () => {
    expect(returnCard({ ...base, today: "2026-12-09" })).toBeNull();
    expect(returnCard({ ...base, today: "2026-12-12", firstDepositDay: null, receipts: [] })).toBeNull();
    expect(returnCard({ ...base, today: "2026-12-12", lastReading: null })).toBeNull();
    expect(returnCard({ ...base, today: "2026-12-12", currency: "BRL" })).toBeNull();
  });

  it("day 2 and on: still there, with the reading's date and what could come out then", () => {
    expect(returnCard({ ...base, today: "2026-12-10" })).toEqual({
      kind: "still",
      line: "Still there. $50.07 in your own wallet and vault, read 9 Dec 2026.",
      sub: "At that reading, all of it could come out.",
    });
    expect(returnCard({ ...base, today: "2026-12-10", lastReading: reading({ outNowUsd: 15 }) })?.sub).toBe("At that reading, about $15 of it could come out.");
    expect(returnCard({ ...base, today: "2026-12-10", lastReading: reading({ outNowUsd: null }) })?.sub).toBe("Connect your wallet to refresh.");
    // The first deposit's day comes from the receipt when the older field is empty.
    expect(returnCard({ ...base, today: "2026-12-10", firstDepositDay: null, receipts: [deposit({ at: "2026-12-09T15:00:00.000Z" })] })?.kind).toBe("still");
  });

  it("day 7 and on: the change since the reading before, as two dated totals", () => {
    const changed = reading({ savedUsd: 50.07, day: "2026-12-16", since: { savedUsd: 50, day: "2026-12-09" } });
    expect(returnCard({ ...base, today: "2026-12-16", lastReading: changed })).toEqual({
      kind: "change",
      line: "$50 on 9 Dec 2026. $50.07 on 16 Dec 2026.",
      sub: "Both read from your own wallet and vault. Connect your wallet to refresh.",
    });
    // Day 6: not yet.
    expect(returnCard({ ...base, today: "2026-12-14", lastReading: changed })?.kind).toBe("still");
    // No earlier reading to compare with.
    expect(returnCard({ ...base, today: "2026-12-16" })?.kind).toBe("still");
  });

  it("never shows a change under one cent", () => {
    const tiny = reading({ savedUsd: 50.004, day: "2026-12-16", since: { savedUsd: 50, day: "2026-12-09" } });
    const card = returnCard({ ...base, today: "2026-12-16", lastReading: sanitizeReading(tiny) });
    expect(card?.kind).toBe("still");
    expect(`${card?.line} ${card?.sub}`).not.toMatch(/0\.00\d|cent/);
  });

  it("day 30 and on, this month not kept: this month's step, added by the button below", () => {
    const card = returnCard({ ...base, today: "2027-01-08", monthKept: false, monthName: "January" });
    expect(card).toEqual({ kind: "month", line: "Still there. $50.07 in your own wallet and vault, read 9 Dec 2026.", sub: "January's step is $84. The button below adds it." });
    // That button is the tab's one primary button, already filled in.
    expect(goalStep({ goal: "trip", target: 1500, goalBy: "2027-06", firstDepositDay: "2026-12-09", depositMonths: ["2026-12"], receipts: [deposit()] }, at(2027, 1, 8)).kind).toBe("add-month");
    // Month kept, or no monthly step: back to the plain card.
    expect(returnCard({ ...base, today: "2027-01-08", monthKept: true })?.kind).toBe("still");
    expect(returnCard({ ...base, today: "2027-01-08", monthKept: false, monthly: null })?.kind).toBe("still");
    // Day 29: not yet.
    expect(returnCard({ ...base, today: "2027-01-06", monthKept: false })?.kind).toBe("still");
  });

  it("holds every line to the summary rule, with no guilt and no countdown", () => {
    const cards = [
      returnCard({ ...base, today: "2026-12-10" }),
      returnCard({ ...base, today: "2026-12-10", lastReading: reading({ savedUsd: 1234.56, outNowUsd: 987.65 }) }),
      returnCard({ ...base, today: "2026-12-16", lastReading: reading({ savedUsd: 1234.56, day: "2026-12-16", since: { savedUsd: 1200.01, day: "2026-12-09" } }) }),
      returnCard({ ...base, today: "2027-01-08", monthKept: false, monthName: "September", monthly: 1234 }),
    ];
    for (const card of cards) {
      expect(card).not.toBeNull();
      for (const line of [card?.line ?? "", card?.sub ?? ""]) {
        expect(fitsSummary(line), line).toBe(true);
        expect(line).not.toMatch(/!|missed|behind|streak|days left|hurry|only \d/i);
      }
    }
  });

  it("is built on the Goal tab from the phone's own state only", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/returnCard\(\{/);
    expect(home).toMatch(/lastReading: state\.lastReading,/);
    expect(home).toMatch(/receipts: state\.receipts,/);
    expect(read("shared/memory.ts")).not.toMatch(/from "react|trpc|fetch\(|AsyncStorage/);
  });
});

describe("what could come out now is never a guess", () => {
  it("adds the wallet's USDC and each vault's value, capped at that vault's free cash", () => {
    expect(outNowUsd({ usdc: 15, steadyUsd: 35.07, higherUsd: null, steadyFreeUsd: 9_000_000, higherFreeUsd: null })).toBe(50.07);
    expect(outNowUsd({ usdc: 15, steadyUsd: 35, higherUsd: 20, steadyFreeUsd: 9_000_000, higherFreeUsd: 4.5 })).toBe(54.5);
  });
  it("is null when a vault that holds money has no reading of its free cash, or the wallet was not read", () => {
    expect(outNowUsd({ usdc: 15, steadyUsd: 35, higherUsd: null, steadyFreeUsd: null, higherFreeUsd: null })).toBeNull();
    expect(outNowUsd({ usdc: null, steadyUsd: 35, higherUsd: null, steadyFreeUsd: 9, higherFreeUsd: null })).toBeNull();
    expect(outNowUsd({ usdc: 15, steadyUsd: 0, higherUsd: null, steadyFreeUsd: null, higherFreeUsd: null })).toBe(15);
  });
});

describe("the landed moment", () => {
  it("says what moved, then the saved amount and its share of the goal", () => {
    expect(momentText({ kind: "deposit", part: "steady", usd: 35, saved: 50.07, target: 1500, pct: 3, phrase: "Lisbon" })).toEqual({
      line: "$35.00 is in the steady part.",
      saved: "$50.07 of $1,500 saved, 3% of Lisbon.",
    });
    expect(momentText({ kind: "deposit", part: "higher", usd: 15, saved: null, target: 1500, pct: null, phrase: "Lisbon" })).toEqual({ line: "$15.00 is in the higher part.", saved: null });
    expect(momentText({ kind: "withdraw", part: "steady", usd: null, saved: 50, target: null, pct: null, phrase: "your goal" }).line).toBe("All of it is back in your own wallet.");
    expect(momentText({ kind: "deposit", part: "steady", usd: 1, trial: true, saved: null, target: null, pct: null, phrase: "Lisbon" }).line).toBe("$1.00 is in the steady part. You can take it back out now.");
    expect(momentText({ kind: "withdraw", part: "steady", usd: 1, trial: true, saved: null, target: null, pct: null, phrase: "Lisbon" }).line).toBe("$1.00 is back in your own wallet. The way out works.");
  });

  it("shows the goal's name, the ring filling once, one haptic and the transaction link", () => {
    const card = read("components/kobby/moment-card.tsx");
    expect(card).toMatch(/\{goalTitle\(state, t\)\}/);
    expect(card).toMatch(/<GoalRing progress=\{progress\} size=\{80\} fillOnce \/>/);
    expect(card.match(/Haptics\.impactAsync\(/g)).toHaveLength(1);
    expect(card).toMatch(/if \(tapped\.current \|\| Platform\.OS === "web"\) return;/);
    expect(card).toMatch(/Linking\.openURL\(explorerUrl\(signature\)\)/);
    expect(card).toMatch(/minHeight: 44/);
    expect(card.match(/<AdvancedDisclosure /g)).toHaveLength(1);
    expect(card).toMatch(/<AdvancedDisclosure title=\{DETAILS_TITLE\}>/);
  });

  it("respects reduced motion: the ring is drawn at its end state and the fish stays still", () => {
    const ring = read("components/kobby/goal-ring.tsx");
    expect(ring).toMatch(/const reduced = useReducedMotion\(\);/);
    expect(ring).toMatch(/filled > 0 && fillOnce && !reduced \? \(/);
    const card = read("components/kobby/moment-card.tsx");
    expect(card).toMatch(/if \(reduced\) return;\n\s*turn\.value = withSequence\(withTiming\(5, \{ duration: 150 \}\), withTiming\(0, \{ duration: 150 \}\)\);/);
  });

  it("nothing falls, bounces, repeats or rolls", () => {
    for (const file of ["components/kobby/moment-card.tsx", "components/kobby/goal-ring.tsx", "components/kobby/receipts-card.tsx"]) {
      expect(read(file), file).not.toMatch(/withSpring|withRepeat|withDecay|confetti|bounce\(|Easing\.bounce|Easing\.elastic|setInterval/i);
    }
    // The number in the ring is the final one from the first frame.
    expect(read("components/kobby/goal-ring.tsx")).toMatch(/\{progress\.label\}/);
  });

  it("is on Sign without the fish and on Track with it", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/<MomentCard kind="deposit" part=\{part\} usd=\{landed\.usd\} signature=\{landed\.signature\} trial=\{trial\} line=\{trial \? undefined : landed\.line\}>/);
    expect(sign).not.toMatch(/<MomentCard[^>]*\bfish\b/);
    expect(read("app/plan/track.tsx")).toMatch(/<MomentCard kind="withdraw" part=\{part\} usd=\{moment\.usd\} signature=\{moment\.signature\} trial=\{moment\.trial\} fish>/);
  });
});

describe("Your receipts on Track", () => {
  it("writes one plain line per receipt and shortens the signature like a wallet address", () => {
    expect(receiptLine(deposit({ usd: 35, at: "2026-12-09T15:00:00.000Z" }), PART_LABEL)).toBe("9 Dec 2026, deposit, Steady dollars, $35.00");
    expect(receiptLine(deposit({ kind: "withdraw", part: "higher", usd: null }), PART_LABEL)).toBe("9 Dec 2026, withdrawal, Higher yield, all of it");
    expect(receiptLine(deposit({ usd: 1, trial: true }), PART_LABEL)).toBe("9 Dec 2026, $1 to try, Steady dollars, $1.00");
    expect(shortSignature(`5Kd3${"x".repeat(80)}9xQe`)).toBe("5Kd3…9xQe");
    expect(receiptsSummary([deposit()])).toBe("1 move through Plunko, kept on this phone only.");
    expect(receiptsSummary([deposit(), deposit({ signature: sig("B") })])).toBe("2 moves through Plunko, kept on this phone only.");
    expect(MEMORY_COPY.receiptsTitle).toBe("Your receipts");
  });

  it("keeps the list behind one Details, with a 44 pt link per transaction", () => {
    const card = read("components/kobby/receipts-card.tsx");
    expect(card.match(/<AdvancedDisclosure /g)).toHaveLength(1);
    const inside = card.slice(card.indexOf("<AdvancedDisclosure"), card.indexOf("</AdvancedDisclosure>"));
    expect(inside).toMatch(/receiptLine\(receipt, t\.copy\.plan\.partLabel, t\)/);
    expect(inside).toMatch(/minHeight: 44/);
    expect(card.slice(0, card.indexOf("<AdvancedDisclosure"))).toMatch(/\{receiptsSummary\(receipts, t\)\}/);
    expect(read("app/plan/track.tsx")).toMatch(/<ReceiptsCard receipts=\{state\.receipts\} \/>/);
  });

  it("counts what was put in, less what came out", () => {
    expect(putInUsd([])).toBeNull();
    expect(putInUsd([deposit({ usd: 50 }), deposit({ kind: "withdraw", usd: 20, signature: sig("B") })])).toBe(30);
    expect(putInUsd([deposit({ kind: "withdraw", usd: 20 })])).toBe(0);
  });
});

describe("the $1 try's stages", () => {
  it("none, in the vault, then back out", () => {
    expect(trialStage([])).toBe("none");
    expect(trialStage([deposit()])).toBe("none");
    const tried = [deposit({ usd: 1, trial: true })];
    expect(trialStage(tried)).toBe("in");
    expect(trialOnly(tried)).toBe(true);
    expect(trialStage([...tried, deposit({ kind: "withdraw", part: "higher", signature: sig("B") })])).toBe("in");
    expect(trialStage([...tried, deposit({ kind: "withdraw", usd: 1, signature: sig("B") })])).toBe("out");
    expect(trialOnly([...tried, deposit({ signature: sig("C") })])).toBe(false);
  });
});
