import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { creditsFromUrls, dataCreditLine, DATA_SOURCES } from "../shared/attribution";
import { DATASET_META } from "../shared/kobby";
import { BACKTEST_SOURCES, PATH_STAGES, backtestCredits, pathStepLabel } from "../shared/plan";
import { nothingSentLine, plainError } from "../shared/plain-error";
import { trustLineFor } from "../shared/trust-copy";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("plain errors", () => {
  it("say what failed in plain words and keep the raw message for Details", () => {
    const failed = plainError("read your wallet", new Error("TRPCClientError: fetch failed: Failed to fetch"));
    expect(failed.line).toBe("Plunko couldn't read your wallet right now. The connection dropped. Check your internet and try again.");
    expect(failed.detail).toBe("TRPCClientError: fetch failed: Failed to fetch");
    expect(plainError("run the backtest", new Error("HTTP 429 Too Many Requests")).line).toMatch(/busy\. Try again in a minute\.$/);
    expect(plainError("run the backtest", { message: "Unexpected token < in JSON" }).line).toBe("Plunko couldn't run the backtest right now. Try again in a minute.");
    expect(plainError("prepare the swap", null, { beforeSend: true })).toEqual({
      line: "Plunko couldn't prepare the swap right now. Try again in a minute. Nothing was sent.",
      detail: null,
    });
  });

  it("end a refusal with Nothing was sent. exactly once", () => {
    expect(nothingSentLine("The quote moved")).toBe("The quote moved. Nothing was sent.");
    expect(nothingSentLine("The quote moved. Nothing was sent.")).toBe("The quote moved. Nothing was sent.");
    expect(nothingSentLine("x. Nothing was signed or sent.")).toBe("x. Nothing was sent.");
    expect(nothingSentLine("")).toBe("Plunko couldn't prepare this. Nothing was sent.");
  });

  it("is what the path screens show instead of a raw error.message", () => {
    for (const file of ["app/plan/sign.tsx", "app/plan/track.tsx", "components/kobby/backtest-card.tsx"]) {
      const code = read(file);
      expect(code, file).toMatch(/plainErrorT?\(/);
      expect(code, file).not.toMatch(/\{(prepare|query)\.error\.message\}/);
    }
  });

  it("announces errors and refusals on Sign, Track and the past-days chart to a screen reader, and Track can retry its wallet read", () => {
    expect(read("components/kobby/plan-ui.tsx")).toMatch(/export function ErrorNote[\s\S]*accessibilityLiveRegion="polite"/);
    for (const file of ["app/plan/sign.tsx", "app/plan/track.tsx", "components/kobby/backtest-card.tsx"]) expect(read(file), file).toMatch(/<ErrorNote /);
    expect(read("app/plan/track.tsx")).toMatch(/onRetry=\{\(\) => void funds\.refetch\(\)\}/);
  });
});

describe("the path's step count", () => {
  it("counts the three stages a user sees: Connect is a card inside Sign, Track is the Goal tab's progress view", () => {
    expect(PATH_STAGES).toEqual(["Goal", "Plan", "Sign"]);
    expect(pathStepLabel("Plan")).toBe("Step 2 of 3 · Plan");
    expect(pathStepLabel("Sign")).toBe("Step 3 of 3 · Sign");
  });

  it("puts each stage on exactly one screen", () => {
    const screens: Record<string, string> = {
      Goal: "app/onboarding.tsx",
      Plan: "app/plan/index.tsx",
      Sign: "app/plan/sign.tsx",
    };
    // The Goal screen also says which of its three quickstart screens is showing.
    for (const stage of PATH_STAGES) expect(read(screens[stage]), stage).toContain(stage === "Goal" ? `<PathStep stage="Goal" screen={stage} />` : `<PathStep stage="${stage}" />`);
    expect(read("app/plan/track.tsx")).not.toMatch(/<PathStep /);
    expect(read("components/kobby/plan-ui.tsx")).not.toMatch(/Step \{step\} of 6/);
  });
});

describe("attribution", () => {
  // CoinGecko's attribution guide (9 Dec 2026): its own phrasing, linked (optional UTM), and its
  // on-chain endpoints credited to GeckoTerminal. Never credit CoinGecko for another provider.
  it("credits each source by name, linked to its site, in CoinGecko's own words", () => {
    expect(DATA_SOURCES.coingecko).toEqual({ name: "CoinGecko", url: "https://www.coingecko.com?utm_source=plunko&utm_medium=referral" });
    expect(DATA_SOURCES.geckoterminal).toEqual({ name: "GeckoTerminal (CoinGecko API)", url: "https://www.geckoterminal.com?utm_source=plunko&utm_medium=referral" });
    expect(dataCreditLine(["coingecko"])).toBe("Data provided by CoinGecko");
    expect(dataCreditLine(["geckoterminal"])).toBe("On-chain data provided by GeckoTerminal (CoinGecko API)");
    expect(dataCreditLine(["kamino", "geckoterminal", "kamino"])).toBe("Data provided by Kamino. On-chain data provided by GeckoTerminal (CoinGecko API)");
    expect(BACKTEST_SOURCES).toEqual(["coingecko", "kamino", "bcb"]);
  });

  it("credits a backtest only for the sources it read", () => {
    const at = "2026-12-09T00:00:00Z";
    const kamino = { label: "Kamino Earn vault", url: "https://api.kamino.finance/kvaults/vaults/x/metrics/history", fetchedAt: at };
    const gecko = { label: "CoinGecko solana", url: "https://www.coingecko.com/en/coins/solana", fetchedAt: at };
    const bcb = { label: "BCB CDI", url: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados", fetchedAt: at };
    expect(backtestCredits({ sources: [kamino] })).toEqual(["kamino"]);
    expect(backtestCredits({ sources: [kamino, gecko] })).toEqual(["coingecko", "kamino"]);
    expect(backtestCredits({ sources: [bcb, kamino] })).toEqual(["kamino", "bcb"]);
    // A look-alike host is not the provider.
    expect(creditsFromUrls(["https://coingecko.com.evil.example/x", "not a url"])).toEqual([]);
  });

  it("credits CoinGecko's on-chain data to GeckoTerminal, without hinting at a partnership", () => {
    expect(DATASET_META.coinGeckoAttribution).toMatch(/^On-chain data provided by GeckoTerminal/);
    expect(DATASET_META.coinGeckoAttribution).not.toMatch(/published by|partner|official/i);
    for (const file of ["app/pool/[address].tsx", "app/advanced/check.tsx"]) {
      expect(read(file), file).toMatch(/<DataCredits sources=\{\["geckoterminal"\]\}/);
    }
    expect(trustLineFor([{ label: "Token prices via Meteora DLMM data (on-chain data provided by GeckoTerminal)" }])).toBe("Verified via GeckoTerminal & Meteora");
  });

  it("uses one component, and the old 'Data powered by' wording is gone", () => {
    expect(read("components/kobby/backtest-card.tsx")).toMatch(/<BacktestCredits sources=\{backtestCredits\(result\)\}/);
    expect(read("app/plan/track.tsx")).toMatch(/<DataCredits sources=\{\["coingecko"\]\}/);
    expect(read("components/kobby/trade-review.tsx")).toMatch(/<DataCredits sources=\{\["coingecko"\]\}/);
    for (const file of ["components/kobby/trade-review.tsx", "components/kobby/trust.tsx"]) {
      expect(read(file), file).not.toMatch(/powered by|coingecko\.com\/en\/api/i);
    }
    expect(read("components/kobby/trust.tsx")).toMatch(/minHeight: 44/);
  });
});
