// Plain words for a failure. A screen shows the sentence; the raw message (a tRPC or network
// error, sometimes an English sentence from the server, sometimes not) goes only behind
// "Details", so nothing a user must read is a stack of jargon. A failure the server wrote for the
// user carries a code (shared/server-errors.ts); with a Tr, the screen says it in its language.
import type { Tr } from "./i18n/catalog";
import { ERRORS_EN } from "./i18n/sections/errors.en";
import { fillTemplate, isServerErrorCode, type ServerErrorParams } from "./server-errors";

export type PlainError = { line: string; detail: string | null };

const NETWORK = /failed to fetch|network request failed|networkerror|load failed|timed? ?out|timeout|econn|enotfound|socket/i;
const BUSY = /\b429\b|too many requests|rate.?limit/i;

function rawMessage(error: unknown): string | null {
  if (error instanceof Error) return error.message.trim() || null;
  if (typeof error === "string") return error.trim() || null;
  if (error && typeof error === "object" && "message" in error && typeof (error as { message: unknown }).message === "string") {
    return (error as { message: string }).message.trim() || null;
  }
  return null;
}

export type PlainErrorAction = keyof typeof ERRORS_EN.serverErrors.actions;

/** The code and params a tRPC error carries (errorFormatter in server/_core/trpc.ts), or null. */
function userCodeOf(error: unknown): { code: string; params: ServerErrorParams } | null {
  if (!error || typeof error !== "object") return null;
  const holder = error as { data?: unknown; shape?: { data?: unknown } };
  for (const data of [holder.data, holder.shape?.data]) {
    if (!data || typeof data !== "object") continue;
    const { userCode, userParams } = data as { userCode?: unknown; userParams?: unknown };
    if (typeof userCode !== "string") continue;
    const params: Record<string, string | number> = {};
    if (userParams && typeof userParams === "object") {
      for (const [key, value] of Object.entries(userParams as Record<string, unknown>)) {
        if (typeof value === "string" || typeof value === "number") params[key] = value;
      }
    }
    return { code: userCode, params };
  }
  return null;
}

/**
 * The server's own sentence in the screen's language, when the error carries a code this app
 * knows; null otherwise (an older server, an upstream failure), and the caller falls back.
 */
export function serverErrorLine(error: unknown, tr: Tr): string | null {
  const coded = userCodeOf(error);
  if (!coded || !isServerErrorCode(coded.code)) return null;
  return fillTemplate(tr.copy.serverErrors.codes[coded.code], coded.params, tr.locale);
}

/** The catalog's key for an English action phrase, so the old call sites translate too. */
function actionKey(action: string): PlainErrorAction | null {
  const entries = Object.entries(ERRORS_EN.serverErrors.actions) as [PlainErrorAction, string][];
  return entries.find(([, phrase]) => phrase === action)?.[0] ?? null;
}

function lineFor(actionText: string, raw: string | null, tr: Tr, beforeSend: boolean): string {
  const words = tr.copy.serverErrors.plain;
  let line = fillTemplate(words.couldNot, { action: actionText }, tr.locale);
  if (raw && NETWORK.test(raw)) line += ` ${words.connection}`;
  else if (raw && BUSY.test(raw)) line += ` ${words.busy}`;
  else line += ` ${words.tryLater}`;
  if (beforeSend) line += ` ${words.nothingSent}`;
  return line;
}

/**
 * plainError in the screen's language. A failure the server wrote for the user reads as
 * "Plunko couldn't {action} right now." and then the server's own sentence, translated; anything
 * else reads as plainError does. The raw (English) message stays in `detail`, behind Details.
 */
export function plainErrorT(action: PlainErrorAction, error: unknown, tr: Tr, opts: { beforeSend?: boolean } = {}): PlainError {
  const raw = rawMessage(error);
  const words = tr.copy.serverErrors.plain;
  const actionText = tr.copy.serverErrors.actions[action];
  const server = serverErrorLine(error, tr);
  if (server) {
    const couldNot = fillTemplate(words.couldNot, { action: actionText }, tr.locale);
    const said = /[.!?]$/.test(server) ? server : `${server}.`;
    const sentAlready = raw !== null && /Nothing was (?:sent|prepared|opened|signed)/.test(raw);
    return { line: `${couldNot} ${said}${opts.beforeSend && !sentAlready ? ` ${words.nothingSent}` : ""}`, detail: raw };
  }
  return { line: lineFor(actionText, raw, tr, opts.beforeSend === true), detail: raw };
}

/**
 * "Plunko couldn't {action} right now." plus the likely reason in plain words. `beforeSend`
 * adds "Nothing was sent." for a failure that happened before any wallet was asked to sign.
 * With `tr`, a known action phrase and a coded server error are said in the screen's language.
 */
export function plainError(action: string, error: unknown, opts: { beforeSend?: boolean; tr?: Tr } = {}): PlainError {
  if (opts.tr) {
    const key = actionKey(action);
    if (key) return plainErrorT(key, error, opts.tr, opts);
    return { line: lineFor(action, rawMessage(error), opts.tr, opts.beforeSend === true), detail: rawMessage(error) };
  }
  const raw = rawMessage(error);
  let line = `Plunko couldn't ${action} right now.`;
  if (raw && NETWORK.test(raw)) line += " The connection dropped. Check your internet and try again.";
  else if (raw && BUSY.test(raw)) line += " A data source is busy. Try again in a minute.";
  else line += " Try again in a minute.";
  if (opts.beforeSend) line += " Nothing was sent.";
  return { line, detail: raw };
}

const TRAILING_NOTHING = /\s*Nothing was (?:prepared|sent|signed or sent|signed)\.\s*$/;

/**
 * A refusal that happened before anything reached the wallet: the reason in one sentence, then
 * "Nothing was sent." exactly once, whatever ending the reason already carried.
 */
export function nothingSentLine(reason: string | null | undefined, fallback = "Plunko couldn't prepare this."): string {
  const text = (reason ?? "").trim() || fallback;
  const body = text.replace(TRAILING_NOTHING, "").trim() || fallback;
  const sentence = /[.!?]$/.test(body) ? body : `${body}.`;
  return `${sentence} Nothing was sent.`;
}
