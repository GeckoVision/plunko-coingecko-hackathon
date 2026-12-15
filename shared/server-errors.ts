// Errors Plunko wrote for the user, as a code and its params (i18n plan §4, part 2c). The server
// throws a CodedError; its message is the English sentence (shared/i18n/sections/errors.en.ts),
// so logs and older clients read what they always read. The tRPC error formatter
// (server/_core/trpc.ts) also sends the code and params, and the app writes the sentence in the
// screen's language (shared/plain-error.ts). Pure: no React, no catalog import at run time.
import { formatNumber } from "./i18n/format";
import type { Locale } from "./i18n/locale";
import { ERRORS_EN } from "./i18n/sections/errors.en";

export type ServerErrorCode = keyof typeof ERRORS_EN.serverErrors.codes;

/** A param is a word the server already knows (a reason, a count); numbers take the screen's digits. */
export type ServerErrorParams = Readonly<Record<string, string | number>>;

export const SERVER_ERROR_CODES = Object.freeze(Object.keys(ERRORS_EN.serverErrors.codes) as ServerErrorCode[]);

export function isServerErrorCode(value: unknown): value is ServerErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ERRORS_EN.serverErrors.codes, value);
}

/** "{max} pots" with {max: 3} as "3 pots". A missing param stays as its {placeholder}. */
export function fillTemplate(template: string, params: ServerErrorParams = {}, locale: Locale = "en"): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    return typeof value === "number" ? formatNumber(value, locale) : value;
  });
}

/** The English sentence for a code: the message the server writes. */
export function serverErrorEnglish(code: ServerErrorCode, params: ServerErrorParams = {}): string {
  return fillTemplate(ERRORS_EN.serverErrors.codes[code], params, "en");
}

/** An error whose sentence Plunko wrote, carried as a code so each screen can say it in its language. */
export class CodedError extends Error {
  readonly code: ServerErrorCode;
  readonly params: ServerErrorParams;

  constructor(code: ServerErrorCode, params: ServerErrorParams = {}, englishFallback?: string) {
    super(englishFallback ?? serverErrorEnglish(code, params));
    this.code = code;
    this.params = params;
  }
}
