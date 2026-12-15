import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { EARNINGS_COPY, plunkoRead, earningsSummary } from "../shared/earnings";
import { BASKETS } from "../shared/baskets";
import { GLOSSARY, GLOSSARY_COPY, TERM_IDS, glossaryList, glossaryRows, isTermId, termAccessibilityLabel } from "../shared/glossary";
import { quickStartSteps } from "../shared/quickstart";
import { beforeDateCard } from "../shared/take-out";
import { USDC_TODAY_PLAIN_LABEL, usdcTodayLine } from "../shared/usdc-today";
import { BANNED, EXCLAMATION, VOICE_BANNED, withoutComments } from "./helpers/copy-rules";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const words = (text: string) => text.trim().split(/\s+/).length;

describe("the glossary", () => {
  it("has one entry per TermId, each with every field filled", () => {
    expect(Object.keys(GLOSSARY).sort()).toEqual([...TERM_IDS].sort());
    for (const id of TERM_IDS) {
      const t = GLOSSARY[id];
      expect(t.id, id).toBe(id);
      for (const field of ["plain", "precise", "sentence", "why"] as const) expect(t[field].trim().length, `${id}.${field}`).toBeGreaterThan(0);
    }
    expect(isTermId("usdc")).toBe(true);
    expect(isTermId("defi")).toBe(false);
  });

  it("keeps every sentence short: 25 words or fewer, ending with a full stop", () => {
    for (const t of Object.values(GLOSSARY)) {
      for (const field of ["sentence", "why"] as const) {
        expect(words(t[field]), `${t.id}.${field}: ${t[field]}`).toBeLessThanOrEqual(25);
        expect(t[field], `${t.id}.${field}`).toMatch(/\.$/);
      }
    }
  });

  it("carries no banned word, no promise and no exclamation mark", () => {
    const texts = [...Object.values(GLOSSARY).flatMap((t) => [t.plain, t.precise, t.sentence, t.why]), ...Object.values(GLOSSARY_COPY)];
    for (const text of texts) {
      for (const pattern of [...BANNED, ...VOICE_BANNED]) expect(`"${text}"`, `${text} matches ${pattern}`).not.toMatch(pattern);
      expect(text).not.toMatch(/!/);
      expect(text).not.toMatch(/\bwill (earn|grow|pay|stay)\b/i);
    }
  });

  it("pins the words the founder chose for the first run", () => {
    expect(GLOSSARY.usdc).toMatchObject({ plain: "digital dollar", precise: "USDC" });
    expect(GLOSSARY.usdc.sentence).toBe("A digital dollar issued by Circle. It aims to stay worth US$1; its price in reais moves with the dollar.");
    expect(GLOSSARY.wallet.plain).toBe("your account");
    expect(GLOSSARY.address.plain).toBe("account number");
    expect(GLOSSARY["network-fee"]).toMatchObject({ plain: "transfer fee", sentence: "Under 1 cent. Plunko pays it." });
    expect(GLOSSARY.vault.plain).toBe("savings fund");
    expect(GLOSSARY.queue.plain).toBe("waiting line");
    expect(GLOSSARY.rate.plain).toBe("yearly rate, past 90 days");
    expect(GLOSSARY.steady.sentence).toBe("A conservative dollar lending fund, managed by Steakhouse on Kamino.");
    expect(GLOSSARY.higher.plain).toBe("Higher return");
    expect(GLOSSARY.freeze.plain).toBe("block");
    expect(GLOSSARY.signature.plain).toBe("confirmation");
  });

  it("lists every term A to Z by its plain word, with the real name only where it differs", () => {
    const list = glossaryList();
    expect(list).toHaveLength(TERM_IDS.length);
    const plains = list.map((t) => t.plain.toLowerCase());
    expect(plains).toEqual([...plains].sort((a, b) => a.localeCompare(b, "en")));
    const rows = glossaryRows();
    expect(rows.find((r) => r.id === "usdc")).toMatchObject({ title: "Digital dollar", realName: "Real name: USDC" });
    expect(rows.find((r) => r.id === "kamino")?.realName).toBe("Real name: Kamino Finance");
    expect(rows.find((r) => r.id === "lending")?.realName).toBeNull();
  });

  it("gives screen readers the precise term", () => {
    expect(termAccessibilityLabel("usdc")).toBe("digital dollar, USDC. Tap for its meaning.");
    expect(termAccessibilityLabel("lending")).toBe("lending. Tap for its meaning.");
    for (const id of TERM_IDS) expect(termAccessibilityLabel(id)).toContain(GLOSSARY[id].precise.toLowerCase() === GLOSSARY[id].plain.toLowerCase() ? GLOSSARY[id].plain : GLOSSARY[id].precise);
  });
});

