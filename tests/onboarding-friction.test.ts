// The onboarding fixes from the friction audit (12 Dec 2026): Sign starts from the money the user
// has, Home routes by what the wallet holds, the preview goes to sign-in, and the funnel is counted.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { gateRedirect, isPreviewSession, makeSession, sessionLabel, upgradeHref } from "../lib/state/session";
import { EVENT_DETAILS, depositDetail } from "../shared/events";
import { goalStep, homePrimary } from "../shared/plan";
import { SIGN_COPY, depositAction, parseUsdParam, signStart } from "../shared/sign-preview";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const NOW = new Date(2026, 11, 12, 12);
const goal = { currency: "USD" as const, target: 1000, months: 10 };

describe("1. Sign starts from the money the user has", () => {
  it("preselects the first step at the wallet's dollars when it holds at least $1", () => {
    expect(signStart({ walletUsdc: 12.5, goal, depositedUsd: null, trialVisible: true, trialSelected: true })).toEqual({ choice: "full", amount: 12.5, funded: true });
  });

  it("never goes above the savings total or the rest of the goal", () => {
    // The total cap the screen knows (default $500), not the old $50 per transaction.
    expect(signStart({ walletUsdc: 300, goal, depositedUsd: null, trialVisible: true, trialSelected: true }).amount).toBe(300);
    expect(signStart({ walletUsdc: 3000, goal: { ...goal, target: 10_000 }, depositedUsd: null, trialVisible: true, trialSelected: true }).amount).toBe(500);
    expect(signStart({ walletUsdc: 300, goal, depositedUsd: null, trialVisible: true, trialSelected: true, capUsd: 120 }).amount).toBe(120);
    expect(signStart({ walletUsdc: 300, goal: { ...goal, target: 30 }, depositedUsd: 10, trialVisible: false, trialSelected: false }).amount).toBe(20);
  });

  it("rounds the wallet's dollars down to the cent", () => {
    expect(signStart({ walletUsdc: 7.239, goal, depositedUsd: null, trialVisible: false, trialSelected: false }).amount).toBe(7.23);
  });

  it("keeps the $1 to try for an empty or unread wallet", () => {
    expect(signStart({ walletUsdc: 0, goal, depositedUsd: null, trialVisible: true, trialSelected: true })).toEqual({ choice: "trial", amount: 100, funded: false });
    expect(signStart({ walletUsdc: null, goal, depositedUsd: null, trialVisible: true, trialSelected: true }).choice).toBe("trial");
    expect(signStart({ walletUsdc: 0.5, goal, depositedUsd: null, trialVisible: false, trialSelected: false }).choice).toBe("full");
  });

  it("starts from an amount passed in (Put it to work), never above what the wallet holds", () => {
    expect(signStart({ walletUsdc: 40, arrivedUsd: 10, goal, depositedUsd: null, trialVisible: true, trialSelected: true })).toEqual({ choice: "full", amount: 10, funded: true });
    expect(signStart({ walletUsdc: 6, arrivedUsd: 10, goal, depositedUsd: null, trialVisible: true, trialSelected: true }).amount).toBe(6);
    expect(signStart({ walletUsdc: null, arrivedUsd: 10, goal, depositedUsd: null, trialVisible: true, trialSelected: true }).amount).toBe(10);
  });

  it("reads the amount a link passes, and nothing else", () => {
    expect(parseUsdParam("10")).toBe(10);
    expect(parseUsdParam("12.50")).toBe(12.5);
    expect(parseUsdParam(["10"])).toBe(10);
    for (const raw of [undefined, "", "abc", "-3", "0", "Infinity", "1e9"]) expect(parseUsdParam(raw), String(raw)).toBeNull();
  });

  it("with $0, Add money comes first and Prepare says why it waits", () => {
    expect(depositAction(0)).toEqual({ addMoneyFirst: true, reason: SIGN_COPY.emptyWalletReason });
    expect(depositAction(5)).toEqual({ addMoneyFirst: false, reason: null });
    expect(depositAction(null)).toEqual({ addMoneyFirst: false, reason: null });
    expect(SIGN_COPY.emptyWalletReason).toMatch(/^Your wallet has no dollars yet\./);
  });

  it("is wired: Sign reads the wallet first", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/signStart\(/);
    expect(sign).toMatch(/depositAction\(/);
  });
});

