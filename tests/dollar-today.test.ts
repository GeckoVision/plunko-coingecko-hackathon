import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { DEFAULT_WINDOW_DAYS, dollarToday, dollarTodayLines, goalStartDay } from "../shared/dollar-today";

const tr = (locale: "en" | "pt-BR" | "es") => ({ locale, copy: copyFor(locale) }) as never;
const history = [
  { day: "2026-10-01", rate: 5.0 },
  { day: "2026-11-02", rate: 5.2 },
  { day: "2026-11-12", rate: 5.3 },
  { day: "2026-12-10", rate: 5.4 },
];

describe("Dollar today", () => {
  it("shows a dollar goal in reais and the move since the goal started, dated by the reading used", () => {
    const result = dollarToday({ currency: "USD", target: 600, vs: "brl", rate: 5.4, history, startDay: "2026-11-05", today: "2026-12-13" });
    expect(result?.target).toEqual({ kind: "usd", usd: 600, local: 3240 });
    expect(result?.move?.sinceDay).toBe("2026-11-02");
    expect(result?.move?.pct).toBeCloseTo((5.4 / 5.2 - 1) * 100, 6);
    const lines = dollarTodayLines(result!, tr("pt-BR"));
    expect(lines[0]).toBe("Sua meta de US$ 600 é cerca de R$ 3.240 hoje.");
    expect(lines[1]).toBe("Desde 2 de nov, o dólar subiu 3,8% frente ao real.");
    expect(lines[2]).toBe("Isso é o passado, não uma promessa.");
  });

  it("with no start, measures the last 30 days", () => {
    const result = dollarToday({ currency: "USD", target: 600, vs: "brl", rate: 5.4, history, startDay: null, today: "2026-12-13" });
    expect(DEFAULT_WINDOW_DAYS).toBe(30);
    expect(result?.move?.sinceDay).toBe("2026-11-12");
    expect(dollarTodayLines(result!, tr("en"))[1]).toBe("Since 12 Nov, the dollar went up 1.9% against the real.");
  });

  it("says down and about the same, never a forecast", () => {
    const down = dollarToday({ currency: "USD", target: null, vs: "ars", rate: 900, history: [{ day: "2026-11-01", rate: 1000 }, { day: "2026-12-01", rate: 950 }], startDay: null, today: "2026-12-13" });
    expect(dollarTodayLines(down!, tr("es"))[0]).toMatch(/^Desde el .+, el dólar bajó 10,0% frente al peso\.$/);
    const flat = dollarToday({ currency: "USD", target: null, vs: "brl", rate: 5.2001, history, startDay: "2026-11-03", today: "2026-12-13" });
    expect(dollarTodayLines(flat!, tr("en"))[0]).toMatch(/stayed about the same against the real/);
    for (const locale of ["en", "pt-BR", "es"] as const) {
      for (const line of dollarTodayLines(dollarToday({ currency: "USD", target: 600, vs: "brl", rate: 5.4, history, startDay: null, today: "2026-12-13" })!, tr(locale))) {
        expect(line).not.toMatch(/will|vai |va a |irá|forecast|previs/i);
      }
    }
  });

  it("bolivianos and guaraníes: the target from today's rate, no movement line, both sources credited", () => {
    const result = dollarToday({ currency: "USD", target: 500, vs: "bob", rate: 6.9, history: null, startDay: null, today: "2026-12-13" });
    expect(result?.move).toBeNull();
    expect(result?.feed).toBe(true);
    expect(dollarTodayLines(result!, tr("es"))).toEqual(["Tu meta de US$ 500 es cerca de Bs 3.450 hoy."]);
    expect(copyFor("es").dollarToday.creditFeed).toBe("Datos proporcionados por CoinGecko y ExchangeRate-API");
    expect(copyFor("pt-BR").dollarToday.credit).toBe("Dados fornecidos por CoinGecko");
  });

  it("a goal kept in reais reads back in dollars; nothing to show without a rate", () => {
    const result = dollarToday({ currency: "BRL", target: 3000, vs: "brl", rate: 5.4, history: null, startDay: null, today: "2026-12-13" });
    expect(result?.target?.kind).toBe("local");
    expect(dollarTodayLines(result!, tr("en"))[0]).toBe("Your goal of R$3,000 is about $556 today.");
    expect(dollarToday({ currency: "USD", target: 600, vs: "brl", rate: null, history: null, startDay: null, today: "2026-12-13" })).toBeNull();
  });

  it("the goal starts at the earlier of the first deposit and the signed goal", () => {
    expect(goalStartDay(["2026-12-01", "2026-11-20T10:00:00.000Z", null])).toBe("2026-11-20");
    expect(goalStartDay([null, undefined])).toBeNull();
  });
});
