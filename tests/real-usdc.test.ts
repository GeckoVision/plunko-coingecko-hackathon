import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LOOKALIKES } from "../shared/kobby";
import { LOOKALIKE_DATASET, RANK_NOTE, copyLine, realUsdcCheck, realUsdcLine, realUsdcMintLine } from "../shared/real-usdc";
import { USDC_MINT } from "../shared/trade";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("Is this the real USDC? (Gecko dataset seeker-lookalikes)", () => {
  const check = realUsdcCheck();

  it("finds the real USDC and every other token named USDC in the bundled dataset", () => {
    expect(check).not.toBeNull();
    expect(check!.real.mint).toBe(USDC_MINT);
    expect(check!.copies.every((token) => token.mint !== USDC_MINT)).toBe(true);
    expect(check!.total).toBe(LOOKALIKES.filter((row) => row.searchedSymbol === "USDC").length);
    expect(LOOKALIKE_DATASET).toEqual({ name: "seeker-lookalikes", builtAt: "2026-12-05T04:38:34Z" });
  });

  it("says it in one line, with the short mint and what rank means", () => {
    expect(realUsdcLine(check!)).toBe(
      `Real USDC: listed on CoinGecko, rank 1 of ${check!.total} by name; ${check!.copies.length} other token${check!.copies.length === 1 ? " uses" : "s use"} the name USDC on Solana.`,
    );
    expect(realUsdcMintLine(check!)).toBe("Real USDC is EPjF…Dt1v. Check your wallet shows the same address.");
    expect(copyLine(check!.copies[0])).toMatch(/^USDC · \w{4}…\w{4} · (not )?listed on CoinGecko$/);
    expect(RANK_NOTE).toMatch(/not CoinGecko's market rank/);
  });

  it("answers nothing rather than guessing when the real mint is missing", () => {
    expect(realUsdcCheck(LOOKALIKES.filter((row) => row.mint !== USDC_MINT))).toBeNull();
  });

  it("shows on the Baskets tab and on Sign before any deposit, credited to GeckoTerminal with the dataset date", () => {
    expect(read("app/baskets.tsx")).toMatch(/<RealUsdcCheck \/>/);
    const sign = read("app/plan/sign.tsx");
    expect(sign.indexOf("<RealUsdcCheck />")).toBeGreaterThan(0);
    expect(sign.indexOf("<RealUsdcCheck />")).toBeLessThan(sign.indexOf("<GoalCommitment"));
    const card = read("components/kobby/real-usdc.tsx");
    expect(card).toMatch(/<DataCredits sources=\{\["geckoterminal"\]\} detail=\{W\.dataset\(LOOKALIKE_DATASET\.name, stampLabel\(LOOKALIKE_DATASET\.builtAt/);
    expect(card).toMatch(/title=\{W\.seeCopies\}/);
  });
});
