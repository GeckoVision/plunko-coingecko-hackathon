import { describe, expect, it } from "vitest";

import { ADD_MONEY_COPY, addHeading, addWays } from "../shared/add-money";
import { BANNED, EXCLAMATION, VOICE_BANNED } from "./helpers/copy-rules";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("Add money: the way in (Figma 4a)", () => {
  it("Send USDC on Solana is the way in for every country, and before the country step", () => {
    for (const country of ["BO", "PY", "AR", "BR", "other", null] as const) {
      expect(addWays({ country }).map((w) => w.id)).toEqual(["usdc"]);
    }
  });

  it("no Pollar route and no coming-soon card (founder ruling, 11 Dec 2026)", () => {
    for (const country of ["BO", "PY", "AR", "BR", "other", null] as const) {
      for (const way of addWays({ country })) expect(JSON.stringify(way)).not.toMatch(/pollar|coming soon/i);
    }
    expect(read("components/kobby/add-money-flow.tsx")).not.toMatch(/coming soon/i);
  });

  it("the heading names the month's step and the goal, or stays plain", () => {
    expect(addHeading({ monthlyUsd: 299.2, goalPhrase: "School costs" })).toBe("Add $300 to School costs");
    expect(addHeading({ monthlyUsd: null, goalPhrase: "School costs" })).toBe("Add dollars to your own wallet");
    expect(addHeading({ monthlyUsd: 300, goalPhrase: null })).toBe("Add dollars to your own wallet");
  });

  it("the copy keeps the copy rules", () => {
    const way = ADD_MONEY_COPY.ways.usdc;
    const lines = [way.title, way.body, way.tag, ADD_MONEY_COPY.headingPlain, ADD_MONEY_COPY.screen.howToAdd, ADD_MONEY_COPY.screen.showAddress];
    for (const line of lines) {
      for (const rule of [...BANNED, ...VOICE_BANNED]) expect(line, `${line} vs ${rule}`).not.toMatch(rule);
      expect(`"${line}"`).not.toMatch(EXCLAMATION);
    }
  });

  it("the screen's one button opens Receive, which shows the wallet's own address", () => {
    const flow = read("components/kobby/add-money-flow.tsx");
    expect(flow).toMatch(/router\.push\(MONEY_ROUTES\.receive as Href\)/);
    expect(flow).toMatch(/track\("add_money_open", firstWay\)/);
  });
});
