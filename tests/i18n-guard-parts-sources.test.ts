import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CATALOGS, copyFor, type Tr } from "../shared/i18n/catalog";
import { LOCALES } from "../shared/i18n/locale";
import { goalReasons, liveInstantNow, localPart, partOutcomes, partRateLine, partVerdict, splitReasons } from "../shared/plan";
import { mixWaitLine } from "../shared/mix";
import { profileSplit } from "../shared/profiles";
import { trustLineFor } from "../shared/trust-copy";
import { timeAgo } from "../shared/kobby";
import { englishCopyImports, englishInlineText, englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const tr = (locale: (typeof LOCALES)[number]): Tr => ({ locale, copy: copyFor(locale) });

function paths(node: unknown, path = ""): string[] {
  if (typeof node === "string" || typeof node === "function") return [path];
  if (node && typeof node === "object") return Object.entries(node).flatMap(([key, value]) => paths(value, path ? `${path}.${key}` : key));
  return [path];
}

/** The screens and pieces this change moved onto the catalog. */
const FILES = [
  "app/profile/[id].tsx",
  "components/kobby/basket-detail.tsx",
  "components/kobby/seeker-save-sheet.tsx",
  "components/kobby/ui.tsx",
  "components/kobby/learn-ui.tsx",
  "components/kobby/chat.tsx",
];

describe("the profile page, the basket facts and the shared pieces read the catalog", () => {
  for (const file of FILES) {
    it(`${file} writes no English inline`, () => {
      const code = read(file);
      expect(englishJsxLiterals(code, ["Plunko AI"]), file).toEqual([]);
      expect(englishInlineText(code, ["Plunko AI"]), file).toEqual([]);
      expect(code, file).toMatch(/useT\(\)|useCopy\(\)/);
    });
  }

  it("the profile page and the basket facts read no English-only constant", () => {
    for (const file of FILES) expect(englishCopyImports(read(file)), file).toEqual([]);
    // The part prose and the helpers' sentences come through the screen's language.
    const basket = read("components/kobby/basket-detail.tsx");
    expect(basket).not.toMatch(/planPart\(/);
    for (const call of ["localPart(id, t)", "partRateLine(id, rates.isError ? null : rates.data, t)", "partOutcomes(id, t)", "partVerdict(id, t)", "partLabel(id, t)"]) expect(basket).toContain(call);
    const profile = read("app/profile/[id].tsx");
    expect(profile).not.toMatch(/profile\.name/);
    expect(profile).toMatch(/planLead\(\{ currency: state\.currency, months \}, id, t\)/);
  });

  it("ui.tsx keeps the brand: Plunko AI is not translated", () => {
    expect(read("components/kobby/ui.tsx")).toMatch(/accessibilityLabel="Plunko AI"/);
  });

  it("every language fills the new sections with exactly the English keys", () => {
    for (const section of ["parts", "partView", "profileDetail", "sources", "ui", "seekerSave"] as const) {
      const english = paths(CATALOGS.en[section]).sort();
      for (const locale of LOCALES) expect(paths(CATALOGS[locale][section]).sort(), `${locale}.${section}`).toEqual(english);
    }
  });
});

describe("the helpers speak the screen's language and keep their English without it", () => {
  const pt = tr("pt-BR");
  const es = tr("es");

  it("a part's prose, verdict and answers", () => {
    expect(localPart("steady").howLose).toMatch(/^A hack/);
    expect(localPart("steady", pt).howLose).toMatch(/^Um ataque hacker/);
    expect(localPart("higher", es).runBy).toMatch(/RockawayX/);
    expect(localPart("keep", pt).runBy).toBeNull();
    expect(partVerdict("higher").title).toBe("Fits, with a catch");
    expect(partVerdict("higher", pt).title).toBe("Combina, com um porém");
    expect(partOutcomes("higher", es).map((row) => row.answer)).toEqual(["Quienes piden prestado", "Sí", "No siempre"]);
  });

  it("the rate line, live and fixed", () => {
    const live = { ok: true as const, readAt: "2026-12-12T14:00:00Z", parts: { steady: { last90dPct: 4.41, todayPct: 3.9 }, higher: { last90dPct: 6.2, todayPct: 5.1 } } };
    expect(partRateLine("steady", live as never).text).toBe("About 4.4% a year over the last 90 days.");
    expect(partRateLine("steady", live as never, pt).text).toBe("Cerca de 4,4% ao ano nos últimos 90 dias.");
    expect(partRateLine("steady", null, es).text).toMatch(/^Unos 4,1% al año.*no se pudo leer la tasa en vivo\.$/);
    expect(partRateLine("keep", null, pt).text).toBe("0% ao ano.");
  });

  it("the instant-now lines, with the language's money", () => {
    const reading = { ok: true as const, part: "steady" as const, vault: "V", instantUsd: 9_200_000, tvlUsd: 13_000_000, instantPct: 0.69, asOf: "2026-12-12T14:00:00Z", readAt: "2026-12-12T14:00:00Z", stale: true };
    const en = liveInstantNow("steady", 20, reading as never);
    expect(en.line).toBe("About $9.2M can come out instantly now (69% of the vault). Other savers share this cash, so it can be lower when you withdraw.");
    expect(en.staleLabel).toMatch(/^Last good reading, /);
    const ptLine = liveInstantNow("steady", 20, reading as never, pt);
    expect(ptLine.line).toMatch(/^Cerca de US\$ 9,2 mi podem sair na hora agora \(69% do cofre\)/);
    expect(ptLine.yours).toBe("Os seus US$ 20,00: tudo poderia sair agora.");
    expect(ptLine.staleLabel).toMatch(/^Última leitura boa, 12 de dez de 2026/);
    expect(liveInstantNow("keep", 20, null, es).line).toBe("Es USDC en tu propia cuenta.");
  });

  it("the profile's reasons and the higher part's wait line", () => {
    const split = profileSplit("balanced");
    expect(splitReasons(split)[0]).toBe("Half Steady dollars, half Higher yield. That half can wait to come out.");
    expect(splitReasons(split, pt)[0]).toBe(copyFor("pt-BR").plan.profiles.lines.balanced);
    expect(goalReasons({ currency: "USD", months: 1 }, split, pt)[0]).toBe("A sua meta é em dólares e falta 1 mês.");
    expect(goalReasons({ currency: "EUR", months: null }, split, es)).toHaveLength(3);
    expect(goalReasons({ currency: "USD", months: 5 }, split)[0]).toBe("Your goal is in dollars and is 5 months away.");
    expect(mixWaitLine("junho de 2027", pt).lead).toMatch(/antes de junho de 2027\.$/);
  });

  it("the sources line", () => {
    expect(trustLineFor([{ label: "Kamino API" }])).toBe("Verified via Kamino");
    expect(trustLineFor([{ label: "Kamino API" }], false, pt)).toBe("Conferido via Kamino");
    expect(trustLineFor([], false, es)).toBe("Fuente: no se sabe");
    expect(timeAgo(null, pt)).toBe("hora desconhecida");
    expect(timeAgo(new Date().toISOString(), es)).toBe("recién");
  });
});
