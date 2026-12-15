import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BANNED, EXCLAMATION, VOICE_BANNED, withoutComments } from "./helpers/copy-rules";

// Founder ruling 8 Dec 2026: Plunko may name the best fit for a goal. It still never calls an
// option safe or guaranteed, and never shows the "14%" crypto figure no measured source supports.
const FILES = [
  "app/goal/edit.tsx",
  "app/onboarding.tsx",
  "shared/onboarding.ts",
  "shared/goal-amount.ts",
  "components/kobby/welcome-preview.tsx",
  "shared/welcome-example.ts",
  "app/(tabs)/index.tsx",
  "components/kobby/goal-ring.tsx",
  "components/kobby/wallet-status.tsx",
  "lib/wallet/today-wallet.ts",
  // The one path (9 Dec 2026): plan, backtest, check, sign, track, and their shared rules.
  // Add money: the flow and its copy.
  "components/kobby/add-money-flow.tsx",
  "shared/add-money.ts",
  "app/money/add.tsx",
  "app/money/receive.tsx",
  "app/plan/index.tsx",
  "app/plan/backtest.tsx",
  "app/plan/check.tsx",
  // The 3-step journey (9 Dec 2026 evening): quickstart, profiles, their detail, baskets.
  "app/profile/[id].tsx",
  "app/baskets.tsx",
  "app/basket/[id].tsx",
  "components/kobby/profile-ui.tsx",
  "components/kobby/months-question.tsx",
  "components/kobby/backtest-card.tsx",
  "components/kobby/basket-detail.tsx",
  "shared/profiles.ts",
  // The decision-first plan screen (UX review, 11 Dec 2026): the suggestion card and its words.
  "components/kobby/suggestion-card.tsx",
  "shared/plan-suggestion.ts",
  "shared/baskets.ts",
  "app/plan/sign.tsx",
  "app/plan/track.tsx",
  "components/kobby/plan-ui.tsx",
  "shared/plan.ts",
  // The user in control (9 Dec 2026): the landed moment, the receipts and what the phone remembers.
  "components/kobby/moment-card.tsx",
  "components/kobby/receipts-card.tsx",
  "shared/memory.ts",
  "components/kobby/sign-cards.tsx",
  "components/kobby/dream-header.tsx",
  "shared/sign-preview.ts",
  "app/advanced/index.tsx",
  "components/kobby/goal-ui.tsx",
  "shared/goals.ts",
  "shared/best-fit.ts",
  "shared/drop-replays.ts",
  // The buy flow: swap, open, close, and the review that gates the wallet.
  "app/buy/index.tsx",
  "app/buy/swap.tsx",
  "app/buy/position.tsx",
  "app/buy/close.tsx",
  "components/kobby/trade-review.tsx",
  "components/kobby/vault-review.tsx",
  "shared/vault.ts",
  "components/kobby/buy-ui.tsx",
  "components/kobby/wallet-card.tsx",
  "shared/buy.ts",
  // Sign-in: the login screen, its options, email sign-in, the Me tab and their copy.
  "app/login.tsx",
  "app/(tabs)/me.tsx",
  "components/kobby/login-options.tsx",
  "components/kobby/login-options.native.tsx",
  "components/kobby/email-sign-in.tsx",
  "shared/login-copy.ts",
  "lib/state/session.ts",
  // On-chain badges: the card on Me and Track, and its words.
  "components/kobby/onchain-badges.tsx",
  "shared/onchain-badges.ts",
  // Off the path, still read by savers (9 Dec 2026): Learn, the lessons, Advanced, token and pool screens.
  "app/(tabs)/ask.tsx",
  "app/lesson/[id].tsx",
  "shared/lessons.ts",
  "components/kobby/learn-ui.tsx",
  "app/advanced/check.tsx",
  "app/advanced/simulate.tsx",
  "app/token/[mint].tsx",
  "app/pool/[address].tsx",
  "app/pools.tsx",
  // CoinGecko's price on the baskets screens (9 Dec 2026), and its words.
  "components/kobby/usdc-today.tsx",
  "shared/usdc-today.ts",
  // The Simulate tab (11 Dec 2026): "What if you had saved before?" and its arithmetic and words.
  "app/(tabs)/simulate.tsx",
  "shared/simulate.ts",
];

