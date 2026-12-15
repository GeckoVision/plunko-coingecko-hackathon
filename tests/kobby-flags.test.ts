import { describe, expect, it } from "vitest";

import { symbolSkeleton, hasUnusualLetters } from "../shared/confusables";
import { KNOWN_ISSUERS, knownIssuerForMint } from "../shared/knownIssuers";
import {
  DATASET_META,
  POOLS,
  authorityDisplay,
  poolFeeLabel,
  poolFlags,
  poolLiquidity,
  poolSubtitle,
  poolVerdict,
  tokenFlags,
  tokenVerdict,
  type PoolGuide,
  type TokenFacts,
} from "../shared/kobby";

function pool(prefix: string): PoolGuide {
  const found = POOLS.find((candidate) => candidate.address.startsWith(prefix));
  if (!found) throw new Error(`pool ${prefix} missing from the snapshot`);
  return found;
}

function facts(overrides: Partial<TokenFacts>): TokenFacts {
  return {
    mint: "Fake1111111111111111111111111111111111111111",
    symbol: "FAKE",
    mintAuthority: "none",
    freezeAuthority: "none",
    extensions: "none",
    listed: true,
    trustScore: 90,
    top10Pct: 20,
    lookalikeCount: 0,
    ...overrides,
  };
}

describe("known issuers", () => {
  it("lists the ten mints checked on mainnet", () => {
    expect(KNOWN_ISSUERS).toHaveLength(10);
    expect(knownIssuerForMint("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")?.issuer).toBe("Circle");
  });

  it("SOL / USDC is not 'Worth a closer look' just because USDC is regulated", () => {
    const solUsdc = pool("5rCf1D");
    const flags = poolFlags(solUsdc);
    expect(flags.filter((flag) => flag.tone === "watch")).toEqual([]);
    expect(poolVerdict(solUsdc).label).not.toBe("Worth a closer look");
    const usdc = flags.find((flag) => flag.key === "USDC-issuer");
    expect(usdc?.tone).toBe("info");
    expect(usdc?.detail).toBe(
      "Circle can mint and freeze USDC. That is normal for a regulated stablecoin.",
    );
    const copies = flags.filter((flag) => flag.key.endsWith("-lookalike"));
    expect(copies.every((flag) => flag.tone === "info")).toBe(true);
    expect(copies[0]?.detail).toContain("this is the original mint");
    const solTop10 = flags.find((flag) => flag.key === "SOL-concentration");
    expect(solTop10?.tone).toBe("info");
    expect(solTop10?.detail).toContain("program vaults");
  });

  it("never calls a known issuer safe", () => {
    for (const candidate of POOLS) {
      for (const flag of poolFlags(candidate)) {
        expect(`${flag.label} ${flag.detail}`.toLowerCase()).not.toMatch(/\bsafe\b/);
      }
    }
  });

  it("describes a stake pool mint authority as the program that mints it", () => {
    const jito = pool("BoeMUk");
    const flag = poolFlags(jito).find((candidate) => candidate.key === "JitoSOL-issuer");
    expect(flag?.tone).toBe("info");
    expect(flag?.detail).toBe("The stake pool program mints JitoSOL when SOL is staked.");
  });

  it("keeps an authority the issuer is not expected to hold as a watch flag", () => {
    const jitoMint = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";
    const flags = tokenFlags(
      facts({ mint: jitoMint, symbol: "JitoSOL", mintAuthority: "set", freezeAuthority: "set" }),
    );
    expect(flags.find((flag) => flag.key === "JitoSOL-freeze")?.tone).toBe("watch");
    expect(flags.find((flag) => flag.key === "JitoSOL-mint")).toBeUndefined();
  });

  it("keeps the real flags: JupSOL trust 70.9 and cbBTC top-10 55.8%", () => {
    expect(poolVerdict(pool("5cvcHr")).label).toBe("Worth a closer look");
    expect(poolFlags(pool("5cvcHr")).find((flag) => flag.key === "JupSOL-trust")?.tone).toBe(
      "watch",
    );
    expect(poolFlags(pool("7ubS3G")).find((flag) => flag.key === "cbBTC-concentration")?.tone).toBe(
      "watch",
    );
  });

  it("keeps the lookalike count a watch flag on a non-canonical mint", () => {
    const flags = tokenFlags(facts({ symbol: "SOL", lookalikeCount: 2 }));
    expect(flags.find((flag) => flag.key === "SOL-lookalike")?.tone).toBe("watch");
  });
});

