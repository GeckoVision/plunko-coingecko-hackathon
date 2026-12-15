// The founder's Seeker walk of the live web app (9 Dec 2026): the findings and their fixes.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS } from "../shared/i18n/catalog";

import { riskiestPartId } from "../shared/best-fit";
import { PROFILE_IDS, profileSplit } from "../shared/profiles";
import { goalPhrase } from "../shared/goals";
import { goalReasons, partLabel, planLead, signSteps, signSummary, splitAmounts, splitReasons } from "../shared/plan";
import { TRUST_COPY } from "../shared/trust-copy";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : [],
  );

describe("the riskiest part is computed, never guessed", () => {
  it("orders keep < steady < higher < jitosol whatever the shares", () => {
    expect(riskiestPartId(["steady", "higher"])).toBe("higher");
    expect(riskiestPartId(["higher", "steady"])).toBe("higher");
    expect(riskiestPartId(["steady", "higher", "jitosol"])).toBe("jitosol");
    expect(riskiestPartId(["keep"])).toBe("keep");
  });
});

describe("Why this mix fits you: the bullets describe the split", () => {
  it("lists the split's reason, then one line per part, in the split's order", () => {
    const split = profileSplit("balanced");
    const lines = splitReasons(split);
    expect(lines[0]).toBe(split.why);
    expect(lines).toHaveLength(split.parts.length + 1);
    expect(lines[1]).toMatch(/^Steady dollars: .*same day/);
    expect(lines[2]).toMatch(/^Higher yield: .*queue/);
  });

  it("never describes a split with a single lending option's words", () => {
    for (const currency of ["USD", "EUR", "BRL"] as const) {
      for (const months of [null, 0, 3, 12, 30]) {
        for (const profile of [null, ...PROFILE_IDS]) {
          const lead = planLead({ currency, months }, profile);
          const all = [...lead.splitWhy, ...lead.goalWhy].join(" ");
          expect(all, `${currency} ${months} ${profile}`).not.toMatch(/Lending USDC|lent USDC/);
          // "the same day" is only ever said of Steady dollars or Ready dollars, never of the queue.
          for (const line of lead.splitWhy.slice(1)) {
            if (/same day/.test(line)) expect(line).toMatch(/^Steady dollars/);
          }
        }
      }
    }
  });

  it("ties the goal reasons to the user's answers", () => {
    // The feeling question left the path (9 Dec 2026 evening): the reasons follow the goal and the profile.
    expect(goalReasons({ currency: "USD", months: 30 }, profileSplit("balanced"))).toEqual([
      "Your goal is in dollars and is 30 months away.",
      "Part of it is in the higher-yield vault, so plan for that part to wait when you withdraw.",
    ]);
    expect(goalReasons({ currency: "USD", months: 3 }, profileSplit("conservative"))).toEqual(["Your goal is in dollars and is 3 months away."]);
    expect(goalReasons({ currency: "EUR", months: null }, profileSplit("conservative"))[0]).toBe("Your goal is in euros and has no date yet.");
  });

  it("the profile detail renders the split's bullets, not bestFit's", () => {
    const screen = read("app/profile/[id].tsx");
    expect(screen).toMatch(/const why = \[\.\.\.plan\.splitWhy, \.\.\.plan\.goalWhy\];/);
    expect(screen).not.toMatch(/plan\.why\.slice/);
  });
});

