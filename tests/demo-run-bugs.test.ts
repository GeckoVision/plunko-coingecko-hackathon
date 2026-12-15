// A real Seeker run on 13 Dec 2026 (Bolivia, English, "School costs" $600 by March 2027, Steady
// dollars, a $1 deposit from a Seed Vault wallet that also held about $2 of USDC) found these.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { APP_IDENTITY } from "../lib/wallet/types";
import { SIWS_DOMAIN } from "../lib/wallet/siws";
import { INITIAL_STATE, parseStoredState, type KobbyState } from "../lib/state/kobby-state";
import { mergeProfile, syncedView } from "../lib/state/profile-merge";
import { fxCardCurrency } from "../shared/fx";
import { walletOnlyLine } from "../shared/goal-home";
import { copyFor, type Tr } from "../shared/i18n/catalog";
import { goalMemoryReading, goalSavedUsd } from "../shared/plan";
import { depositAction, signStart } from "../shared/sign-preview";
import { simShowsReais, simulate } from "../shared/simulate";
import { depositLandedLine, firstDepositLine } from "../shared/track-copy";

const root = join(__dirname, "..");
const pt: Tr = { copy: copyFor("pt-BR"), locale: "pt-BR" };
const es: Tr = { copy: copyFor("es"), locale: "es" };
const en: Tr = { copy: copyFor("en"), locale: "en" };

describe("bug 1: the goal counts the savings fund, not the wallet", () => {
  it("a $1 deposit with $2 loose in the wallet is $1 saved", () => {
    expect(goalSavedUsd({ currency: "USD", vaultUsd: 1, higherUsd: null })).toBe(1);
    expect(goalSavedUsd({ currency: "USD", vaultUsd: 1, higherUsd: 0.5 })).toBe(1.5);
    expect(goalSavedUsd({ currency: "USD", vaultUsd: null, higherUsd: null })).toBe(0);
    expect(goalSavedUsd({ currency: "BRL", vaultUsd: 5, higherUsd: null })).toBe(0);
  });

  it("the last reading the ring falls back to counts the vaults when the reading has them", () => {
    const last = { day: "2026-12-13", savedUsd: 3, vaultUsd: 1, tokensPerShare: null, outNowUsd: null, since: null };
    expect(goalMemoryReading(last)?.savedUsd).toBe(1);
    expect(goalMemoryReading({ ...last, vaultUsd: null })?.savedUsd).toBe(3);
    expect(goalMemoryReading(null)).toBeNull();
  });

  it("the wallet cash is its own line, with its amount, before and after the first deposit", () => {
    expect(walletOnlyLine({ savedUsd: 1, firstDepositDay: "2026-12-13", vaultUsd: 1, walletUsd: 2 })).toBe("$2 more is in your wallet, not in your plan yet.");
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, vaultUsd: 0, walletUsd: 2 })).toBe("$2 is in your wallet, not in your plan yet. Your first deposit puts it to work.");
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, vaultUsd: 0, walletUsd: 0 })).toBeNull();
    expect(walletOnlyLine({ savedUsd: 0, firstDepositDay: null, vaultUsd: 0, walletUsd: 2 }, pt)).toContain("US$ 2 ");
    expect(walletOnlyLine({ savedUsd: 1, firstDepositDay: "2026-12-13", vaultUsd: 1, walletUsd: 2 }, es)).toContain("US$ 2 ");
  });

  it("the hook counts the vaults, never the wallet USDC", () => {
    const hook = readFileSync(join(root, "lib/data/use-goal-progress.ts"), "utf8");
    expect(hook).toMatch(/goalSavedUsd\(/);
    expect(hook).not.toMatch(/trackTotals\(/);
  });
});

describe("bug 2: the landed line reads right for any goal name", () => {
  it("English: plural and proper names both work", () => {
    expect(depositLandedLine({ usd: 1, part: "steady", first: true, phrase: "your school costs" })).toBe("Done. $1.00 is in the steady part. You started saving for your school costs.");
    expect(depositLandedLine({ usd: 1, part: "steady", first: true, phrase: "School costs" })).toBe("Done. $1.00 is in the steady part. You started saving for School costs.");
    expect(firstDepositLine("Lisbon", 50, 1500)).toBe("You started saving for Lisbon. $50 of $1,500 is saved in dollars.");
  });

  it("Portuguese and Spanish use the mid-sentence phrase", () => {
    expect(depositLandedLine({ usd: 1, part: "steady", first: true, phrase: pt.copy.goalPhrase.school }, pt)).toMatch(/Você começou a guardar para os custos da escola\.$/);
    expect(depositLandedLine({ usd: 1, part: "steady", first: true, phrase: es.copy.goalPhrase.school }, es)).toMatch(/Empezaste a ahorrar para tus gastos escolares\.$/);
  });
});

describe("bug 3: no empty-wallet line once a deposit landed", () => {
  it("an empty wallet after the landing is not a reason to add money first", () => {
    expect(depositAction(0, en).reason).not.toBeNull();
    expect(depositAction(0, en, { landed: true })).toEqual({ addMoneyFirst: false, reason: null });
  });
});

