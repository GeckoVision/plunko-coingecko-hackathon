import { CodedError } from "../../shared/server-errors";

/**
 * An error whose message Plunko wrote for the user: a code and its params (shared/server-errors.ts),
 * so the app can say it in the screen's language; its message is the English sentence. Anything
 * else is upstream text (RPC, SDK, Meteora API) and may carry a URL — a keyed RPC URL included —
 * so it never reaches a client.
 */
export class UserFacingError extends CodedError {}

const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]+/gi;
const SECRET_PARAM = /\b(api[-_]?key|key|token|secret|auth)=([^&\s"']+)/gi;

export function redactForLog(text: string): string {
  return text.replace(URL_PATTERN, "[url]").replace(SECRET_PARAM, "$1=[redacted]").slice(0, 500);
}

/** Log the upstream detail server-side (no URLs) and give the client text that is safe to show. */
export function publicErrorMessage(error: unknown, generic: string, context: string): string {
  if (error instanceof UserFacingError) return error.message;
  const detail = error instanceof Error ? error.message : String(error);
  console.warn(`[kobby] ${context}: ${redactForLog(detail)}`);
  return generic;
}