describe("Plunko advises: no 'information, not advice' anywhere a user reads", () => {
  it("is gone from every screen, component and shared copy", () => {
    const files = [...walk("app"), ...walk("components"), ...walk("shared"), ...walk("lib")];
    for (const file of files) {
      expect(read(file), file).not.toMatch(/information, not (financial )?advice|not financial advice/i);
    }
  });

  // The long closing line became the one-line trust badge (warm copy, 9 Dec 2026). The badge's
  // opened text still says whose suggestion it is, who decides, and that the past is no promise.
  it("the path screens close with the trust badge, which says Plunko suggests and you decide", () => {
    expect(TRUST_COPY.suggestion).toBe("Plunko's suggestion. Past days are not a promise. You decide, and your own wallet signs.");
    expect(TRUST_COPY.badge).toBe("Your wallet signs. Plunko never holds your money.");
    expect(TRUST_COPY.badgeMore).toMatch(/Plunko suggests a plan\. You decide\. Past days are not a promise\./);
    for (const file of ["app/plan/index.tsx", "app/profile/[id].tsx", "app/plan/sign.tsx", "app/(tabs)/index.tsx", "app/baskets.tsx", "app/basket/[id].tsx"]) {
      expect(read(file), file).toMatch(/<TrustBadge/);
    }
  });
});

describe("Higher yield takes guarded deposits", () => {
  it("is no longer labelled coming soon on the profile, its baskets and Sign", () => {
    expect(partLabel("higher")).toBe("Higher yield");
    expect(partLabel("steady")).toBe("Steady dollars");
    expect(read("app/profile/[id].tsx")).toMatch(/partLabel\(p\.id, t\)/);
    expect(read("components/kobby/basket-detail.tsx")).toMatch(/partLabel\(id, t\)/);
    expect(read("app/plan/sign.tsx")).toMatch(/partLabel\(id, t\)/);
  });

  it("is a step to sign of its own, after Steady dollars", () => {
    const amounts = splitAmounts({ parts: [{ id: "steady", pct: 70 }, { id: "higher", pct: 30 }], why: "" }, 50);
    const { steps, held } = signSteps(amounts);
    expect(steps.map((s) => s.id)).toEqual(["steady", "higher"]);
    expect(held).toEqual([]);
    expect(signSummary(amounts)).toBe("$35.00 goes to Steady dollars. $15.00 goes to Higher yield.");
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/SIGN_COPY\.next\(t\.copy\.plan\.partLabel\[steps\[index \+ 1\]\.id\]\)/);
    expect(sign).not.toMatch(/amounts\[index \+ 1\]/);
  });
});

describe("small fixes from the walk", () => {
  it("names the goal mid-sentence in lower case, or by the user's own name", () => {
    expect(goalPhrase("trip", null)).toBe("your trip");
    expect(goalPhrase("phone", null)).toBe("your phone");
    expect(goalPhrase("own", null)).toBe("your goal");
    expect(goalPhrase(null, null)).toBe("your goal");
    expect(goalPhrase("trip", "Lisbon in May")).toBe("Lisbon in May");
    expect(read("app/plan/sign.tsx")).toMatch(/goalPhrase\(state\.goal, state\.goalName, t\.copy\.goalPhrase\)/);
    expect(read("app/profile/[id].tsx")).toMatch(/goalPhrase\(state\.goal, state\.goalName\)/);
  });

  it("credits data as 'Data provided by <Provider>' everywhere", () => {
    for (const file of [...walk("app"), ...walk("components"), ...walk("shared")]) {
      expect(read(file), file).not.toMatch(/["'`>]Data: /);
    }
  });

  it("names the USDC check plainly", () => {
    expect(read("app/basket/[id].tsx")).toMatch(/label=\{P\.checkUsdc\}/);
    expect(CATALOGS.en.baskets.page.checkUsdc).toBe("Check that this is the real USDC");
    expect(read("app/basket/[id].tsx")).not.toMatch(/Check real USDC/);
  });

  it("offers Open in Phantom / Solflare where there is no wallet in this browser, on Sign and Me", () => {
    expect(read("components/kobby/wallet-status.tsx")).toMatch(/status === "unavailable" \? <OpenInWalletButtons \/>/);
    const card = read("components/kobby/wallet-card.tsx");
    expect(card).toMatch(/<OpenInWalletButtons \/>/);
    expect(card).not.toMatch(/pool positions/);
    expect(read("components/kobby/open-in-wallet.tsx")).toMatch(/openInWalletLinks\(pageUrl\)/);
  });
});
