import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { HIGHER_WARNING_COPY, SHORT_GOAL_MONTHS, goalDateLine, higherWarningHref, lentOutLine, profileParam } from "../shared/higher-yield";
import { PROFILE_IDS } from "../shared/profiles";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("Before you choose Higher yield (Figma 3b)", () => {
  it("reads the lent-out share from Kamino's live figure, rounded down, and never invents one", () => {
    expect(lentOutLine({ instantUsd: 50_000, tvlUsd: 1_000_000 })).toBe(
      "About 95% of this vault is lent out right now. A withdrawal can wait in a queue until loans are repaid. Plunko cannot tell you how long.",
    );
    expect(lentOutLine({ instantUsd: 1, tvlUsd: 1_000 })).toMatch(/^About 99% /);
    expect(lentOutLine(null)).toMatch(/^Most of this vault is lent out\./);
    expect(lentOutLine({ instantUsd: 1, tvlUsd: 0 })).toMatch(/^Most of /);
  });

  it("says the goal's months and adds the Short goal pill under six months", () => {
    expect(SHORT_GOAL_MONTHS).toBe(6);
    expect(goalDateLine(2)).toEqual({ line: "Your goal date is in 2 months.", short: true });
    expect(goalDateLine(1)).toEqual({ line: "Your goal date is in 1 month.", short: true });
    expect(goalDateLine(0)).toEqual({ line: "Your goal date is this month.", short: true });
    expect(goalDateLine(6)).toEqual({ line: "Your goal date is in 6 months.", short: false });
    expect(goalDateLine(null)).toBeNull();
  });

  it("only passes a real profile id through the route", () => {
    expect(higherWarningHref("balanced")).toBe("/plan/higher?profile=balanced");
    expect(profileParam("aggressive", PROFILE_IDS)).toBe("aggressive");
    expect(profileParam("evil", PROFILE_IDS)).toBeNull();
    expect(profileParam(["balanced"], PROFILE_IDS)).toBeNull();
  });

  it("the plan screen sends any profile with a higher part through the warning before saving it", () => {
    const plan = read("app/plan/index.tsx");
    const choose = plan.slice(plan.indexOf("const choose = (selected: ProfileId) => {"));
    expect(plan.indexOf("const choose = (selected: ProfileId) => {")).toBeGreaterThan(-1);
    expect(choose.indexOf("holdsHigher(selected)")).toBeLessThan(choose.indexOf("update({ profile: selected })"));
    expect(choose).toMatch(/router\.push\(higherWarningHref\(selected\) as Href\)/);
  });

  it("the warning screen: safe choice first and primary, the higher choice disabled until ticked", () => {
    const screen = read("app/plan/higher.tsx");
    expect(screen.indexOf("HIGHER_WARNING_COPY.keep")).toBeLessThan(screen.indexOf("HIGHER_WARNING_COPY.anyway"));
    expect(screen).toMatch(/choose\("conservative", false\)/);
    expect(screen).toMatch(/variant="secondary" disabled=\{!ticked\} onPress=\{\(\) => choose\(picked, true\)\}/);
    expect(screen).toMatch(/accessibilityRole="checkbox"/);
    expect(HIGHER_WARNING_COPY.tick).toBe("I understand my money may be late for my date.");
  });

  it("Sign starts ticked only when the warning's yes arrives, and can still be unticked", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/useState\(params\.ack === "1"\)/);
    expect(sign).toMatch(/onPress=\{\(\) => onChange\(!acknowledged\)\}/);
  });
});
