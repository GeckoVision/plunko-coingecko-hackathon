// The honest comparison (roast 1.0.7, item 2; founder 12 Dec 2026): dollars against the bank the
// country picker names (a CDB at the CDI for Brazil), or plainly against cash where Plunko has no
// bank figure. The weeks dollars spent under water are said, not hidden.
import { describe, expect, it } from "vitest";

import { CDI_LAST_12M, cdbNetPct } from "../shared/best-fit";
import { dollarsVsLocal, dollarsVsLocalLines, fxCompactLines, fxCurrencyFor, fxHeadline, localAlternative } from "../shared/fx";
import { copyFor } from "../shared/i18n/catalog";

const pt = { copy: copyFor("pt-BR"), locale: "pt-BR" as const };
const es = { copy: copyFor("es"), locale: "es" as const };

// One year exactly (365 days), dollars under water three weeks of four, ending +5.1%.
const underwater = [
  { day: "2025-12-11", rate: 5.4 },
  { day: "2026-03-12", rate: 5.1 },
  { day: "2026-06-11", rate: 5.2 },
  { day: "2026-09-10", rate: 5.3 },
  { day: "2026-12-11", rate: 5.677 },
];
// The same year, the real falling hard: dollars +16.7%, ahead of the CDB at the end.
const realFell = [
  { day: "2025-12-11", rate: 5.4 },
  { day: "2026-06-11", rate: 5.0 },
  { day: "2026-12-11", rate: 6.3 },
];

describe("what dollars are compared with", () => {
  it("Brazil: a CDB at 100% of the CDI, the last 12 months, after the income tax for a one-year hold", () => {
    const alt = localAlternative("brl");
    expect(alt).toEqual({ kind: "bank", grossPct: CDI_LAST_12M.grossPct, taxPct: 20, netPct: cdbNetPct(12) });
    expect(alt.kind === "bank" && alt.netPct).toBe(11.3);
  });

  it("Argentina: no bank figure in Plunko's country pack, so it is plainly cash", () => {
    expect(localAlternative("ars")).toEqual({ kind: "cash" });
  });
});

