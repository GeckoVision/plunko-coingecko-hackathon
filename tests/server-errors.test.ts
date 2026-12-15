import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { UserFacingError, publicErrorMessage } from "../server/_core/errors";
import { formatUserError } from "../server/_core/trpc";
import { BacktestError } from "../server/services/backtest";
import { assertPublicKey } from "../server/services/solana";
import { PotError, buildJoinMessage } from "../shared/pots";
import { ERRORS_EN } from "../shared/i18n/sections/errors.en";
import { ERRORS_ES } from "../shared/i18n/sections/errors.es";
import { ERRORS_PT_BR } from "../shared/i18n/sections/errors.pt-BR";
import type { Tr } from "../shared/i18n/catalog";
import type { Locale } from "../shared/i18n/locale";
import { plainError, plainErrorT, serverErrorLine } from "../shared/plain-error";
import { CodedError, SERVER_ERROR_CODES, fillTemplate, isServerErrorCode, serverErrorEnglish } from "../shared/server-errors";
import { VOICE_BANNED_BY_LOCALE } from "./helpers/i18n-voice";

const SECTIONS = { en: ERRORS_EN, "pt-BR": ERRORS_PT_BR, es: ERRORS_ES } as const;

/** Only serverErrors is read by plain-error, so a Tr built from the section is enough here. */
function trFor(locale: Locale): Tr {
  return { locale, copy: SECTIONS[locale] as unknown as Tr["copy"] };
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** A tRPC client error as the app sees it: the formatter's data on the error. */
function clientError(message: string, data: Record<string, unknown>) {
  return Object.assign(new Error(message), { data });
}

describe("server error codes", () => {
  it("every code has an English, Portuguese and Spanish sentence with the same {placeholders}", () => {
    expect(SERVER_ERROR_CODES.length).toBeGreaterThan(60);
    for (const locale of ["pt-BR", "es"] as const) {
      const codes = SECTIONS[locale].serverErrors.codes;
      expect(Object.keys(codes).sort(), locale).toEqual([...SERVER_ERROR_CODES].sort());
      for (const code of SERVER_ERROR_CODES) {
        const text = codes[code];
        expect(text.trim().length, `${locale} ${code}`).toBeGreaterThan(0);
        expect(placeholders(text), `${locale} ${code}`).toEqual(placeholders(ERRORS_EN.serverErrors.codes[code]));
        expect(text, `${locale} ${code}`).not.toBe(ERRORS_EN.serverErrors.codes[code]);
        for (const rule of VOICE_BANNED_BY_LOCALE[locale]) expect(text, `${locale} ${code}: ${rule}`).not.toMatch(rule);
      }
    }
  });

  it("Spanish never offers Pix", () => {
    expect(JSON.stringify(ERRORS_ES)).not.toMatch(/\bPix\b/);
  });

  it("the message a coded error carries is the English sentence, params filled", () => {
    expect(new UserFacingError("swapAmountZero").message).toBe("Enter an amount above zero.");
    expect(new PotError("potFull", { max: 12 }).message).toBe("This pot is full: 12 people at most.");
    expect(new PotError("potGoalRange", { min: 50, max: 10_000 }).message).toBe("The goal must be between $50 and $10,000.");
    expect(new UserFacingError("relayRefused", {}, "custom English").message).toBe("custom English");
    expect(new BacktestError("backtestTooShort")).toBeInstanceOf(UserFacingError);
    expect(publicErrorMessage(new UserFacingError("relayOff"), "generic", "test")).toBe(serverErrorEnglish("relayOff"));
  });

  it("refusals thrown by the services and the pot rules carry their code", () => {
    try {
      assertPublicKey("nope", "wallet");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(UserFacingError);
      expect((error as UserFacingError).code).toBe("addressInvalidWallet");
      expect((error as Error).message).toBe("That wallet does not look like a Solana address.");
    }
    try {
      buildJoinMessage({ pot: { id: "short", name: "Trip", targetUsd: 500, byMonth: "2027-06" }, memberName: "Ana", address: "x", date: new Date("2026-12-12T00:00:00.000Z"), nonce: "abcdef0123456789" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PotError);
      expect((error as PotError).code).toBe("potCodeUnreadable");
    }
  });

  it("no service throws a sentence instead of a code any more", () => {
    const root = join(__dirname, "..");
    const files = [...readdirSync(join(root, "server/services")).map((f) => `server/services/${f}`), "shared/pots.ts"];
    for (const file of files.filter((f) => f.endsWith(".ts"))) {
      const code = readFileSync(join(root, file), "utf8");
      for (const match of code.matchAll(/new (?:UserFacingError|PotError|BacktestError)\(\s*([^,)]+)/g)) {
        const first = match[1].trim();
        expect(first, `${file}: ${match[0]}`).toMatch(/^"[A-Za-z]+"$|^ADDRESS_CODE\[label\]$/);
        if (first.startsWith('"')) expect(isServerErrorCode(first.slice(1, -1)), `${file}: ${first}`).toBe(true);
      }
    }
  });

  it("fills numbers in each language's digits", () => {
    expect(fillTemplate("{max} people", { max: 10_000 })).toBe("10,000 people");
    expect(fillTemplate("{max} pessoas", { max: 10_000 }, "pt-BR")).toBe("10.000 pessoas");
    expect(fillTemplate("{missing} stays", {})).toBe("{missing} stays");
  });
});

describe("errorFormatter", () => {
  const shape = { message: "x", code: -32600, data: { code: "BAD_REQUEST", httpStatus: 400 } };

  it("adds userCode and userParams for a coded error, thrown directly or as a TRPCError's cause", () => {
    const coded = new PotError("potWalletLimit", { max: 3 });
    expect(formatUserError({ shape, error: coded }).data).toEqual({ ...shape.data, userCode: "potWalletLimit", userParams: { max: 3 } });
    const wrapped = Object.assign(new Error("wrapped"), { cause: coded });
    expect(formatUserError({ shape, error: wrapped }).data.userCode).toBe("potWalletLimit");
  });

  it("leaves any other error's shape alone", () => {
    expect(formatUserError({ shape, error: new Error("upstream https://rpc.example/?key=1") })).toBe(shape);
    expect(formatUserError({ shape, error: Object.assign(new Error("x"), { cause: new Error("y") }) })).toBe(shape);
  });
});

describe("plain errors in the screen's language", () => {
  const coded = clientError("This pot is full: 12 people at most.", { code: "BAD_REQUEST", userCode: "potFull", userParams: { max: 12 } });

  it("translates a known code, with its params", () => {
    expect(serverErrorLine(coded, trFor("pt-BR"))).toBe("Esta caixinha está cheia: no máximo 12 pessoas.");
    expect(serverErrorLine(coded, trFor("es"))).toBe("Esta alcancía está llena: 12 personas como máximo.");
    expect(serverErrorLine(Object.assign(new Error("x"), { shape: { data: { userCode: "swapAmountZero" } } }), trFor("es"))).toBe("Escribe un monto mayor que cero.");
  });

  it("returns null for an unknown code or none, so the caller falls back to English", () => {
    expect(serverErrorLine(clientError("Some new English sentence.", { userCode: "fromTheFuture" }), trFor("pt-BR"))).toBeNull();
    expect(serverErrorLine(new Error("fetch failed"), trFor("pt-BR"))).toBeNull();
    const unknown = plainErrorT("prepareSwap", clientError("Some new English sentence.", { userCode: "fromTheFuture" }), trFor("pt-BR"));
    expect(unknown.line).toBe("O Plunko não conseguiu preparar a troca agora. Tente de novo em um minuto.");
    expect(unknown.detail).toBe("Some new English sentence.");
  });

  it("plainErrorT says the action and the server's sentence, keeping the English behind Details", () => {
    const failed = plainErrorT("prepareSwap", clientError("Enter an amount above zero.", { userCode: "swapAmountZero" }), trFor("pt-BR"), { beforeSend: true });
    expect(failed.line).toBe("O Plunko não conseguiu preparar a troca agora. Digite um valor acima de zero. Nada foi enviado.");
    expect(failed.detail).toBe("Enter an amount above zero.");
    const alreadySaid = plainErrorT("prepareSwap", clientError(serverErrorEnglish("walletAppsOff"), { userCode: "walletAppsOff" }), trFor("es"), { beforeSend: true });
    expect(alreadySaid.line.match(/No se envió nada/g)).toHaveLength(1);
    expect(plainErrorT("readWallet", new Error("Failed to fetch"), trFor("es")).line).toBe("Plunko no pudo leer tu cuenta ahora. Se cortó la conexión. Revisa tu internet e inténtalo de nuevo.");
  });

  it("English plainErrorT reads like plainError, and plainError with a Tr translates a known action phrase", () => {
    expect(plainErrorT("runBacktest", null, trFor("en"))).toEqual(plainError("run the backtest", null));
    expect(plainError("read your wallet", new Error("HTTP 429"), { tr: trFor("pt-BR") }).line).toBe("O Plunko não conseguiu ler a sua conta agora. Uma fonte de dados está ocupada. Tente de novo em um minuto.");
    expect(new CodedError("relayOff")).toBeInstanceOf(Error);
  });
});
