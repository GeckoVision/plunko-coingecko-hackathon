// kobby.explainPlan: "why this mix fits you", written only from numbers Plunko already computed.
// Claude Haiku writes it when ANTHROPIC_API_KEY is set on the server; its text is checked before
// anyone sees it (no number that is not in the input, no banned words) and replaced by a
// rule-based explanation from the same inputs when the check, the key or the call fails.
// The key is read from the server env, sent only to the Anthropic API, never logged or returned.
import { createHash } from "node:crypto";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { COINGECKO_ID, KVAULT_ID, MAX_BACKTEST_PARTS } from "../../shared/backtest";
import { LOCALES, type Locale } from "../../shared/i18n/locale";
import { PART_RISK_LEVEL, PLAN_PART_IDS, planPart, riskiestPartId, type PlanPartId } from "../../shared/best-fit";
import { redactForLog } from "../_core/errors";
import { cached } from "./cache";

export const EXPLAIN_MODEL = "claude-haiku-5-5";
export const EXPLAIN_MAX_TOKENS = 350;
export const EXPLAIN_TIMEOUT_MS = 8_000;
export const EXPLAIN_TTL_MS = 60 * 60_000;
/** After a failed AI call, serve the rules text for this long before trying the model again. */
const EXPLAIN_FAIL_TTL_MS = 5 * 60_000;
export const EXPLAIN_ENDING = "You choose; your own wallet signs.";
/** The last sentence in each language Plunko speaks; English is EXPLAIN_ENDING. */
export const EXPLAIN_ENDINGS: Readonly<Record<Locale, string>> = Object.freeze({
  en: EXPLAIN_ENDING,
  "pt-BR": "Você escolhe; a sua própria conta assina.",
  es: "Tú eliges; tu propia cuenta firma.",
});
/** How the prompt names the language, plainly, with the form of address Plunko uses. */
const EXPLAIN_LANGUAGE: Readonly<Record<Locale, string>> = Object.freeze({
  en: "in plain English",
  "pt-BR": "in simple Brazilian Portuguese (em português do Brasil simples), speaking to the reader as você",
  es: "in simple, neutral Latin American Spanish (en español latinoamericano neutro y simple), speaking to the reader as tú",
});
const MAX_OUTPUT_CHARS = 1_200;
const MAX_SENTENCES = 8;

/**
 * "safe", "guaranteed" and their relatives, plus the usual ways of saying the same thing. Also
 * "low risk" in any form ("rated low risk", "low-risk"): nobody rated these parts, and the model
 * once wrote that the steady part "is rated low risk" (device check, 9 Dec 2026). A text that
 * says so is replaced by the rules text.
 */