describe("dollars against the CDB", () => {
  const r = dollarsVsLocal(underwater, 1000, localAlternative("brl"))!;

  it("grows the CDB line at the net rate over the days of the chart, ending a year later at +11.3%", () => {
    expect(r.compare[0]).toBe(1000);
    expect(r.compareToday).toBe(1113);
    expect(r.comparePct).toBe(11.3);
    // Monotonic: a CDB does not fall in reais.
    for (let i = 1; i < r.compare.length; i++) expect(r.compare[i]).toBeGreaterThan(r.compare[i - 1]);
    expect(r.todayLocal).toBe(1051.3);
    expect(r.changePct).toBe(5.1);
  });

  it("counts the weeks dollars were under water and behind the CDB", () => {
    expect(r.weeks).toBe(4);
    expect(r.weeksBelowStart).toBe(3);
    expect(r.weeksBehindCompare).toBe(4);
  });

  it("says the CDB came out ahead, how many weeks dollars were under water, the period and that it is the past", () => {
    const lines = dollarsVsLocalLines(r, "brl", "11 Dec 2025");
    expect(lines).toEqual([
      "R$1,000 turned into dollars on 11 Dec 2025 is worth R$1,051 today.",
      "In a CDB at 100% of the CDI, the same R$1,000 would be about R$1,113 after tax.",
      "The CDB came out ahead this year.",
      "Dollars were worth less than the R$1,000 put in during 3 of 4 weeks.",
      "They were behind the CDB in 4 of 4 weeks.",
      "Dollars aren't for beating a CDB. They protect a goal priced in dollars, like a trip, and keep you from depending only on the real.",
      "Dollars: CoinGecko's USDC price from 11 Dec 2025 to today, no interest. CDB: the CDI from Banco Central, Dec 2025 to Nov 2026, after 20% income tax. Past, not a promise.",
    ]);
    // The old caption compared dollars with cash under the mattress.
    expect(lines.join(" ")).not.toMatch(/it's still R\$1,000/);
  });

  it("when dollars end ahead it says so, and still that the CDB's result was known in advance", () => {
    const ahead = dollarsVsLocal(realFell, 1000, localAlternative("brl"))!;
    expect(ahead.changePct).toBe(16.7);
    const lines = dollarsVsLocalLines(ahead, "brl", "11 Dec 2025");
    expect(lines[2]).toBe("Dollars came out ahead of the CDB this year. The CDB's result is known in advance; the dollar's is not.");
    expect(lines).toContain("Dollars were worth less than the R$1,000 put in during 1 of 2 weeks.");
    // Dollars won: the purpose line stays, without "not for beating a CDB".
    expect(lines[lines.length - 2]).toBe("Dollars protect a goal priced in dollars, like a trip.");
    expect(lines.join(" ")).not.toMatch(/aren't for beating/);
    expect(lines[lines.length - 1]).toMatch(/Past, not a promise\.$/);
  });

  it("the headline shows both figures, and marks dollars as behind when they are", () => {
    expect(fxHeadline(r)).toEqual({ dollars: "+5.1%", compare: "CDB at the CDI +11.3%, after tax", behind: true });
    expect(fxHeadline(dollarsVsLocal(realFell, 1000, localAlternative("brl"))!).behind).toBe(false);
  });
});

describe("dollars against cash, where there is no bank figure", () => {
  const points = [
    { day: "2025-12-11", rate: 1000 },
    { day: "2026-06-11", rate: 1200 },
    { day: "2026-12-11", rate: 1450 },
  ];
  const r = dollarsVsLocal(points, 1_000_000, localAlternative("ars"))!;

  it("keeps the cash line flat and says plainly that it is cash", () => {
    expect(r.compare).toEqual([1_000_000, 1_000_000, 1_000_000]);
    const lines = dollarsVsLocalLines(r, "ars", "11 Dec 2025");
    expect(lines[1]).toBe("Kept as cash in pesos, it's still AR$1,000,000.");
    expect(lines[2]).toBe("Dollars came out ahead of cash this year.");
    expect(lines.join(" ")).not.toMatch(/CDB/);
    expect(lines[lines.length - 1]).toBe("CoinGecko's USDC price from 11 Dec 2025 to today. Past, not a promise.");
    expect(fxHeadline(r)).toEqual({ dollars: "+45%", compare: null, behind: false });
  });

  it("when the peso rose, cash came out ahead", () => {
    const rose = dollarsVsLocal([{ day: "2025-12-11", rate: 1000 }, { day: "2026-12-11", rate: 900 }], 1_000_000, localAlternative("ars"))!;
    const lines = dollarsVsLocalLines(rose, "ars", "11 Dec 2025");
    expect(lines[0]).toMatch(/peso rose against the dollar/);
    expect(lines[2]).toBe("Cash in pesos came out ahead this year.");
    expect(lines[lines.length - 2]).toBe(
      "Dollars aren't for beating cash. They protect a goal priced in dollars, like a trip, and keep you from depending only on the peso.",
    );
    expect(lines[lines.length - 1]).toMatch(/Past, not a promise\.$/);
    expect(fxHeadline(rose).behind).toBe(true);
  });
});

describe("what dollars are for, in each currency's own name", () => {
  const rose = dollarsVsLocal([{ day: "2025-12-11", rate: 1000 }, { day: "2026-12-11", rate: 900 }], 1_000_000, localAlternative("ars"))!;
  const ahead = dollarsVsLocal(realFell, 1000, localAlternative("brl"))!;

  it("names the peso in pesos and the real in reais, in Portuguese and Spanish", () => {
    expect(dollarsVsLocalLines(rose, "ars", "11 de dez de 2025", pt).at(-2)).toBe(
      "Dólares não são para ganhar do dinheiro vivo. São para proteger a sua meta em dólar, como uma viagem, e para não depender só do peso.",
    );
    expect(dollarsVsLocalLines(rose, "ars", "11 dic 2025", es).at(-2)).toBe(
      "Los dólares no son para ganarle al efectivo. Son para proteger tu meta en dólares, como un viaje, y para no depender solo del peso.",
    );
  });

  it("when dollars won, a short neutral line in each language", () => {
    expect(dollarsVsLocalLines(ahead, "brl", "11 de dez de 2025", pt).at(-2)).toBe("Dólares protegem a sua meta em dólar, como uma viagem.");
    expect(dollarsVsLocalLines(ahead, "brl", "11 dic 2025", es).at(-2)).toBe("Los dólares protegen tu meta en dólares, como un viaje.");
  });
});

describe("the compact line on the country step", () => {
  it("shows for the countries the server reads a year of prices for, and hides elsewhere", () => {
    expect(fxCurrencyFor("BR")).toBe("brl");
    expect(fxCurrencyFor("AR")).toBe("ars");
    for (const country of ["BO", "PY", "other", null] as const) expect(fxCurrencyFor(country)).toBeNull();
  });

  it("Brazil: what one dollar cost a year ago and today, with the CDB beside it", () => {
    const r = dollarsVsLocal(underwater, 1000, localAlternative("brl"))!;
    expect(fxCompactLines(r, "brl")).toEqual([
      "Last year, US$1 went from R$5.40 to R$5.68.",
      "In reais, dollars moved +5.1% that year; a CDB at the CDI paid +11.3% after tax.",
      "Past, not a promise.",
    ]);
    expect(fxCompactLines(r, "brl", pt)[0]).toBe("No último ano, US$ 1 foi de R$ 5,40 para R$ 5,68.");
    expect(fxCompactLines(r, "brl", es)[0]).toBe("En el último año, US$ 1 pasó de R$ 5,40 a R$ 5,68.");
  });

  it("Argentina: against cash, said as cash", () => {
    const r = dollarsVsLocal([{ day: "2025-12-11", rate: 1000 }, { day: "2026-12-11", rate: 1450 }], 1_000_000, localAlternative("ars"))!;
    expect(fxCompactLines(r, "ars")).toEqual([
      "Last year, US$1 went from AR$1,000 to AR$1,450.",
      "In pesos, dollars moved +45% that year, against cash that stayed the same.",
      "Past, not a promise.",
    ]);
  });
});

describe("in Portuguese and Spanish", () => {
  const r = dollarsVsLocal(underwater, 1000, localAlternative("brl"))!;

  it("says the same things, in each language, with its own number format", () => {
    const ptLines = dollarsVsLocalLines(r, "brl", "11 de dez de 2025", pt);
    expect(ptLines[1]).toBe("Num CDB a 100% do CDI, os mesmos R$ 1.000 seriam cerca de R$ 1.113 depois do imposto.");
    expect(ptLines[2]).toBe("O CDB saiu na frente neste ano.");
    expect(ptLines[3]).toBe("Os dólares valeram menos do que os R$ 1.000 colocados em 3 de 4 semanas.");
    expect(ptLines[ptLines.length - 2]).toBe(
      "Dólares não são para ganhar do CDB. São para proteger a sua meta em dólar, como uma viagem, e para não depender só do real.",
    );
    expect(ptLines[ptLines.length - 1]).toMatch(/Passado, não promessa\.$/);
    const esLines = dollarsVsLocalLines(r, "brl", "11 dic 2025", es);
    expect(esLines[2]).toBe("El CDB salió adelante este año.");
    expect(esLines[esLines.length - 2]).toBe(
      "Los dólares no son para ganarle al CDB. Son para proteger tu meta en dólares, como un viaje, y para no depender solo del real.",
    );
    expect(esLines[esLines.length - 1]).toMatch(/Pasado, no una promesa\.$/);
    expect(fxHeadline(r, pt).compare).toBe("CDB no CDI +11,3%, depois do imposto");
  });
});
