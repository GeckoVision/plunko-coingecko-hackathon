import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS } from "../shared/i18n/catalog";

import { isOnboardingExempt, safeNext } from "../lib/navigation";
import { PLAN_ROUTES, REDIRECTED_ROUTES, basketHref, profileHref } from "../shared/plan";
import { PROFILE_IDS } from "../shared/profiles";
import { BASKET_IDS } from "../shared/baskets";
import { en } from "../shared/i18n/en";

describe("onboarding deep links", () => {
  it("lets shared links through before onboarding", () => {
    for (const s of ["claim", "pool", "token", "position"]) expect(isOnboardingExempt(s)).toBe(true);
    expect(isOnboardingExempt("(tabs)")).toBe(false);
    expect(isOnboardingExempt(undefined)).toBe(false);
  });

  it("honours only in-app next paths", () => {
    expect(safeNext("/sim/curve")).toBe("/sim/curve");
    expect(safeNext(["/jar"])).toBe("/jar");
    expect(safeNext("https://evil.example")).toBeNull();
    expect(safeNext("//evil.example")).toBeNull();
    expect(safeNext("/\\evil.example")).toBeNull();
    expect(safeNext("/onboarding")).toBeNull();
    expect(safeNext("/")).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});

describe("Today wallet card route", () => {
  it("opens an in-app path that safeNext accepts", async () => {
    const { WALLET_CARD_ROUTE } = await import("../lib/wallet/today-wallet");
    expect(safeNext(WALLET_CARD_ROUTE)).toBe("/pools");
  });
});

describe("buy routes", () => {
  it("every buy route has a screen file and passes safeNext", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { BUY_ROUTES } = await import("../shared/buy");
    for (const route of Object.values(BUY_ROUTES)) {
      const file = route === "/buy" ? "app/buy/index.tsx" : `app${route}.tsx`;
      expect(existsSync(join(__dirname, "..", file)), file).toBe(true);
      expect(safeNext(route)).toBe(route);
    }
  });

  it("is reachable from the wallet card, the plan's Sign step, the drop lessons and the position screen", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
    expect(read("components/kobby/wallet-card.tsx")).toMatch(/BUY_ROUTES\.index/);
    // Sign signs on the same guarded swap path the buy screens use, never a separate one.
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/kobby\.swapPrepare\.useMutation\(/);
    expect(sign).toMatch(/<TradeReview /);
    expect(read("app/lesson/[id].tsx")).toMatch(/buyRouteForLesson\(/);
    expect(read("app/position/[protocol]/[address].tsx")).toMatch(/closeHref\(/);
  });

  it("sends each drop lesson's result to the matching action, and other lessons nowhere", async () => {
    const { buyRouteForLesson, BUY_ROUTES } = await import("../shared/buy");
    expect(buyRouteForLesson("drop-weekly")).toBe(BUY_ROUTES.swap);
    expect(buyRouteForLesson("drop-pool")).toBe(BUY_ROUTES.position);
    expect(buyRouteForLesson("drop-bidask")).toBe(BUY_ROUTES.position);
    expect(buyRouteForLesson("drop-borrow")).toBe(BUY_ROUTES.index);
    expect(buyRouteForLesson("save-1")).toBeNull();
  });
});

describe("the 3-step path (9 Dec 2026 evening)", () => {
  const root = join(__dirname, "..");
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const appFiles = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? appFiles(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
    );

  it("has a screen file for every path route, and each passes safeNext", () => {
    for (const route of Object.values(PLAN_ROUTES)) {
      const file = route === "/plan" ? "app/plan/index.tsx" : `app${route}.tsx`;
      expect(existsSync(join(root, file)), file).toBe(true);
      expect(safeNext(route)).toBe(route);
    }
    // The profile and basket pages are dynamic routes with one screen file each.
    expect(existsSync(join(root, "app/profile/[id].tsx"))).toBe(true);
    expect(existsSync(join(root, "app/basket/[id].tsx"))).toBe(true);
    for (const id of PROFILE_IDS) expect(safeNext(profileHref(id))).toBe(`/profile/${id}`);
    for (const id of BASKET_IDS) expect(safeNext(basketHref(id))).toBe(`/basket/${id}`);
  });

  it("keeps the old Backtest and Check routes as redirects to the profiles, so old links do not break", () => {
    for (const route of REDIRECTED_ROUTES) {
      const code = read(`app${route}.tsx`);
      expect(code, route).toMatch(/<Redirect href=\{PLAN_ROUTES\.plan as Href\} \/>/);
      expect(code, route).not.toMatch(/useQuery|useMutation/);
    }
  });

  it("has five tabs in order: Home, Simulate, Ask Plunko, Earnings, Me (founder, 11 Dec 2026)", () => {
    const layout = read("app/(tabs)/_layout.tsx");
    // The order is the layout's; the English labels live in the catalog (shared/i18n/en.ts).
    const names = [...layout.matchAll(/\{ name: "([a-z]+)", on:/g)].map((m) => `${m[1]}:${en.tabs[m[1] as keyof typeof en.tabs].title}`);
    expect(names).toEqual(["index:Home", "simulate:Simulate", "ask:Ask Plunko", "earnings:Earnings", "me:Me"]);
    // Every tab has a spoken label, and every tab name has its screen file and nothing else sits in the bar.
    expect(layout).toMatch(/tabBarAccessibilityLabel: tabs\[t\.name\]\.a11y/);
    const tabFiles = readdirSync(join(root, "app/(tabs)")).filter((f) => f.endsWith(".tsx") && f !== "_layout.tsx").map((f) => f.replace(/\.tsx$/, ""));
    expect(new Set(tabFiles)).toEqual(new Set(["index", "simulate", "ask", "earnings", "me"]));
    expect(existsSync(join(root, "app/(tabs)/check.tsx"))).toBe(false);
  });

  it("keeps Baskets reachable from Simulate, off the tab bar", () => {
    expect(existsSync(join(root, "app/baskets.tsx"))).toBe(true);
    expect(read("app/(tabs)/simulate.tsx")).toMatch(/router\.push\("\/baskets" as Href\)/);
    expect(read("app/(tabs)/simulate.tsx")).toMatch(/SIM_COPY\.seeBaskets/);
    expect(read("app/baskets.tsx")).toMatch(/<BackButton /);
  });

  it("keeps /learn working as a redirect to Ask Plunko, and in-app links go to /ask", () => {
    const code = read("app/learn.tsx");
    expect(code).toMatch(/<Redirect href=\{"\/ask" as Href\} \/>/);
    expect(safeNext("/ask")).toBe("/ask");
    expect(safeNext("/learn")).toBe("/learn");
    for (const file of [...appFiles("app"), ...appFiles("components")]) {
      if (file === "app/learn.tsx") continue;
      expect(read(file), file).not.toMatch(/["'`]\/learn["'`]/);
    }
  });

  it("moved the pool Simulate and Check under Advanced, reached from Ask Plunko", () => {
    for (const file of ["app/advanced/index.tsx", "app/advanced/simulate.tsx", "app/advanced/check.tsx"]) {
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    const ask = read("app/(tabs)/ask.tsx");
    expect(ask).toContain('"/advanced"');
    expect(ask).toContain('"/advanced/check"');
    expect(ask).toContain("A.advancedTitle");
    expect(ask).toContain("A.links[link.key].title");
    expect(CATALOGS.en.ask.advancedTitle).toContain("Advanced: pools");
    expect(CATALOGS.en.ask.links.check.title).toBe("Check a token");
    const hub = read("app/advanced/index.tsx");
    for (const href of ["/advanced/simulate", "/jar", "/pools", "/advanced/check"]) expect(hub).toContain(`"${href}"`);
    // JitoSOL left the profiles; its swap stays reachable from Ask Plunko -> Advanced.
    expect(hub).toContain('"/buy/swap"');
  });

  it("deleted the old goal screens and kept edit", () => {
    for (const file of ["index", "options", "option/[id]", "practice", "check"]) {
      expect(existsSync(join(root, `app/goal/${file}.tsx`)), file).toBe(false);
    }
    expect(existsSync(join(root, "app/goal/edit.tsx"))).toBe(true);
  });

  it("no screen links to a route that moved or was deleted", () => {
    const stale = /["'`](\/check|\/goal|\/goal\/options|\/goal\/option\/\[id\]|\/goal\/practice|\/goal\/check)["'`]/;
    for (const file of [...appFiles("app"), ...appFiles("components"), "shared/plan.ts"]) {
      expect(read(file), file).not.toMatch(stale);
    }
  });

  it("the quickstart goes to the profiles, and Home has one Next step into the path", () => {
    expect(read("app/onboarding.tsx")).toMatch(/next \?\? PLAN_ROUTES\.plan/);
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/homePrimary\(\{ \.\.\.state, walletUsdc, vaultUsd \}, now, t\)/);
    expect(home).not.toMatch(/shared\/weather|WEATHER/);
    expect(home).not.toMatch(/AddPretendSheet|addPretend/);
  });

  it("keeps the wallet out of the path until Sign", () => {
    for (const file of ["app/onboarding.tsx", "app/plan/index.tsx", "app/profile/[id].tsx", "app/baskets.tsx", "app/basket/[id].tsx", "components/kobby/months-question.tsx", "components/kobby/profile-ui.tsx", "components/kobby/backtest-card.tsx", "components/kobby/basket-detail.tsx"]) {
      const code = read(file);
      expect(code, file).not.toMatch(/\.connect\(\)/);
      expect(code, file).not.toMatch(/router\.(push|replace)\("\/login"/);
    }
    expect(read("app/plan/sign.tsx")).toMatch(/wallet\.connect\(\)/);
  });

  it("mounts the signed goal commitment on Track", () => {
    const track = read("app/plan/track.tsx");
    expect(track).toMatch(/from "@\/components\/kobby\/goal-commitment"/);
    expect(track).toMatch(/<GoalCommitment\b/);
  });

  it("never fakes a vault deposit: Sign offers a vault only through a prepare procedure", () => {
    const sign = read("app/plan/sign.tsx");
    // Until a guarded vault prepare exists on main, a vault part says so and offers keeping USDC.
    if (!/vaultDepositPrepare/.test(sign)) {
      expect(sign).toMatch(/Coming soon: deposit into/);
      expect(sign).toMatch(/Swap SOL to USDC/);
    }
  });
});

describe("News screen", () => {
  it("the This week card opens /news, which has a screen file and passes safeNext", async () => {
    const { NEWS_ROUTE } = await import("../shared/this-week");
    expect(NEWS_ROUTE).toBe("/news");
    expect(existsSync(join(__dirname, "..", "app/news.tsx"))).toBe(true);
    expect(safeNext(NEWS_ROUTE)).toBe("/news");
    const card = readFileSync(join(__dirname, "..", "components/kobby/this-week.tsx"), "utf8");
    expect(card).toMatch(/router\.push\(NEWS_ROUTE\)/);
    expect(card).toMatch(/t\.copy\.news\.seeAll\b/);
  });

  it("the screen reads kobby.news, opens each item's publisher, and has a back arrow", () => {
    const screen = readFileSync(join(__dirname, "..", "app/news.tsx"), "utf8");
    expect(screen).toMatch(/trpc\.kobby\.news\.useQuery\(/);
    expect(screen).toMatch(/openPublisher\(link\)/);
    expect(screen).toMatch(/<BackButton /);
    expect(screen).toMatch(/"gecko", \.\.\.credits/);
  });
});
