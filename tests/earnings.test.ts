import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { EARNINGS_COPY, earningsSummary, monthAtRate, plunkoRead, signedMoney, signedPct, type VaultPnl } from "../shared/earnings";
import { parseVaultPnl } from "../server/services/vault-pnl";

const AT = "2026-12-11T18:00:00.000Z";
const pnl = (part: "steady" | "higher", costBasisUsd: number, pnlUsd: number, queuedUsd = 0): VaultPnl => ({ ok: true, part, costBasisUsd, pnlUsd, queuedUsd, readAt: AT, source: "Kamino API" });
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("Kamino's per-user PnL", () => {
  it("parses the shape Kamino returns (measured 11 Dec 2026), in the vault's token (USDC), not oracle dollars", () => {
    // "Worth now" is USDC at 1:1 (vault-liquidity.ts); "usd" is oracle-priced, so mixing them made a
    // fake loss when USDC printed under $1 (audit, 12 Dec 2026). All three are read in USDC.
    const raw = {
      totalCostBasis: { usd: "100.49", sol: "0", token: "100.5" },
      totalPnl: { usd: "-0.01", sol: "0", token: "0.02" },
      queuedValue: { usd: "0.99", sol: "0", token: "1" },
    };
    expect(parseVaultPnl(raw, "steady", AT)).toEqual(pnl("steady", 100.5, 0.02, 1));
  });

  it("refuses a reply without the token figure instead of falling back to oracle dollars", () => {
    expect(() => parseVaultPnl({ totalCostBasis: { usd: "1" }, totalPnl: { usd: "0" }, queuedValue: { usd: "0" } }, "steady", AT)).toThrow();
  });

  it("refuses a reply without the fields instead of guessing zero", () => {
    expect(() => parseVaultPnl({ totalPnl: { usd: "1" } }, "steady", AT)).toThrow();
    expect(() => parseVaultPnl({ totalCostBasis: { token: "x" }, totalPnl: { token: "1" }, queuedValue: { token: "0" } }, "steady", AT)).toThrow();
    expect(() => parseVaultPnl([], "steady", AT)).toThrow();
  });
});

describe("the summary", () => {
  it("adds the parts and signs the result", () => {
    const s = earningsSummary({
      parts: [
        { part: "steady", valueUsd: 101, pnl: pnl("steady", 100, 1), rate90dPct: 4.8 },
        { part: "higher", valueUsd: 50.5, pnl: pnl("higher", 50, 0.5), rate90dPct: 8 },
      ],
      idleUsd: 1.5,
    });
    expect(s.valueUsd).toBeCloseTo(151.5);
    expect(s.putInUsd).toBe(150);
    expect(s.earnedUsd).toBeCloseTo(1.5);
    expect(s.returnPct).toBeCloseTo(1);
    expect(s.tone).toBe("gain");
    expect(s.empty).toBe(false);
  });

  it("names a loss as a loss", () => {
    const s = earningsSummary({ parts: [{ part: "higher", valueUsd: 98, pnl: pnl("higher", 100, -2), rate90dPct: null }], idleUsd: null });
    expect(s.tone).toBe("loss");
    expect(signedMoney(s.earnedUsd)).toBe("−$2");
    expect(plunkoRead(s)[0]).toMatch(/below what you put in/);
  });

  it("reads a gain under one cent either way as about even, never a loss story (audit, 12 Dec 2026)", () => {
    for (const earned of [-0.009, -0.006, 0, 0.004, 0.0099]) {
      const s = earningsSummary({ parts: [{ part: "steady", valueUsd: 10, pnl: pnl("steady", 10, earned), rate90dPct: null }], idleUsd: null });
      expect(s.tone, String(earned)).toBe("flat");
      expect(signedMoney(s.earnedUsd)).toBe("$0.00");
      const read = plunkoRead(s).join(" ");
      expect(read).toMatch(/about even/i);
      expect(read).not.toMatch(/below what you put in|loan went unpaid/);
    }
    expect(earningsSummary({ parts: [{ part: "steady", valueUsd: 10, pnl: pnl("steady", 10, -0.01), rate90dPct: null }], idleUsd: null }).tone).toBe("loss");
  });

  it("is empty only when Kamino confirms nothing was put in", () => {
    const none = earningsSummary({ parts: [{ part: "steady", valueUsd: 0, pnl: pnl("steady", 0, 0), rate90dPct: 4 }], idleUsd: 0 });
    expect(none.empty).toBe(true);
    expect(plunkoRead(none)).toEqual([]);
    const unknown = earningsSummary({ parts: [{ part: "steady", valueUsd: null, pnl: null, rate90dPct: 4 }], idleUsd: null });
    expect(unknown.empty).toBe(false);
    expect(unknown.earnedUsd).toBeNull();
  });

  it("a part Kamino could not read leaves the total unknown, never a partial sum", () => {
    const s = earningsSummary({
      parts: [
        { part: "steady", valueUsd: 10, pnl: pnl("steady", 10, 0.1), rate90dPct: 4 },
        { part: "higher", valueUsd: 5, pnl: { ok: false, reason: "down" }, rate90dPct: 8 },
      ],
      idleUsd: 0,
    });
    expect(s.earnedUsd).toBeNull();
    expect(signedMoney(s.earnedUsd)).toBe("Can't tell");
  });

  it("the queue and the monthly estimate show up in Plunko's read, as past rates", () => {
    const s = earningsSummary({ parts: [{ part: "higher", valueUsd: 1200, pnl: pnl("higher", 1190, 10, 300), rate90dPct: 8 }], idleUsd: 0 });
    const lines = plunkoRead(s);
    expect(monthAtRate(1200, 8)).toBeCloseTo(8);
    expect(lines.some((l) => /would add about \$8 a month/.test(l) && /not a promise/.test(l))).toBe(true);
    expect(lines.some((l) => /\$300 is waiting in line to come out/.test(l))).toBe(true);
    expect(lines.join(" ")).not.toMatch(/queue|vault/i);
  });

  it("formats small returns with two decimals and a real minus", () => {
    expect(signedPct(0.4237)).toBe("+0.42%");
    expect(signedPct(-1.5)).toBe("−1.50%");
    expect(signedMoney(0.001)).toBe("$0.00");
  });
});

describe("the tab", () => {
  it("sits after Ask Plunko and before Me (five tabs, 11 Dec 2026) and reads Kamino's PnL for both parts", () => {
    const layout = read("app/(tabs)/_layout.tsx");
    expect(layout.indexOf('name: "earnings"')).toBeGreaterThan(layout.indexOf('name: "ask"'));
    expect(layout.indexOf('name: "earnings"')).toBeLessThan(layout.indexOf('name: "me"'));
    const screen = read("app/(tabs)/earnings.tsx");
    expect(screen).toMatch(/vaultPnl\.useQuery\(\{ owner: owner \?\? "", part: "steady" \}/);
    expect(screen).toMatch(/vaultPnl\.useQuery\(\{ owner: owner \?\? "", part: "higher" \}/);
  });

  it("promises nothing and gives no advice", () => {
    const words = JSON.stringify(EARNINGS_COPY);
    expect(words).not.toMatch(/guarantee|\bsafe\b|advice|advisor|risk-free|\!/i);
    expect(EARNINGS_COPY.rate("4.8%")).toMatch(/past rate, not a promise/);
  });
});