describe("the screens that use it", () => {
  it("the Term component reads the glossary and names the precise term for screen readers", () => {
    const code = read("components/kobby/term.tsx");
    expect(code).toMatch(/from "@\/shared\/glossary"/);
    expect(code).toMatch(/accessibilityLabel=\{termAccessibilityLabel\(id, tr\)\}/);
    expect(code).toMatch(/textDecorationStyle: "dotted"/);
  });

  it("Words you'll see is linked from the Learn tab and from Me", () => {
    expect(read("app/words.tsx")).toMatch(/glossaryRows\(tr\)/);
    for (const file of ["app/(tabs)/ask.tsx", "app/(tabs)/me.tsx"]) expect(read(file), file).toMatch(/router\.push\("\/words"\)/);
  });

  it("USDC today keeps its number and adds the plain label, tappable", () => {
    expect(usdcTodayLine(0.99984)).toBe("USDC today: $0.9998");
    expect(USDC_TODAY_PLAIN_LABEL).toBe("Digital dollar today");
    expect(read("components/kobby/usdc-today.tsx")).toMatch(/<Term id="usdc"[^>]*>\{t\.copy\.home\.usdcToday\.plainLabel\}<\/Term>/);
  });

  it("the first-run copy says it in plain words", () => {
    const titles = quickStartSteps({ goal: null, profile: null, moments: [], receipts: [], firstDepositDay: null, completedLessons: [], savedUsd: null }).map((s) => s.title);
    expect(titles).toContain("Add money");
    expect(titles).toContain("Who can touch your money? (2 min)");
    expect(BASKETS.higher.out).toBe("Can wait in line to come out");
    expect(EARNINGS_COPY.lead).toMatch(/Read live from the savings fund/);
    expect(EARNINGS_COPY.waiting("$5.00")).toBe("$5.00 asked for and waiting in line to come out.");
    const card = beforeDateCard({ goalBy: "2027-02", now: new Date("2026-12-11T12:00:00Z"), part: "higher" });
    expect(card?.bullets).toContain("It can wait in line to come out; Plunko can't say for how long");
    const summary = earningsSummary({
      parts: [{ part: "higher", valueUsd: 100, pnl: { ok: true, part: "higher", costBasisUsd: 110, pnlUsd: -10, queuedUsd: 50, readAt: "", source: "Kamino API" }, rate90dPct: 6 }],
      idleUsd: 0,
    });
    expect(plunkoRead(summary).join(" ")).not.toMatch(/queue|vault|kamino/i);
  });
});

/**
 * The raw-word guard. A first-run copy module may not show "queue", "vault" or "Kamino" to the
 * saver: the screens say "waiting line", "savings fund" and "the savings fund" instead. Code names
 * (`queue`, `queuedUsd`, `VaultPart`), comments and import paths are not copy and are not checked.
 *
 * The exemption is this explicit allowlist, per file: each entry names WHERE the string lives
 * (`key`, an exported path the test resolves when it can, or a type field), the exact string
 * (`text`), and WHY it may keep the raw word. Only detail and source strings belong here: a source
 * line must name its source. An entry that no longer matches a string in the file fails the test,
 * so the allowlist cannot go stale; anything new with a raw word fails until it is plain or listed.
 */
type Exemption = { key: string; text: string; why: string };

const FIRST_RUN_MODULES: Readonly<Record<string, readonly Exemption[]>> = {
  "shared/quickstart.ts": [],
  "shared/earnings.ts": [
    { key: "EARNINGS_COPY.source", text: "Source: Kamino (what you put in and earned) and Solana (worth now).", why: "source line: names the data's source" },
    { key: "type VaultPnl.source", text: "Kamino API", why: "a source tag on parsed data, never rendered as a sentence" },
  ],
  "shared/baskets.ts": [],
  "shared/take-out.ts": [],
};

const RAW_WORD = /\b(queue|vaults?|kamino)\b/i;

/** Every string and template literal in the code, comments and import paths removed. */
function literals(source: string): string[] {
  const code = withoutComments(source).replace(/^\s*import[\s\S]*?from\s+["'][^"']+["'];?$/gm, "").replace(/^\s*export[^\n]*from\s+["'][^"']+["'];?$/gm, "");
  const found: string[] = [];
  for (const match of code.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    const body = match[1] ?? match[2] ?? match[3] ?? "";
    // A template's static parts are what the saver reads around the values.
    found.push(...(match[3] !== undefined ? body.split(/\$\{[^}]*\}/) : [body]));
  }
  return found.filter((text) => text.length > 0);
}

function resolve(mod: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) => (value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined), mod);
}

describe("first-run copy has no raw words", () => {
  for (const [file, exemptions] of Object.entries(FIRST_RUN_MODULES)) {
    it(`${file} shows no "queue", "vault" or "Kamino" outside its allowlisted detail and source strings`, async () => {
      const found = literals(read(file));
      const allowed = new Set(exemptions.map((e) => e.text));
      const offenders = found.filter((text) => RAW_WORD.test(text) && !allowed.has(text));
      expect(offenders, `${file}: make these plain, or allowlist them with a reason`).toEqual([]);
      const mod = (await import(join(root, file))) as Record<string, unknown>;
      for (const exemption of exemptions) {
        expect(found, `${file}: stale allowlist entry ${exemption.key}`).toContain(exemption.text);
        expect(exemption.why.length, exemption.key).toBeGreaterThan(0);
        if (!exemption.key.startsWith("type ")) expect(resolve(mod, exemption.key), exemption.key).toBe(exemption.text);
      }
    });
  }

  it("the guard catches a raw word and skips code names and imports", () => {
    expect(literals('import type { VaultPart } from "./vault";\nconst queue = part === "higher";').some((t) => RAW_WORD.test(t))).toBe(false);
    expect(literals('const line = "It may wait in Kamino\'s queue";').some((t) => RAW_WORD.test(t))).toBe(true);
    expect(literals("const line = `${amount} waiting in the queue.`;").some((t) => RAW_WORD.test(t))).toBe(true);
    expect(EXCLAMATION.test('"Saved!"')).toBe(true);
  });
});