export const BANNED_WORDS =
  /\b(safe|safer|safest|safely|safety|guarantee|guarantees|guaranteed|guaranteeing|risk-free|riskless|no risk|can't lose|cannot lose|sure thing|rated low risk|low risk|low-risk|lowest risk|lowest-risk|rated (as )?(low|lowest|medium|high))\b/i;

/** The same promises in Portuguese and Spanish: safe, guaranteed, risk-free, low risk. */
const BANNED_BY_LOCALE: Readonly<Record<Exclude<Locale, "en">, RegExp>> = Object.freeze({
  "pt-BR": /\b(segur[oa]s?|seguran[çc]a|garantid[oa]s?|garantia|garante|sem risco|risco baixo|baixo risco|n[ãa]o (d[áa]|tem como) perder)\b/i,
  es: /\b(segur[oa]s?|seguridad|garantizad[oa]s?|garant[íi]a|garantiza|sin riesgo|riesgo bajo|bajo riesgo|no (puedes|se puede) perder)\b/i,
});

function localeOf(input: { locale?: Locale }): Locale {
  return input.locale ?? "en";
}

// Labels reach the model, so they are plain words only: no digits (every number must come from
// a numeric field) and nothing that could read as an instruction.
const label = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[A-Za-z][A-Za-z .&'()/-]*$/, "A part label is plain words only.");

const finite = (min: number, max: number) => z.number().finite().min(min).max(max);

export function explainInputSchema() {
  return z
    .object({
      parts: z
        .array(
          z.object({
            id: z.string().refine((id) => id === "keep" || KVAULT_ID.test(id) || COINGECKO_ID.test(id), {
              message: "Unknown part. Use keep, kvault:<vault address> or coingecko:<coin id>.",
            }),
            /** The plan part this is. The server reads its risk level and how it can lose from PLAN_PARTS, never from the request. */
            partId: z.enum(PLAN_PART_IDS).optional(),
            label: label.optional(),
            pct: z.number().int().min(1).max(100),
            /** Yearly rate Plunko last read for this part, percent. */
            ratePct: finite(-100, 1_000).optional(),
          }),
        )
        .min(1)
        .max(MAX_BACKTEST_PARTS),
      /** The plan's riskiest part, computed by the app (riskiestPartId); must match the server's own. */
      riskiestPartId: z.enum(PLAN_PART_IDS).optional(),
      goal: z.object({
        currency: z.enum(["USD", "BRL", "EUR"]),
        months: z.number().int().min(1).max(600).nullable(),
        feeling: z.enum(["calm", "curious", "nervous"]).nullable(),
      }),
      backtest: z
        .object({
          returnPct: finite(-100, 100_000),
          worstDrawdownPct: finite(-100, 100),
          endValue: finite(0, 1e9),
          startValue: finite(0, 1e9).optional(),
          days: z.number().int().min(1).max(3_650).optional(),
          cdbEndValue: finite(0, 1e9).optional(),
          cdbReturnPct: finite(-100, 100_000).optional(),
        })
        .optional(),
      /** The screen's language: the model writes in it, and it is part of the cache key. */
      locale: z.enum(LOCALES).optional(),
    })
    .superRefine((input, ctx) => {
      const total = input.parts.reduce((sum, part) => sum + part.pct, 0);
      if (total !== 100) ctx.addIssue({ code: "custom", path: ["parts"], message: "The parts must add up to 100%." });
      const ids = input.parts.map((part) => part.partId);
      const named = ids.filter((id): id is PlanPartId => id !== undefined);
      if (named.length === 0) {
        if (input.riskiestPartId !== undefined) ctx.addIssue({ code: "custom", path: ["riskiestPartId"], message: "riskiestPartId needs each part's partId." });
        return;
      }
      if (named.length !== ids.length || new Set(named).size !== named.length) {
        ctx.addIssue({ code: "custom", path: ["parts"], message: "Give every part a different partId, or none." });
        return;
      }
      input.parts.forEach((part, index) => {
        if (part.partId !== undefined && planPart(part.partId).backtestId !== part.id) {
          ctx.addIssue({ code: "custom", path: ["parts", index, "id"], message: "The id does not match the part." });
        }
      });
      if (input.riskiestPartId !== riskiestPartId(named)) {
        ctx.addIssue({ code: "custom", path: ["riskiestPartId"], message: "riskiestPartId must be the plan's riskiest part." });
      }
    });
}

export type ExplainInput = z.infer<ReturnType<typeof explainInputSchema>>;

export interface ExplainResult {
  text: string;
  source: "ai" | "rules";
}

/** The Anthropic client's fetch, injectable so tests never reach the network. */
export type ExplainFetch = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface ExplainDeps {
  env: Readonly<Record<string, string | undefined>>;
  fetch?: ExplainFetch;
  timeoutMs?: number;
  now?: () => number;
}

// ---------- facts ----------

type Kind = "cash" | "vault" | "coin";
const RISK: Record<Kind, number> = { cash: 1, vault: 2, coin: 3 };
const RISK_NOTE: Record<Kind, string> = {
  cash: "USDC keeps its dollar value only while Circle holds the reserves behind it",
  vault: "the vault lends the USDC out, so a borrower default, a market crash or a code bug could cost part of the deposit",
  coin: "its price can fall a lot within weeks, and you could get back less than you put in",
};

function kindOf(id: string): Kind {
  if (id === "keep") return "cash";
  return id.startsWith("kvault:") ? "vault" : "coin";
}

function defaultLabel(id: string): string {
  if (id === "keep") return "USDC held as is";
  if (id.startsWith("kvault:")) return "a Kamino USDC vault";
  const coin = id.slice("coingecko:".length).replace(/-/g, " ");
  return coin === "solana" ? "SOL" : coin;
}

interface Part {
  label: string;
  pct: number;
  kind: Kind;
  ratePct?: number;
  /** Set when the request named the plan part; its risk then comes from PLAN_PARTS. */
  partId?: PlanPartId;
  /** "low", "medium"...: the part's own risk level. */
  riskLevel?: string;
  /** How this part can lose money, in its own words (PLAN_PARTS.howLose) or the kind's note. */
  howLose: string;
  /** Every name a reader could use for this part: its label, and the plan part's title. */
  names: string[];
}

/** Other ways the model may name a plan part, beyond its label and title. */
const PART_ALIASES: Record<PlanPartId, string[]> = {
  keep: ["Keep it"],
  steady: ["Steakhouse"],
  higher: ["Real-world loans", "real world loans", "RWA"],
  jitosol: ["JitoSOL", "staked SOL"],
};

function partsOf(input: ExplainInput): Part[] {
  return input.parts.map((part) => {
    const label = part.label ?? defaultLabel(part.id);
    const base = { label, pct: part.pct, kind: kindOf(part.id), ...(part.ratePct !== undefined ? { ratePct: part.ratePct } : {}) };
    if (part.partId === undefined) return { ...base, howLose: RISK_NOTE[base.kind], names: [label] };
    const plan = planPart(part.partId);
    const title = plan.title.replace(/\s*\(.*?\)\s*/g, " ").trim();
    return {
      ...base,
      partId: part.partId,
      riskLevel: PART_RISK_LEVEL[part.partId],
      howLose: plan.howLose,
      names: [...new Set([label, plan.title, title, ...PART_ALIASES[part.partId]])],
    };
  });
}

/** The riskiest part: by the plan's fixed order when the parts are named, else by kind then size. */
function riskiest(parts: Part[], input: ExplainInput): Part {
  if (input.riskiestPartId !== undefined) {
    const top = parts.find((part) => part.partId === input.riskiestPartId);
    if (top) return top;
  }
  return [...parts].sort((a, b) => RISK[b.kind] - RISK[a.kind] || b.pct - a.pct)[0];
}

// ---------- the number check ----------

const key4 = (value: number) => Math.abs(value).toFixed(4);

/** Every number the explanation may print: each input value, its absolute value and its roundings. */
export function allowedNumbers(input: ExplainInput): Set<string> {
  const values: number[] = [input.parts.length];
  for (const part of input.parts) {
    values.push(part.pct);
    if (part.ratePct !== undefined) values.push(part.ratePct);
  }
  if (input.goal.months !== null) {
    values.push(input.goal.months);
    if (input.goal.months % 12 === 0) values.push(input.goal.months / 12);
  }
  if (input.backtest) {
    for (const value of Object.values(input.backtest)) if (typeof value === "number") values.push(value);
  }
  // Each part's own how-it-can-lose text reaches the model, so its numbers may be repeated.
  for (const part of input.parts) if (part.partId !== undefined) values.push(...numbersIn(planPart(part.partId).howLose));
  const allowed = new Set<string>();
  for (const value of values) {
    const a = Math.abs(value);
    allowed.add(key4(a));
    // Each rounding both ways at a half (12.35 may be written 12.4 or 12.3; floats blur the half).
    for (const scale of [1, 10, 100]) {
      allowed.add(key4(Math.round(a * scale - 1e-6) / scale));
      allowed.add(key4(Math.round(a * scale + 1e-6) / scale));
    }
  }
  return allowed;
}

/** The numbers written in a text, with thousands separators removed: "1,234.5" -> 1234.5. */
export function numbersIn(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((raw) => Number(raw.replace(/,(?=\d{3}\b)/g, "").replace(/,/g, "")));
}

export type CheckFailure = "empty" | "too-long" | "banned-word" | "invented-number" | "wrong-riskiest";

const RISKIEST_WORDS = /\b(riskiest|most risky|most risk|most dangerous|biggest risk|largest risk|highest risk)\b/i;
/** "both parts share those dangers": each part's risk is its own, so the text may not merge them. */
const SHARED_RISK =
  /\b(share|shares|sharing)\s+(those|these|the same|this|that|their|similar)\s+(risks?|dangers?)\b|\b(both|all)\s+(parts\s+)?(carry|face|have)\s+the\s+same\s+(risks?|dangers?)\b/i;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Where the text first names the part, or -1. */
function nameAt(text: string, part: Part): number {
  const hits = part.names
    .map((name) => text.search(new RegExp(`(?<![A-Za-z])${escapeRegExp(name)}(?![A-Za-z])`, "i")))
    .filter((at) => at >= 0);
  return hits.length > 0 ? Math.min(...hits) : -1;
}

/**
 * True when the text calls a part other than the riskiest one "riskiest" (or "most risky"), or
 * says the parts share the same dangers. Read clause by clause: the clause holding the word
 * decides; a clause naming no part falls back to its whole sentence. When a clause names both,
 * the part named nearest the word is the one it describes.
 */
export function namesWrongRiskiest(text: string, input: ExplainInput): boolean {
  if (SHARED_RISK.test(text)) return true;
  const parts = partsOf(input);
  if (parts.length < 2) return false;
  const top = riskiest(parts, input);
  const others = parts.filter((part) => part !== top);
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (!RISKIEST_WORDS.test(sentence)) continue;
    const clauses = sentence.split(/[,;:]|\s+(?:while|but|whereas)\s+/i).filter((clause) => RISKIEST_WORDS.test(clause));
    for (const clause of clauses) {
      const namesAny = parts.some((part) => nameAt(clause, part) >= 0);
      const scope = namesAny ? clause : sentence;
      const wrong = others.filter((part) => nameAt(scope, part) >= 0);
      if (wrong.length === 0) continue;
      const topAt = nameAt(scope, top);
      if (topAt < 0) return true;
      const word = scope.search(RISKIEST_WORDS);
      if (wrong.some((part) => Math.abs(nameAt(scope, part) - word) < Math.abs(topAt - word))) return true;
    }
  }
  return false;
}

/** null when the text may be shown; otherwise why not. */
export function checkExplanation(text: string, input: ExplainInput): CheckFailure | null {
  const trimmed = text.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > MAX_OUTPUT_CHARS || (trimmed.match(/[.!?](\s|$)/g) ?? []).length > MAX_SENTENCES) return "too-long";
  if (BANNED_WORDS.test(trimmed)) return "banned-word";
  const locale = localeOf(input);
  if (locale !== "en" && BANNED_BY_LOCALE[locale].test(trimmed)) return "banned-word";
  const allowed = allowedNumbers(input);
  if (numbersIn(trimmed).some((value) => !allowed.has(key4(value)))) return "invented-number";
  if (namesWrongRiskiest(trimmed, input)) return "wrong-riskiest";
  return null;
}