describe("bug 4: a Bolivia saver never sees reais or pesos", () => {
  it("the Home comparison runs only in the saver's own currency, and hides where there is no series", () => {
    expect(fxCardCurrency("BR")).toBe("brl");
    expect(fxCardCurrency("AR")).toBe("ars");
    expect(fxCardCurrency("BO")).toBeNull();
    expect(fxCardCurrency("PY")).toBeNull();
    // No country yet (a record from before the country step): the old default.
    expect(fxCardCurrency(null)).toBe("brl");
  });

  it("Simulate offers reais only to a saver in Brazil", () => {
    expect(simShowsReais("BO", true)).toBe(false);
    expect(simShowsReais("BR", false)).toBe(true);
    expect(simShowsReais(null, true)).toBe(true);
    expect(simShowsReais(null, false)).toBe(false);
  });

  it("in dollars, the digital-dollar row never talks about reais", () => {
    for (const tr of [en, pt, es]) {
      const usdc = simulate({ currency: "USD", monthly: 50, years: 1, steadyPct: null, higherPct: null, fx: null }, tr).rows.find((r) => r.id === "usdc");
      expect(usdc?.line).not.toMatch(/reais|reales/);
    }
  });
});

describe("bug 5: the language picked on this phone survives the sign-in", () => {
  const ADDR = "Eqe1TL2D4Dj6aYJHrVxF4vuHmSMyGwQQSQRurwGP1Rwm";
  const OTHER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

  it("a fresh start for a new wallet keeps the language", () => {
    const local: KobbyState = { ...INITIAL_STATE, language: "en", syncedFor: OTHER };
    expect(mergeProfile(local, null, ADDR, 1).next.language).toBe("en");
  });

  it("adopting a server copy with no language keeps this phone's pick; a server pick still wins", () => {
    const local: KobbyState = { ...INITIAL_STATE, language: "en" };
    const remote = (language: KobbyState["language"]) => ({ state: syncedView({ ...INITIAL_STATE, onboarded: true, goal: "school", language }), updatedAt: 5 });
    expect(mergeProfile(local, remote(null), ADDR, 10).next.language).toBe("en");
    expect(mergeProfile(local, remote("pt-BR"), ADDR, 10).next.language).toBe("pt-BR");
  });
});

describe("bug 6: the start option on Sign is kept", () => {
  const goal = { currency: "USD" as const, target: 600, months: 3 };

  it("a saved '$1 to try' wins over the wallet's dollars, while the trial is still offered", () => {
    const saved = { choice: "trial" as const, usd: 1 };
    expect(signStart({ walletUsdc: 3, goal, depositedUsd: null, trialVisible: true, trialSelected: true, saved }).choice).toBe("trial");
    // No longer offered: the saved trial is ignored.
    expect(signStart({ walletUsdc: 3, goal, depositedUsd: null, trialVisible: false, trialSelected: false, saved }).choice).toBe("full");
  });

  it("a saved first-step amount comes back as typed, within the cap", () => {
    expect(signStart({ walletUsdc: 3, goal, depositedUsd: null, trialVisible: true, trialSelected: true, saved: { choice: "full", usd: 2 } })).toEqual({ choice: "full", amount: 2, funded: true });
    expect(signStart({ walletUsdc: 3, goal, depositedUsd: null, trialVisible: true, trialSelected: true, saved: { choice: "full", usd: 99999 } }).amount).toBeLessThanOrEqual(500);
    expect(signStart({ walletUsdc: 3, goal, depositedUsd: null, trialVisible: true, trialSelected: true, saved: { choice: "full", usd: 99999 }, capUsd: 40 }).amount).toBe(40);
  });

  it("the store keeps it across a restart and drops a malformed one", () => {
    const kept = parseStoredState(JSON.stringify({ ...INITIAL_STATE, signStartChoice: { choice: "trial", usd: 1 } }));
    expect(kept.state.signStartChoice).toEqual({ choice: "trial", usd: 1 });
    const bad = parseStoredState(JSON.stringify({ ...INITIAL_STATE, signStartChoice: { choice: "all", usd: -1 } }));
    expect(bad.state.signStartChoice).toBeNull();
  });
});

describe("bug 7 and 8: the wallet identity is www.plunko.app, with its icon", () => {
  it("defaults the identity and the sign-in domain to www.plunko.app", () => {
    expect(APP_IDENTITY.uri).toBe("https://www.plunko.app");
    expect(SIWS_DOMAIN).toBe("www.plunko.app");
    expect(APP_IDENTITY.icon).toBe("icon.png");
  });

  it("the landing serves the app icon at /icon.png", () => {
    const site = readFileSync(join(root, "site/icon.png"));
    const app = readFileSync(join(root, "assets/images/icon.png"));
    expect(site.equals(app)).toBe(true);
  });
});

describe("money header: the reais line is for Brazil only", () => {
  it("shows reais for Brazil and before a country is picked, never for Bolivia, Paraguay or Argentina", async () => {
    const src = (await import("node:fs")).readFileSync("components/kobby/money-header.tsx", "utf8");
    expect(src).toContain('return country === null || country === "BR";');
    expect(src).toContain("showsReaisLine(country)");
    const home = (await import("node:fs")).readFileSync("app/(tabs)/index.tsx", "utf8");
    expect(home).toContain("<MoneyHeader country={state.country} />");
  });
});
