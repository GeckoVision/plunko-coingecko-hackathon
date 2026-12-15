// Part 2b, Add money: the screens read their words from the catalog (useCopy/useT), write no
// capitalised English inline, and no longer format with en-US. The helpers speak the screen's
// language when given a Tr and their old English without it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import type { Locale } from "../shared/i18n/locale";
import { addHeading, addWays } from "../shared/add-money";
import { realUsdcCheck, realUsdcLine, realUsdcMintLine } from "../shared/real-usdc";
import { englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const tr = (locale: Locale) => ({ locale, copy: copyFor(locale) });

const SCREENS = ["components/kobby/add-money-flow.tsx", "components/kobby/real-usdc.tsx"];

const TOUCHED = [...SCREENS, "shared/add-money.ts", "shared/real-usdc.ts"];

describe("Add money screens read the catalog", () => {
  it("write no capitalised English inline", () => {
    for (const file of SCREENS) expect(englishJsxLiterals(read(file)), file).toEqual([]);
  });

  it("read useCopy() or useT()", () => {
    for (const file of SCREENS) expect(read(file), file).toMatch(/useCopy\(\)|useT\(\)/);
  });

  it("no longer format with en-US", () => {
    for (const file of TOUCHED) expect(read(file), file).not.toMatch(/"en-US"/);
  });
});

describe("Add money helpers in Portuguese and Spanish", () => {
  const pt = tr("pt-BR");
  const es = tr("es");

  it("keeps the old English without a Tr", () => {
    expect(addHeading({ monthlyUsd: 1234.2, goalPhrase: "School costs" })).toBe("Add $1,235 to School costs");
    expect(addWays({ country: "BR" }).map((w) => w.title)).toEqual(["Send USDC"]);
  });

  it("writes amounts and the way in the language's way", () => {
    expect(addHeading({ monthlyUsd: 1234.2, goalPhrase: "custos da escola" }, pt)).toBe("Adicione US$ 1.235 para custos da escola");
    expect(addWays({ country: "BR" }, pt).map((w) => w.title)).toEqual(["Enviar USDC"]);
    expect(addWays({ country: "AR" }, es).map((w) => w.tag)).toEqual(["Cualquier país"]);
  });

  it("the real-USDC check speaks the language", () => {
    const check = realUsdcCheck();
    expect(check).not.toBeNull();
    expect(realUsdcLine(check!, pt)).toMatch(/^USDC verdadeiro: /);
    expect(realUsdcMintLine(check!, es)).toMatch(/^El USDC verdadero es /);
  });
});