function withEnding(text: string, locale: Locale = "en"): string {
  const ending = EXPLAIN_ENDINGS[locale];
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.endsWith(ending) ? flat : `${flat} ${ending}`;
}

// ---------- the rule-based explanation ----------

function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const [whole, fraction] = Math.abs(rounded).toString().split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${rounded < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function feelingSentence(input: ExplainInput, parts: Part[], top: Part): string | null {
  const steadyPct = parts.filter((part) => part.kind !== "coin").reduce((sum, part) => sum + part.pct, 0);
  const hasCoin = parts.some((part) => part.kind === "coin");
  switch (input.goal.feeling) {
    case "nervous":
      return steadyPct >= 50
        ? "You said drops make you nervous, so most of the money sits in the steadier parts."
        : "You said drops make you nervous, and this mix moves more than that, so look at its worst drop before you choose.";
    case "calm":
      return hasCoin
        ? "You said drops don't worry you much, which fits a mix with a part that can swing."
        : "You said drops don't worry you much; this mix stays on the steadier side anyway.";
    case "curious":
      return top.kind === "coin" && steadyPct >= 50
        ? "You said you're curious, so a smaller part can move while the rest stays steadier."
        : "You said you're curious; look at how the part that moves most behaved before you choose.";
    default:
      return null;
  }
}

export function rulesExplanation(input: ExplainInput): string {
  const parts = partsOf(input);
  const top = riskiest(parts, input);
  const cur = input.goal.currency;
  const when = input.goal.months !== null ? `${input.goal.months} months away` : "with no date set yet";
  const sentences: string[] = [
    `This plan puts ${joinAnd(parts.map((part) => `${part.pct}% in ${part.label}`))} toward a goal in ${cur} ${when}.`,
  ];
  const feeling = feelingSentence(input, parts, top);
  if (feeling) sentences.push(feeling);
  const rated = parts.filter((part) => part.ratePct !== undefined);
  if (rated.length > 0) {
    const rates = rated.map((part) => `${part.label} paid about ${fmt(part.ratePct as number)}% a year`);
    sentences.push(`When Plunko last read the rates, ${joinAnd(rates)}; rates can change.`);
  }
  const bt = input.backtest;
  if (bt) {
    const span = bt.days !== undefined ? ` over the last ${bt.days} days` : "";
    sentences.push(
      `In the backtest${span} this mix ended at ${fmt(bt.endValue)} ${cur}, a ${fmt(bt.returnPct)}% change, and at its worst it sat ${fmt(Math.abs(bt.worstDrawdownPct))}% below its high.`,
    );
    if (bt.cdbEndValue !== undefined) sentences.push(`A CDB over the same days ended at ${fmt(bt.cdbEndValue)} ${cur}.`);
  }
  sentences.push(
    top.partId !== undefined
      ? `The riskiest part is ${top.label}. ${top.howLose.split(/(?<=[.!?])\s+/)[0]}`
      : `The riskiest part is ${top.label}: ${top.howLose}.`,
  );
  sentences.push("Past numbers don't promise future ones.");
  return withEnding(sentences.join(" "));
}

// ---------- the AI explanation ----------

/** The system prompt for the screen's language. The rules stay in English; the answer does not. */
export function explainSystemPrompt(locale: Locale = "en"): string {
  return [
    `You explain a savings plan to a beginner ${EXPLAIN_LANGUAGE[locale]}.`,
    ...SYSTEM_RULES,
    ...(locale === "en" ? [] : ["The banned words above are banned in every language, translated too. Keep the part names exactly as they appear in the facts, and write every number with a decimal point, exactly as in the facts."]),
    `End with exactly this sentence: ${EXPLAIN_ENDINGS[locale]}`,
  ].join("\n");
}

const SYSTEM_RULES = [
  "Write 3 to 5 short sentences on why this mix fits this goal.",
  "Use ONLY the numbers in the facts, written exactly as they appear there. Never calculate, round differently or add any number, date or year that is not in the facts.",
  "Make no promises and no predictions about what the plan will earn.",
  'Never use the words "safe" or "guaranteed", or any form of them.',
  'Never write "low risk", "low-risk" or "rated": nobody rated these parts. riskLevel is only Plunko\'s own order of the parts. Say how a part can lose instead.',
  "The facts name the riskiest part. Call only that part the riskiest; never call any other part the riskiest or the most risky.",
  "Describe each part's risk only from its own riskLevel and howItCanLose text. The parts do not share the same risks: never say they do.",
  "No lists, headings or markdown.",
];

export function explainFacts(input: ExplainInput): string {
  const parts = partsOf(input);
  const top = riskiest(parts, input);
  return JSON.stringify({
    goal: input.goal,
    parts: parts.map((part) => ({
      name: part.label,
      percent: part.pct,
      ...(part.ratePct !== undefined ? { yearlyRatePercentLastRead: part.ratePct } : {}),
      ...(part.riskLevel !== undefined ? { riskLevel: part.riskLevel } : {}),
      howItCanLose: part.howLose,
    })),
    riskiestPart: top.label,
    ...(input.backtest ? { backtest: input.backtest } : {}),
  });
}

class ExplainAiError extends Error {}

async function aiExplanation(input: ExplainInput, apiKey: string, deps: ExplainDeps): Promise<string> {
  const client = new Anthropic({
    apiKey,
    timeout: deps.timeoutMs ?? EXPLAIN_TIMEOUT_MS,
    maxRetries: 0,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  const response = await client.messages.create({
    model: EXPLAIN_MODEL,
    max_tokens: EXPLAIN_MAX_TOKENS,
    // A short, fixed-format answer: no thinking, so the whole token budget goes to the text.
    thinking: { type: "disabled" },
    output_config: { effort: "low" },
    system: explainSystemPrompt(localeOf(input)),
    messages: [{ role: "user", content: `Facts:\n${explainFacts(input)}` }],
  });
  if (response.stop_reason !== "end_turn") throw new ExplainAiError(`stop reason ${response.stop_reason}`);
  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join(" ");
  const failure = checkExplanation(text, input);
  if (failure) throw new ExplainAiError(`output rejected: ${failure}`);
  return withEnding(text, localeOf(input));
}

function inputHash(input: ExplainInput): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32);
}

function describe(error: unknown): string {
  if (error instanceof Anthropic.APIError) return `Anthropic API error ${error.status ?? "(no status)"} ${error.name}`;
  if (error instanceof ExplainAiError) return error.message;
  return error instanceof Error ? error.name : "unknown error";
}

export async function explainPlan(input: ExplainInput, deps: ExplainDeps): Promise<ExplainResult> {
  const apiKey = deps.env.ANTHROPIC_API_KEY?.trim();
  const rules = (): ExplainResult => ({ text: rulesExplanation(input), source: "rules" });
  if (!apiKey) return rules();
  const hash = inputHash(input);
  const now = deps.now?.() ?? Date.now();
  const failed = recentFailures.get(hash);
  if (failed !== undefined && now - failed < EXPLAIN_FAIL_TTL_MS) return rules();
  try {
    return await cached(`explain:ai:${localeOf(input)}:${hash}`, EXPLAIN_TTL_MS, async () => ({
      text: await aiExplanation(input, apiKey, deps),
      source: "ai" as const,
    }));
  } catch (error) {
    // Only the error's class and status: never its message, which could echo request details.
    console.warn(`[kobby] explainPlan: falling back to rules (${redactForLog(describe(error))})`);
    recentFailures.delete(hash);
    recentFailures.set(hash, now);
    while (recentFailures.size > MAX_FAILURES_KEPT) {
      const oldest = recentFailures.keys().next().value;
      if (oldest === undefined) break;
      recentFailures.delete(oldest);
    }
    return rules();
  }
}

const MAX_FAILURES_KEPT = 1_000;
/** Input hash -> when the AI call for it last failed. Bounded; oldest first. */
const recentFailures = new Map<string, number>();

/** Tests only. */
export function resetExplainFailures(): void {
  recentFailures.clear();
}

export function explainDeps(): ExplainDeps {
  return { env: process.env };
}
