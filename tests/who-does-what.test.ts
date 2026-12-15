import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { isOnboardingExempt } from "../lib/navigation";
import { GLOSSARY } from "../shared/glossary";
import { LEGAL_ENTITY } from "../shared/legal";
import { ME_COPY } from "../shared/login-copy";
import { WHO_COPY, WHO_DOES_WHAT } from "../shared/who-does-what";
import { BANNED, EXCLAMATION, VOICE_BANNED, withoutComments } from "./helpers/copy-rules";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const words = (text: string) => text.trim().split(/\s+/).length;

const allText = [
  ...WHO_DOES_WHAT.flatMap((row) => [row.who, row.does, row.plunkoDoesnt ?? ""]),
  ...Object.values(WHO_COPY),
].filter(Boolean);

describe("who does what: the rows", () => {
  it("names each partner once, in order, and Plunko last", () => {
    expect(WHO_DOES_WHAT.map((row) => row.who)).toEqual(["Coinbase", "Circle", "Kamino (Steakhouse)", "Solana", "Plunko"]);
  });

  it("every row is complete and short (under 20 words a field)", () => {
    for (const row of WHO_DOES_WHAT) {
      expect(row.who.trim(), row.who).not.toBe("");
      expect(row.does.trim(), row.who).not.toBe("");
      expect(words(row.does), row.does).toBeLessThan(20);
      if (row.term !== null) {
        expect(row.plunkoDoesnt, row.who).toBeTruthy();
        expect(words(row.plunkoDoesnt ?? ""), row.who).toBeLessThan(20);
        expect(GLOSSARY[row.term], row.who).toBeDefined();
      }
    }
    expect(words(WHO_COPY.plunkoFee)).toBeLessThan(20);
    expect(words(WHO_COPY.closing)).toBeLessThan(20);
  });

  it("says the facts today's app holds", () => {
    const by = (who: string) => WHO_DOES_WHAT.find((row) => row.who === who)!;
    expect(by("Kamino (Steakhouse)").does).toMatch(/you can lose money/);
    expect(by("Plunko").does).toMatch(/pays the network fee/);
  });

  it("Plunko's row says saving is free and its 10% of earnings when money comes out", () => {
    expect(WHO_COPY.plunkoFee).toBe("Saving is free. Keeps 10% of earnings when you withdraw.");
    // Both views draw the fee on Plunko's own row.
    expect(read("components/kobby/who-does-what.tsx")).toMatch(/row\.term === null \? whoFeeLine\(t\)/);
    expect(read("app/who.tsx")).toMatch(/row\.term === null \? <Text[^>]*>\{whoFeeLine\(t\)\}/);
  });

  it("closes on Plunko never holding the money, on the card and the screen", () => {
    expect(WHO_COPY.closing).toBe("Plunko never holds your money and can't move it without your approval.");
    expect(read("components/kobby/who-does-what.tsx")).toContain("{WHO_COPY.closing}");
    expect(read("app/who.tsx")).toContain("{WHO_COPY.closing}");
  });

  it("keeps the copy rules", () => {
    for (const text of allText) {
      for (const pattern of [...BANNED, ...VOICE_BANNED]) expect(`"${text}"`, `${text} matches ${pattern}`).not.toMatch(pattern);
      expect(text).not.toMatch(/!/);
    }
    for (const file of ["shared/who-does-what.ts", "components/kobby/who-does-what.tsx", "app/who.tsx"]) {
      const code = withoutComments(read(file));
      for (const pattern of VOICE_BANNED) expect(code, `${file} matches ${pattern}`).not.toMatch(pattern);
      expect(code, file).not.toMatch(EXCLAMATION);
    }
  });
});

describe("who does what: where it shows", () => {
  it("the card is on the Me tab", () => {
    expect(read("app/(tabs)/me.tsx")).toMatch(/<WhoDoesWhatCard \/>/);
  });

  it("the login screen links to it below the trust line, after the ways in", () => {
    const login = read("app/login.tsx");
    const trust = login.indexOf("<Disclosure>{LOGIN_COPY.disclosure}</Disclosure>");
    expect(trust).toBeGreaterThan(login.indexOf("<LoginOptions />"));
    expect(login.indexOf("<WhoDoesWhatLink />")).toBeGreaterThan(trust);
    expect(WHO_COPY.link).toBe("Who does what?");
    // The page opens before sign-in, so the link never bounces back to /login.
    expect(isOnboardingExempt("who")).toBe(true);
  });

  it("the Add money screen links to it", () => {
    expect(read("components/kobby/add-money-flow.tsx")).toMatch(/<WhoDoesWhatLink \/>/);
  });

  it("the full screen uses the glossary word for each partner", () => {
    const screen = read("app/who.tsx");
    expect(screen).toMatch(/<Term id=\{row\.term\}/);
    expect(read("components/kobby/who-does-what.tsx")).toMatch(/WHO_ROUTE = "\/who"/);
  });
});

describe("streak rest days, not freezes", () => {
  it("the Me tab says rest day for the streak protection", () => {
    expect(ME_COPY.restDays).toBe("Rest days");
    expect(ME_COPY.restDayNote).toBe("A rest day covers one missed day in your lesson streak.");
    const me = read("app/(tabs)/me.tsx");
    expect(me).toContain("ME.restDays");
    expect(me).not.toMatch(/ME_COPY\.freeze/);
  });

  it("no user-facing streak copy says freeze", () => {
    const files = ["shared/login-copy.ts", "app/(tabs)/me.tsx", "shared/lessons.ts", "shared/track-copy.ts"];
    for (const file of files) {
      const code = withoutComments(read(file));
      expect(code, file).not.toMatch(/streak freeze|freeze day|freezes left|use a freeze|"Freezes"|A freeze covers/i);
    }
  });
});

describe("legal pages: Plunko's own name, and the entity", () => {
  it("no page says formerly Kobby", () => {
    for (const file of ["site/privacy/index.html", "site/terms/index.html", "site/index.html"]) {
      expect(read(file), file).not.toMatch(/formerly (called )?Kobby/);
    }
  });

  it("the Privacy page names LEGAL_ENTITY, with the founder's TODO beside it", () => {
    expect(LEGAL_ENTITY).toBe("Gecko Vision");
    const privacy = read("site/privacy/index.html");
    expect(privacy).toContain(`<p>Legal entity: ${LEGAL_ENTITY}.</p>`);
    expect(privacy).toMatch(/TODO\(founder\): confirm the registered legal name, CNPJ/);
    expect(privacy).not.toContain("[Gecko legal entity");
    expect(read("shared/legal.ts")).toMatch(/TODO\(founder\): confirm the registered legal name and the CNPJ/);
  });

  it("the landing page says Plunko, keeping the package id and image paths", () => {
    const site = read("site/index.html");
    const visible = site.replace(/<!--[\s\S]*?-->/g, "").replace(/(src|srcset|href)="[^"]*"/g, "");
    expect(visible).not.toMatch(/Kobby/);
    expect(site).toContain("<title>Plunko: seus dólares, nas suas mãos, rendendo</title>");
    expect(site).toContain("app.plunko");
  });
});
