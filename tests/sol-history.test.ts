import { describe, expect, it } from "vitest";

import { DROP } from "../shared/drop-replays";
import { JAR_DISCLAIMER, JAR_WINDOW, jarWindowLine, priceRatioFor, simulateJar } from "../shared/jar";
import {
  COINGECKO_ATTRIBUTION,
  HISTORY_DAYS,
  HISTORY_WINDOWS,
  formatDay,
  historyRatio,
  windowMove,
  windowRange,
  type HistoryWindowId,
} from "../shared/sol-history";
import { SCENARIOS, SIM_DISCLAIMER, WHAT_HAPPENED, priceAt, simulate } from "../shared/strategies";

const ids: HistoryWindowId[] = ["calm", "slide", "rally", "whipsaw"];
const move = (id: HistoryWindowId) => {
  const u = HISTORY_WINDOWS[id].usd;
  return { net: u[u.length - 1] / u[0] - 1, lo: Math.min(...u) / u[0] - 1, hi: Math.max(...u) / u[0] - 1 };
};

describe("real SOL history windows", () => {
  it("are 30 consecutive CoinGecko daily closes from the bundled snapshot", () => {
    for (const id of ids) {
      const w = HISTORY_WINDOWS[id];
      expect(w.days).toHaveLength(HISTORY_DAYS);
      expect(w.usd).toHaveLength(HISTORY_DAYS);
      const i = DROP.solDaily.t.indexOf(w.start);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(w.days).toEqual(DROP.solDaily.t.slice(i, i + HISTORY_DAYS));
      expect(w.usd).toEqual(DROP.solDaily.usd.slice(i, i + HISTORY_DAYS));
      for (let k = 1; k < HISTORY_DAYS; k++) {
        const gap = (Date.parse(w.days[k]) - Date.parse(w.days[k - 1])) / 86_400_000;
        expect(gap).toBe(1);
      }
    }
  });

  it("keep the character each market label promises", () => {
    expect(Math.max(move("calm").hi, -move("calm").lo)).toBeLessThan(0.05);
    expect(move("slide").net).toBeLessThan(-0.3);
    expect(move("rally").net).toBeGreaterThan(0.3);
    expect(Math.abs(move("whipsaw").net)).toBeLessThan(0.05);
    expect(move("whipsaw").lo).toBeLessThan(-0.12);
  });

  it("drive both simulators: day 1 is 1 and later days are the real ratio", () => {
    for (const id of ids) {
      expect(priceAt(id, 1)).toBe(1);
      const w = HISTORY_WINDOWS[id];
      expect(priceAt(id, 30)).toBeCloseTo(w.usd[29] / w.usd[0], 12);
      expect(historyRatio(id, 99)).toBe(historyRatio(id, 30));
    }
    for (const weather of ["sunny", "breezy", "stormy"] as const) {
      expect(priceRatioFor(weather, 17)).toBe(historyRatio(JAR_WINDOW[weather], 17));
    }
  });

  it("labels windows with real dates, timezone independent", () => {
    expect(formatDay("2026-07-18")).toBe("Jul 18, 2026");
    expect(windowRange(HISTORY_WINDOWS.calm)).toBe("Jul 18 to Aug 16, 2026");
    expect(windowMove(HISTORY_WINDOWS.slide)).toMatch(/^SOL went from \$\d+\.\d\d to \$\d+\.\d\d \(-\d+\.\d%\), Jan 15 to Feb 13, 2026\.$/);
    for (const s of SCENARIOS) expect(s.market).toContain(windowRange(HISTORY_WINDOWS[s.id]));
    expect(jarWindowLine("stormy")).toBe(windowMove(HISTORY_WINDOWS.slide));
  });

  it("never says the prices are made up, and credits CoinGecko", () => {
    for (const text of [SIM_DISCLAIMER, JAR_DISCLAIMER, ...SCENARIOS.map((s) => s.market + s.headline)]) {
      expect(text).not.toMatch(/made-up|made up|pretend days/i);
    }
    expect(SIM_DISCLAIMER).toMatch(/CoinGecko/);
    // CoinGecko's attribution guide: one of its own phrasings, linked to its site (optional UTM).
    expect(COINGECKO_ATTRIBUTION).toEqual({ label: "Data provided by CoinGecko", url: "https://www.coingecko.com?utm_source=plunko&utm_medium=referral" });
  });

  it("jar results are deterministic", () => {
    expect(simulateJar("stormy", 100, 30)).toEqual(simulateJar("stormy", 100, 30));
  });
});

describe("outcome lines match the real replay", () => {
  const inRange = (strategy: Parameters<typeof simulate>[0], scenario: HistoryWindowId) =>
    simulate(strategy, scenario, 100).inRangeDays;

  it("calm: every shape stays in range all month", () => {
    for (const id of ["spot", "curve", "bidask", "damm-full", "damm-range"] as const) expect(inRange(id, "calm")).toBe(30);
  });
  it("slide: ranged shapes fall out; the narrow hill within the first week", () => {
    const curve = simulate("curve", "slide", 100).days.find((d) => !d.inRange);
    expect(curve?.day).toBeLessThanOrEqual(7);
    expect(inRange("damm-full", "slide")).toBe(30);
  });
  it("choppy: the dip pauses Spot and Curve for a few days; Bid-Ask and the band hold", () => {
    expect(inRange("spot", "whipsaw")).toBeGreaterThanOrEqual(25);
    expect(inRange("spot", "whipsaw")).toBeLessThan(30);
    expect(inRange("curve", "whipsaw")).toBeGreaterThanOrEqual(25);
    expect(inRange("curve", "whipsaw")).toBeLessThan(30);
    expect(inRange("bidask", "whipsaw")).toBe(30);
    expect(inRange("damm-range", "whipsaw")).toBe(30);
    expect(WHAT_HAPPENED.whipsaw.bidask).toMatch(/all month/);
  });
  it("rally: ranged shapes leave range at the top; full range keeps earning", () => {
    expect(inRange("spot", "rally")).toBeLessThan(30);
    expect(inRange("curve", "rally")).toBeLessThan(30);
    expect(inRange("damm-full", "rally")).toBe(30);
  });
});
