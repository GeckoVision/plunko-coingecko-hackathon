import { describe, expect, it } from "vitest";

import { interestLines as profileChartSeriesRaw, interestSummary } from "../shared/profile-chart";
const profileChartSeries = (e: Parameters<typeof profileChartSeriesRaw>[0], r: Parameters<typeof profileChartSeriesRaw>[1], _s: string) => profileChartSeriesRaw(e, r);
const profileChartLine = (e: Parameters<typeof interestSummary>[0], l: Parameters<typeof interestSummary>[1]) => interestSummary(e, l);

const rates = { ok: true as const, parts: { steady: { todayPct: 4.4, last90dPct: 4.4 }, higher: { todayPct: 7, last90dPct: 7 } }, readAt: "2026-12-10T07:00:00.000Z", stale: false, source: "Kamino API" as const };
const example = { kind: "monthly" as const, monthly: 84, months: 12 };

describe("the profiles chart", () => {
  it("charts the interest on top of the deposits, so the three profiles come apart", () => {
    const series = profileChartSeries(example, rates, "balanced");
    expect(series.map((s) => s.id)).toEqual(["conservative", "balanced", "aggressive"]);
    for (const line of series) expect(line.values[0]).toBe(0);
    const last = series.map((s) => s.values[s.values.length - 1]);
    expect(last[0]).toBeGreaterThan(0);
    expect(last[1]).toBeGreaterThan(last[0]);
    expect(last[2]).toBeGreaterThan(last[1]);
    // The deposits are not in the lines: each end is a small share of the $1,008 put in.
    expect(last[2]).toBeLessThan(100);
  });

  it("says what was put in and what each profile adds", () => {
    const line = profileChartLine(example, profileChartSeries(example, rates, "balanced"));
    expect(line).toMatch(/^You put in \$1,008\. On top, at past rates: Conservative \+\$\d+ · Balanced \+\$\d+ · Aggressive \+\$\d+\.$/);
  });
});