describe("homoglyph tickers", () => {
  it("folds Armenian, Cyrillic and Cherokee letters to Latin", () => {
    expect(symbolSkeleton("ՍЅᎠТ")).toBe("USDT");
    expect(symbolSkeleton("usdc")).toBe("USDC");
    expect(symbolSkeleton("ЅОL")).toBe("SOL");
    expect(hasUnusualLetters("ՍЅᎠТ")).toBe(true);
    expect(hasUnusualLetters("JitoSOL")).toBe(false);
  });

  it("flags the real 'USDT / USDT' pool as not USDT", () => {
    const fake = pool("EDJdCN");
    const flags = poolFlags(fake);
    const impostor = flags.filter((flag) => flag.key.endsWith("-impersonation"));
    expect(impostor).toHaveLength(2);
    for (const flag of impostor) {
      expect(flag.tone).toBe("watch");
      expect(flag.label).toBe(
        "This is not USDT. Its name uses look-alike letters. Real USDT is Es9v…wNYB.",
      );
    }
    expect(poolVerdict(fake).label).toBe("Worth a closer look");
  });

  it("flags any non-ASCII letter in a symbol", () => {
    const flags = tokenFlags(facts({ symbol: "Bönk" }));
    expect(flags.find((flag) => flag.key === "Bönk-unusual")?.label).toBe(
      "This name uses unusual letters",
    );
  });

  it("does not flag the canonical mint as an impostor", () => {
    const flags = tokenFlags(
      facts({ mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT" }),
    );
    expect(flags.find((flag) => flag.key.endsWith("-impersonation"))).toBeUndefined();
  });

  it("shows the short mint next to each symbol", () => {
    expect(poolSubtitle(pool("EDJdCN")).tokens).toBe("ՍЅᎠТ 8dus…DzFv · ՍЅᎠТ 6FUs…uJjD");
  });
});

describe("authority display", () => {
  it("never shows an unknown authority as switched off", () => {
    expect(authorityDisplay(null).label).toBe("Can't tell");
    expect(authorityDisplay(undefined).label).toBe("Can't tell");
    expect(authorityDisplay("none").label).toBe("Switched off");
    expect(authorityDisplay("set").label).toBe("Still on");
  });

  it("verdict and rows agree: one rule set", () => {
    const missing = facts({ mintAuthority: null, freezeAuthority: null, top10Pct: null });
    expect(tokenVerdict(missing).label).toBe("Some checks we can't tell");
    const concentrated = facts({ top10Pct: 80 });
    expect(tokenVerdict(concentrated).label).toBe("Worth a closer look");
    // a known issuer's authority is a fact, not a watch flag, on the token page too
    const usdc = facts({
      mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      symbol: "USDC",
      mintAuthority: "set",
      freezeAuthority: "set",
      lookalikeCount: 1,
    });
    expect(tokenVerdict(usdc).label).toBe("No red flags found");
  });
});

describe("Token-2022 extensions", () => {
  it("raises a watch flag per risky extension with a plain meaning", () => {
    const flags = poolFlags(pool("8Md1op")).filter((flag) => flag.key.startsWith("SPCX-ext-"));
    const keys = flags.map((flag) => flag.key).sort();
    expect(keys).toEqual(
      [
        "SPCX-ext-defaultAccountState",
        "SPCX-ext-pausableConfig",
        "SPCX-ext-permanentDelegate",
        "SPCX-ext-transferHook",
      ].sort(),
    );
    for (const flag of flags) {
      expect(flag.tone).toBe("watch");
      expect(flag.detail.length).toBeGreaterThan(10);
    }
  });

  it("raises transferFeeConfig and nonTransferable", () => {
    const flags = tokenFlags(facts({ extensions: "transferFeeConfig, nonTransferable" }));
    expect(flags.map((flag) => flag.key)).toEqual(
      expect.arrayContaining(["FAKE-ext-transferFeeConfig", "FAKE-ext-nonTransferable"]),
    );
  });

  it("does not flag metadata extensions or an empty string", () => {
    expect(tokenFlags(facts({ extensions: "metadataPointer, tokenMetadata" }))).toEqual([]);
    expect(tokenFlags(facts({ extensions: "" }))).toEqual([]);
  });
});

describe("pool numbers", () => {
  it("labels a DAMM v2 fee as the starting fee", () => {
    expect(poolFeeLabel(pool("3Uq381"))).toEqual({
      label: "Starting fee",
      value: "99.00%",
      note: "may lower over time",
    });
    expect(poolFeeLabel(pool("5rCf1D")).label).toBe("Base fee");
  });

  it("treats an implausible liquidity figure as can't tell", () => {
    const slusd = poolLiquidity(pool("3sN82C"));
    expect(slusd.value).toBeNull();
    expect(slusd.note).toBe("the listed value looks wrong");
    expect(poolLiquidity(pool("5rCf1D")).value).toBeCloseTo(2171398.97, 2);
    expect(poolLiquidity({ liquidityUsd: 6e9, volume24hUsd: 5e9 }).value).toBeNull();
    expect(poolLiquidity({ liquidityUsd: 1e6, volume24hUsd: 50 }).value).toBeNull();
    const slusdFlags = poolFlags(pool("3sN82C"));
    expect(slusdFlags.find((flag) => flag.key === "pool-liquidity")?.tone).toBe("unknown");
  });

  it("tells sibling pools apart by bin step and address", () => {
    const siblings = POOLS.filter(
      (candidate) => candidate.pair === "SOL / USDC" && candidate.protocol === "DLMM",
    );
    expect(siblings.length).toBe(4);
    const lines = siblings.map((candidate) => poolSubtitle(candidate).identity);
    expect(new Set(lines).size).toBe(4);
    expect(lines[0]).toBe("Bin step 4 · pool 5rCf…QZtW".replace("QZtW", siblings[0].address.slice(-4)));
  });

  it("says 'as of' the built date on snapshot facts", () => {
    const flag = poolFlags(pool("7ubS3G")).find((candidate) => candidate.key === "cbBTC-concentration");
    expect(flag?.label).toContain("as of Dec 5, 2026");
    expect(DATASET_META.builtAt.startsWith("2026-12-05")).toBe(true);
  });
});
