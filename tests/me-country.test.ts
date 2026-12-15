import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { COUNTRIES } from "../shared/country";
import { ME_COUNTRY_COPY, countryCards, countrySummary, goalCurrencyRows } from "../shared/me-country";

describe("Me · Country and currency (Figma 9c)", () => {
  it("has a card per onboarding country: send USDC everywhere, and the currency shown", () => {
    const cards = countryCards();
    expect(cards.map((c) => c.id)).toEqual(COUNTRIES.map((c) => c.id));
    expect(cards.find((c) => c.id === "BR")).toMatchObject({ way: "Send USDC", tag: "Amounts also in BRL" });
    expect(cards.find((c) => c.id === "other")).toMatchObject({ way: "Send USDC", tag: "Amounts in dollars" });
    expect(JSON.stringify(cards)).not.toMatch(/Pollar|Pix/);
  });

  it("sums the country up on the Me tab", () => {
    expect(countrySummary("BO")).toBe("Bolivia · amounts also in BOB");
    expect(countrySummary("other")).toBe("Somewhere else · amounts in dollars");
    expect(countrySummary(null)).toBe(ME_COUNTRY_COPY.none);
  });

  it("lists each goal with the currency it is kept in, converting nothing", () => {
    expect(goalCurrencyRows([{ label: "School costs", currency: "USD" }])).toEqual([{ label: "School costs", value: "USD" }]);
  });

  it("the screen saves to the same country field the onboarding writes", () => {
    const screen = readFileSync("app/country.tsx", "utf8");
    expect(screen).toContain("update({ country: picked })");
    expect(readFileSync("app/(tabs)/me.tsx", "utf8")).toContain('router.push("/country")');
  });
});
