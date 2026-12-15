import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CATALOGS } from "../shared/i18n/catalog";
import { LOCALES } from "../shared/i18n/locale";
import { englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

function paths(node: unknown, path = ""): string[] {
  if (typeof node === "string" || typeof node === "function") return [path];
  if (node && typeof node === "object") return Object.entries(node).flatMap(([key, value]) => paths(value, path ? `${path}.${key}` : key));
  return [path];
}

describe("the goal editor reads the catalog", () => {
  it("app/goal/edit.tsx writes no English inline and reads useT()", () => {
    const code = read("app/goal/edit.tsx");
    expect(englishJsxLiterals(code)).toEqual([]);
    expect(code).toMatch(/useT\(\)/);
    // The English-only helpers it used to read directly.
    expect(code).not.toMatch(/DREAM_COPY|NAME_HINT|PICTURE_LABEL|k\.label|c\.label/);
  });

  it("every language fills the goalEdit section with exactly the English keys", () => {
    const english = paths(CATALOGS.en.goalEdit).sort();
    for (const locale of LOCALES) expect(paths(CATALOGS[locale].goalEdit).sort(), locale).toEqual(english);
  });

  it("Portuguese says it in Portuguese", () => {
    expect(CATALOGS["pt-BR"].goalEdit.title).toBe("Para que você está guardando?");
    expect(CATALOGS["pt-BR"].goalEdit.save).toBe("Salvar a minha meta");
  });
});
