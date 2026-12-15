import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { safeNext } from "../lib/navigation";
import { ASK_COPY, ASK_QUESTIONS } from "../shared/ask";
import { GLOSSARY } from "../shared/glossary";
import { LESSONS } from "../shared/lessons";
import { PLUNKO_EARNINGS_FEE_PCT } from "../shared/earnings-fee";
import { BANNED, EXCLAMATION, VOICE_BANNED, withoutComments } from "./helpers/copy-rules";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const words = (text: string) => text.trim().split(/\s+/).length;
const answer = (id: string) => {
  const found = ASK_QUESTIONS.find((item) => item.id === id);
  if (!found) throw new Error(`No question ${id}`);
  return found.a;
};

/** The screen file an in-app href opens, or null when none does. Tabs live under app/(tabs). */
function routeFile(href: string): string | null {
  const path = href.split("?")[0];
  const lesson = /^\/lesson\/([\w-]+)$/.exec(path);
  if (lesson) return LESSONS.some((l) => l.id === lesson[1]) ? "app/lesson/[id].tsx" : null;
  for (const file of [`app${path}.tsx`, `app${path}/index.tsx`, `app/(tabs)${path}.tsx`]) {
    if (existsSync(join(root, file))) return file;
  }
  return null;
}

describe("Ask Plunko: the questions", () => {
  it("asks the eleven questions, in order, each once", () => {
    expect(ASK_QUESTIONS.map((item) => item.q)).toEqual([
      "What is USDC?",
      "Is Plunko a bank?",
      "Who holds my money?",
      "Can I lose money?",
      "What if I need the money early?",
      "Who can block my money?",
      "What does it cost?",
      "How do I add money?",
      "How do I take money out?",
      "Why dollars and not a CDB?",
      "What happens if Plunko closes?",
    ]);
    expect(new Set(ASK_QUESTIONS.map((item) => item.id)).size).toBe(ASK_QUESTIONS.length);
  });

  it("answers each in 2 to 4 sentences and at most 60 words", () => {
    for (const item of ASK_QUESTIONS) {
      expect(words(item.a), item.id).toBeLessThanOrEqual(60);
      const sentences = item.a.split(/(?<=[.?])\s+/).filter(Boolean).length;
      expect(sentences, item.id).toBeGreaterThanOrEqual(2);
      expect(sentences, item.id).toBeLessThanOrEqual(4);
    }
  });

  it("every action opens a real screen and passes safeNext", () => {
    for (const item of ASK_QUESTIONS) {
      expect(item.action.label.trim(), item.id).not.toBe("");
      expect(routeFile(item.action.href), `${item.id}: ${item.action.href}`).not.toBeNull();
      expect(safeNext(item.action.href), item.id).toBe(item.action.href);
    }
  });

  it("every term chip is a glossary word", () => {
    for (const item of ASK_QUESTIONS) for (const id of item.termIds ?? []) expect(GLOSSARY[id], `${item.id}: ${id}`).toBeDefined();
  });

  it("keeps the copy rules: no banned word, no exclamation mark", () => {
    const texts = [...ASK_QUESTIONS.flatMap((item) => [item.q, item.a, item.action.label]), ...Object.values(ASK_COPY)];
    for (const text of texts) {
      for (const rule of [...BANNED, ...VOICE_BANNED]) expect(text, `${text} vs ${rule}`).not.toMatch(rule);
      expect(text, text).not.toContain("!");
    }
    const source = withoutComments(read("shared/ask.ts"));
    for (const rule of [...BANNED, ...VOICE_BANNED]) expect(source, String(rule)).not.toMatch(rule);
    expect(source).not.toMatch(EXCLAMATION);
  });
});

describe("Ask Plunko: the facts come from the modules that own them", () => {
  it("the earnings fee is the constant, written from it", () => {
    expect(answer("cost")).toContain(`${PLUNKO_EARNINGS_FEE_PCT}%`);
    expect(read("shared/ask.ts")).toMatch(/fillFee\(COST_ANSWER\)/);
    expect(read("shared/ask.ts")).not.toMatch(/\b10%/);
  });

  it("the freeze answer names Circle and never says only USDC can be blocked", () => {
    const a = answer("freeze");
    expect(a).toMatch(/Every digital dollar's issuer/);
    expect(a).toMatch(/Circle/);
    expect(a).not.toMatch(/only USDC|only Circle|nobody can (freeze|block)/i);
  });

  it("the CDB answer says a CDB earned more and never that dollars always win", () => {
    const a = answer("cdb");
    expect(a).toMatch(/CDB earned more/);
    expect(a).toMatch(/goes up and down/);
    expect(a).not.toMatch(/dollars (always )?(win|beat|earn more)|always (win|beat)|better than a CDB/i);
  });

  it("the early and take-out answers carry the take-out module's lines", () => {
    expect(read("shared/ask.ts")).toMatch(/\$\{NO_PENALTY_LINE\}/);
    expect(answer("early")).toMatch(/can't say for how long/);
  });

  it("the losing answer says yes and that past rates are not a promise", () => {
    expect(answer("lose")).toMatch(/^Yes\./);
    expect(answer("lose")).toMatch(/past rates are not a promise/);
  });

  it("the closing answer names Export my account and never a recovery phrase", () => {
    expect(answer("closes")).toMatch(/Export my account/);
    expect(answer("closes")).not.toMatch(/recovery|seed|24 words/i);
  });
});

describe("Ask Plunko: the screen", () => {
  const screen = read("app/(tabs)/ask.tsx");

  it("shows the questions before the tracks", () => {
    const questions = screen.indexOf("questions.map(");
    const learn = screen.indexOf("A.learnTitle");
    const tracks = screen.indexOf("SAVER_TRACKS.includes(t.id)).map(trackPath)");
    expect(questions).toBeGreaterThan(-1);
    expect(learn).toBeGreaterThan(questions);
    expect(tracks).toBeGreaterThan(learn);
  });

  it("each question is a button with its expanded state, one open at a time", () => {
    expect(screen).toMatch(/accessibilityState=\{\{ expanded: open \}\}/);
    expect(screen).toMatch(/setOpenId\(\(id\) => \(id === item\.id \? null : item\.id\)\)/);
    expect(screen).toMatch(/<Term key=\{id\} id=\{id\} \/>/);
  });

  it("says the heading and the lead line", () => {
    expect(ASK_COPY.title).toBe("Ask Plunko");
    expect(ASK_COPY.lead).toBe("Tap a question. Plunko answers in plain words.");
    expect(ASK_COPY.learnTitle).toBe("Learn step by step");
  });
});