describe("2. Home routes by what the wallet holds", () => {
  const planned = { goal: "trip" as const, target: 1000, goalBy: "2027-10", profile: "balanced" };

  it("counts a chosen plan as progress: with $0 the button is Add money and opens Add money", () => {
    expect(goalStep({ ...planned, walletUsdc: 0 }, NOW)).toEqual({ kind: "add-money", label: "Add money", href: "/money/add" });
  });

  it("with dollars in the wallet and nothing deposited, puts them to work on Sign", () => {
    expect(goalStep({ ...planned, walletUsdc: 12.5 }, NOW)).toEqual({ kind: "put-to-work", label: "Put my $12.50 to work", href: "/plan/sign?usd=12.5" });
    expect(goalStep({ ...planned, walletUsdc: 30 }, NOW).label).toBe("Put my $30 to work");
  });

  it("keeps See my plan before a plan is chosen, and the old step while the wallet is unread", () => {
    expect(goalStep({ goal: "trip", target: 1000, walletUsdc: 0 }, NOW).kind).toBe("see-plan");
    expect(goalStep({ ...planned, walletUsdc: null }, NOW).kind).toBe("first-deposit");
  });

  it("never sends the button labelled Add money to Sign", () => {
    const deposited = { ...planned, firstDepositDay: "2026-11-02", depositMonths: ["2026-11"], receipts: [{ kind: "deposit" as const, part: "steady" as const, usd: 20, at: "2026-11-02T10:00:00.000Z", signature: "s" }] };
    for (const walletUsdc of [0, null, 5]) {
      for (const state of [deposited, { ...deposited, depositMonths: ["2026-12"] }, { ...planned, walletUsdc }]) {
        const action = homePrimary({ ...state, walletUsdc }, NOW);
        if (action.label === "Add money") expect(action.href).toBe("/money/add");
        expect(action.href.startsWith("/plan/sign") && action.label === "Add money").toBe(false);
      }
    }
    expect(homePrimary({ ...deposited, walletUsdc: 5 }, NOW)).toEqual({ label: "Put my $5 to work", href: "/plan/sign?add=1&usd=5" });
  });

  it("is wired: Home uses homePrimary, never a hard-coded Sign link behind Add money", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/homePrimary\(/);
    expect(home).not.toMatch(/"Add money"/);
  });
});

describe("3. The preview goes through sign-in", () => {
  const preview = makeSession("preview", null, NOW.getTime());

  it("sends Connect your wallet to /login with the way back", () => {
    expect(isPreviewSession(preview)).toBe(true);
    expect(isPreviewSession(makeSession("google", "Emb3dded", NOW.getTime()))).toBe(false);
    expect(isPreviewSession(null)).toBe(false);
    expect(upgradeHref("/plan/sign?usd=10")).toBe("/login?next=%2Fplan%2Fsign%3Fusd%3D10&upgrade=1");
  });

  it("keeps a preview session on /login when it came to sign in, and moves on once it has", () => {
    expect(gateRedirect({ session: preview, onboarded: true, first: "login", pathname: "/login", next: "/plan/sign", upgrade: "1", now: NOW.getTime() })).toBeNull();
    // "Look around first" on /login still moves on.
    expect(gateRedirect({ session: preview, onboarded: true, first: "login", pathname: "/login", next: "/plan/sign", now: NOW.getTime() })).toEqual({ pathname: "/plan/sign" });
    const real = makeSession("google", "Emb3dded", NOW.getTime());
    expect(gateRedirect({ session: real, onboarded: true, first: "login", pathname: "/login", next: "/plan/sign", upgrade: "1", now: NOW.getTime() })).toEqual({ pathname: "/plan/sign" });
  });

  it("says Sign in to start saving on Me", () => {
    expect(sessionLabel(preview)).toBe("Sign in to start saving");
  });

  it("is wired on Sign, Me, the gate, and hides Look around first", () => {
    expect(read("app/plan/sign.tsx")).toMatch(/upgradeHref\(/);
    expect(read("app/(tabs)/me.tsx")).toMatch(/upgradeHref\(/);
    expect(read("app/_layout.tsx")).toMatch(/upgrade/);
    expect(read("components/kobby/preview-sign-in.tsx")).toMatch(/isPreviewSession\(/);
  });
});

describe("4. The funnel is counted", () => {
  it("lists the four funnel events with fixed details", () => {
    expect(EVENT_DETAILS.sign_in).toEqual(["wallet", "email", "google", "apple", "preview"]);
    expect(EVENT_DETAILS.add_money_open).toEqual(["usdc"]);
    expect(EVENT_DETAILS.sign_open).toEqual(["funded", "unfunded"]);
    expect(EVENT_DETAILS.deposit_signed).toEqual(["trial", "first", "next"]);
  });

  it("buckets the deposit kind, never an amount", () => {
    expect([depositDetail({ trial: true, first: true }), depositDetail({ trial: false, first: true }), depositDetail({ trial: false, first: false })]).toEqual(["trial", "first", "next"]);
  });

  it("is wired where each step happens", () => {
    expect(read("lib/state/session-store.tsx")).toMatch(/track\("sign_in"/);
    expect(read("components/kobby/add-money-flow.tsx")).toMatch(/track\("add_money_open"/);
    expect(read("app/plan/sign.tsx")).toMatch(/track\("sign_open"/);
    expect(read("app/plan/sign.tsx")).toMatch(/track\("deposit_signed"/);
  });
});
