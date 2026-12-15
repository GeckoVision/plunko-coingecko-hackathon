// Part 2b, the "home" area: the Goal tab's cards, the money header, the Earnings tab, Me's plan
// card, the trust badge and the credits read their words from the catalog (en.home), so a phone
// in Portuguese or Spanish shows no English on them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { earningsSummary, plunkoRead, signedMoney, signedPct } from "../shared/earnings";
import { daysLeftLine, nextDepositLine, planRowLine, savedOfLine, stillDollarLine } from "../shared/goal-home";
import { quickStartProgress, quickStartSteps } from "../shared/quickstart";
import { controlLine, trustBadgeLine } from "../shared/trust-copy";
import { usdcTodayLine } from "../shared/usdc-today";
import { weekCoinLine } from "../shared/this-week";
import { receiptsSummary, returnCard } from "../shared/memory";
import { creditGroups } from "../shared/attribution";
import { englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const SCREENS = [
  "app/(tabs)/earnings.tsx",
  "app/(tabs)/index.tsx",
  "components/kobby/money-header.tsx",
  "components/kobby/quickstart-card.tsx",
  "components/kobby/usdc-today.tsx",
  "components/kobby/savings-plan-card.tsx",
  "components/kobby/profile-ui.tsx",
  "components/kobby/dream-header.tsx",
  "components/kobby/moment-card.tsx",
  "components/kobby/onchain-badges.tsx",
  "components/kobby/trust.tsx",
  "components/kobby/this-week.tsx",
  "components/kobby/receipts-card.tsx",
  "components/kobby/goal-card.tsx",
  "components/kobby/goal-ui.tsx",
  "components/kobby/dollars-vs-local.tsx",
];

const TOUCHED = [
  ...SCREENS,
  "shared/earnings.ts",
  "shared/quickstart.ts",
  "shared/profile-chart.ts",
  "shared/onchain-badges.ts",
  "shared/trust-copy.ts",
  "shared/attribution.ts",
  "shared/usdc-today.ts",
  "shared/goal-home.ts",
  "shared/this-week.ts",
  "shared/money.ts",
  "shared/memory.ts",
  "shared/fx.ts",
  "shared/freeze.ts",
];

const pt = { copy: copyFor("pt-BR"), locale: "pt-BR" as const };
const es = { copy: copyFor("es"), locale: "es" as const };

describe("home area: no English left in the screens", () => {
  it("writes no capitalised English JSX text or visible prop outside the catalog", () => {
    for (const file of SCREENS) expect(englishJsxLiterals(read(file)), file).toEqual([]);
  });

  it("reads its words through useCopy() or useT()", () => {
    for (const file of SCREENS) expect(read(file), file).toMatch(/useCopy\(\)|useT\(\)/);
  });

  it("formats with each language's rules, never en-US", () => {
    for (const file of TOUCHED) expect(read(file), file).not.toMatch(/"en-US"/);
  });
});

describe("home area: the shared helpers speak the screen's language", () => {
  it("Earnings: signed amounts, percents and Plunko's read", () => {
    expect(signedMoney(1234.5, pt)).toBe("+US$ 1.234,50");
    expect(signedMoney(-0.3)).toBe("−$0.30");
    expect(signedPct(0.4123, es)).toBe("+0,41%");
    const summary = earningsSummary(
      {
        parts: [{ part: "steady", valueUsd: 301, pnl: { ok: true, part: "steady", costBasisUsd: 300, pnlUsd: 1.24, queuedUsd: 0, readAt: "", source: "Kamino API" }, rate90dPct: 4.5 }],
        idleUsd: 0,
      },
      pt,
    );
    expect(summary.rows[0].name).toBe("Dólares estáveis");
    const lines = plunkoRead(summary, pt);
    expect(lines[0]).toBe("O seu dinheiro rendeu US$ 1,24 sobre US$ 300 colocados (+0,41%).");
    expect(lines[1]).toMatch(/^Na taxa dos últimos 90 dias, Dólares estáveis somaria cerca de US\$ 1,13 por mês/);
  });

  it("Goal card: rows, plan names, the saved line and the price line", () => {
    const dec11 = new Date(2026, 11, 11, 12);
    expect(daysLeftLine("2027-02", dec11, pt)).toBe("79 · 28 de fev de 2027");
    expect(nextDepositLine({ monthlyUsd: 1299.2, monthKept: false, now: dec11 }, es)).toBe("US$ 1.300 hasta el 31 de dic");
    expect(planRowLine("conservative", 4.44, pt)).toBe("Dólares estáveis · cerca de 4,4%");
    expect(planRowLine("aggressive", null, es)).toBe("Mayor rendimiento");
    expect(savedOfLine({ savedUsd: 298.5, targetUsd: 600, local: "BOB", perDollar: 10 }, es)).toBe("de US$ 600 · Bs 2.985 de Bs 6.000");
    const readAt = new Date(2026, 11, 11, 14, 2).toISOString();
    expect(stillDollarLine({ local: "BOB", localRate: { rate: 12.161, readAt, official: true }, usd: null }, es)).toBe("1 USDC = Bs 12,16 · tipo de cambio oficial · CoinGecko, 14:02");
    expect(stillDollarLine({ local: "USD", localRate: null, usd: { price: 0.99981, readAt } }, pt)).toBe("1 USDC = US$ 0,9998 · CoinGecko, 14:02");
  });

  it("Quick start, trust badge, control line, credits, USDC today, this week and receipts", () => {
    const steps = quickStartSteps({ goal: null, profile: null, moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: null }, pt);
    expect(steps[0].title).toBe("Defina a sua meta");
    expect(quickStartProgress(steps, es)).toBe("0 de 5 hechos");
    expect(quickStartSteps({ goal: null, profile: null, moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: null }, es).map((s) => s.hint).join(" ")).not.toMatch(/Pix/);
    expect(trustBadgeLine(0, pt)).toBe("A sua conta assina. O Plunko nunca guarda o seu dinheiro. Guardar é grátis; o Plunko fica com 10% do rendimento quando você retira.");
    expect(trustBadgeLine(0, es)).toBe("Tu cuenta firma. Plunko nunca guarda tu dinero. Ahorrar es gratis; Plunko se queda con el 10% de lo ganado cuando retiras.");
    expect(controlLine("7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQa", es)).toMatch(/^Tu cuenta 7xKp…3fQa · tú firmas · puedes retirarlo$/);
    expect(creditGroups(["coingecko", "kamino"], pt)[0].lead).toBe("Dados fornecidos por");
    expect(usdcTodayLine(0.99981, es)).toBe("USDC hoy: US$ 0,9998");
    expect(weekCoinLine({ symbol: "SOL", priceUsd: 1142.1, change7dPct: -4.2 }, pt)).toBe("SOL US$ 1.142,10, caiu 4,2% em 7 dias");
    expect(receiptsSummary([], es)).toBe("0 movimientos con Plunko, guardados solo en este teléfono.");
    const card = returnCard(
      {
        today: "2026-12-12",
        firstDepositDay: "2026-12-01",
        receipts: [],
        lastReading: { savedUsd: 1050.07, vaultUsd: null, tokensPerShare: null, outNowUsd: null, day: "2026-12-11", since: null } as never,
        currency: "USD",
        monthly: null,
        monthKept: true,
        monthName: "dezembro",
      },
      pt,
    );
    expect(card?.line).toBe("Continua lá. US$ 1.050,07 na sua própria conta e no cofre, lido em 11 de dez de 2026.");
  });
});