describe("Goals copy", () => {
  for (const file of FILES) {
    it(`${file} carries no advice words, no 14% and no sorting`, () => {
      const code = withoutComments(readFileSync(join(__dirname, "..", file), "utf8"));
      for (const pattern of BANNED) expect(code, `${file} matches ${pattern}`).not.toMatch(pattern);
    });
  }

  it("renders the plan's parts in the split's own order, never re-sorted", () => {
    for (const file of ["app/profile/[id].tsx", "app/plan/track.tsx"]) {
      const code = readFileSync(join(__dirname, "..", file), "utf8");
      expect(code).toMatch(/plan\.split\.parts\.map\(/);
    }
  });

  it("names the app Plunko on the new path screens", () => {
    for (const file of ["app/onboarding.tsx", "app/(tabs)/index.tsx", "app/plan/index.tsx", "app/profile/[id].tsx", "app/baskets.tsx", "app/basket/[id].tsx", "app/plan/sign.tsx", "app/plan/track.tsx"]) {
      const code = withoutComments(readFileSync(join(__dirname, "..", file), "utf8"));
      // The name is in the file, or in the shared copy it renders (the trust badge, TRUST_COPY, plainError).
      expect(code, file).toMatch(/Plunko|<TrustBadge|TRUST_COPY\.signer|plainError\(|ONBOARDING_COPY/);
      expect(code, file).not.toMatch(/\bKobby\b/);
    }
  });

  // The rename (9 Dec 2026): every string a user reads says Plunko. Code names (useKobby,
  // KobbyBubble, components/kobby/*, kobby:state:v1, the kobby.* router) keep the old name, and
  // \bKobby\b skips them: an identifier runs on into the next word, and paths and keys are lowercase.
  it("never says Kobby in user-facing copy", () => {
    const root = join(__dirname, "..");
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
      );
    const files = new Set([...FILES, ...walk("app"), ...walk("components/kobby"), ...walk("shared"), ...walk("lib/wallet"), ...walk("server")]);
    for (const file of files) {
      const code = withoutComments(readFileSync(join(root, file), "utf8"));
      expect(code, file).not.toMatch(/\bKobby\b/);
    }
  });

  it("keeps the voice rules in every file a user's words come from", () => {
    const root = join(__dirname, "..");
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
      );
    const files = new Set([...FILES, ...walk("app"), ...walk("components/kobby"), ...walk("shared")]);
    expect(files.size).toBeGreaterThan(80);
    for (const file of files) {
      // Two older lines off the path use the words to refuse them, and stay: "Plunko never calls a
      // position safe or guaranteed" and "That is not a guarantee or a recommendation." The weekly
      // brief (shared/market-brief) names a kind of cryptography, "quantum-safe": a technical term,
      // not a promise about anyone's money.
      const code = withoutComments(readFileSync(join(root, file), "utf8")).replace(/never calls a position safe or guaranteed|not a guarantee or a recommendation|quantum-safe cryptography/g, "");
      for (const pattern of VOICE_BANNED) expect(code, `${file} matches ${pattern}`).not.toMatch(pattern);
    }
    // The new copy modules and the screens they feed carry no exclamation mark.
    for (const file of ["shared/dream.ts", "shared/track-copy.ts", "shared/onboarding.ts", "shared/trust-copy.ts", "shared/mix.ts", "shared/reais.ts", "shared/login-copy.ts", "components/kobby/welcome-preview.tsx", "shared/usdc-today.ts", "components/kobby/usdc-today.tsx", "shared/simulate.ts", "app/(tabs)/simulate.tsx", "app/(tabs)/ask.tsx"]) {
      expect(withoutComments(readFileSync(join(root, file), "utf8")), file).not.toMatch(EXCLAMATION);
    }
  });

  it("catches each banned phrase when it appears in copy, and leaves code names alone", () => {
    const hit = (text: string) => VOICE_BANNED.some((pattern) => pattern.test(text));
    for (const bad of [
      '"Your money is safe with Plunko."',
      '"Guaranteed to reach Lisbon by June."',
      '"A risk-free way to save."',
      '"The steady part is rated low risk."',
      '"A low-risk vault."',
      '"Low risk, steady return."',
      '"An audited vault."',
      '"Institutional-grade yield."',
      '"The savings layer for your goal."',
      '"Instant withdrawals."',
      "<Text>Instant now</Text>",
      '"Information, not advice."',
      '"Not a forecast or advice."',
      '"Mint your badge token."',
      '"Zero fees."',
      '"We partner with CoinGecko."',
      '"Our app is in collaboration with CoinGecko to provide prices."',
      '"CoinGecko is our official data partner."',
      '"CoinGecko recommends Plunko."',
      '"Together with CoinGecko, we show prices."',
      '"Endorsed by CoinGecko."',
      '"Beat the bank."',
      '"Withdraw any time."',
      '"Lock in your rate."',
      '"You missed November. You are behind."',
    ]) {
      expect(hit(bad), bad).toBe(true);
    }
    for (const fine of [
      "const instant = liveInstantNow(id, usd, reading);",
      "reading.instantUsd",
      '"Of $1,000, about $700 could come out instantly now."',
      '"Plunko fee: $0."',
      '"Lower risk, earns less"',
      '"Badge earned: First deposit."',
      '"No deposit through Plunko in November. What you saved is still there."',
      "import { SafeAreaView } from \"react-native-safe-area-context\";",
    ]) {
      expect(hit(fine), fine).toBe(false);
    }
    expect(EXCLAMATION.test('"Lisbon is saved!"')).toBe(true);
    expect(EXCLAMATION.test("if (a !== b) return;")).toBe(false);
  });

  it("keeps the onboarding words in shared copy, and they say Plunko", () => {
    const copy = withoutComments(readFileSync(join(__dirname, "..", "shared/onboarding.ts"), "utf8"));
    expect(copy).toMatch(/Plunko/);
    expect(copy).not.toMatch(/\bKobby\b/);
  });

  it("names the product Plunko AI in the app config and the wallet identity", () => {
    for (const file of ["app.config.ts", "lib/wallet/types.ts", "components/kobby/ui.tsx"]) {
      expect(readFileSync(join(__dirname, "..", file), "utf8"), file).toMatch(/Plunko AI/);
    }
  });

  it("renders the three buy actions in their declared order, never re-sorted", () => {
    const code = readFileSync(join(__dirname, "..", "app/buy/index.tsx"), "utf8");
    expect(code).toMatch(/BUY_ACTIONS\.map\(/);
  });
});
