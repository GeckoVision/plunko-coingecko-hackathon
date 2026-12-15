// Part 2b, the move-money screens: Receive, Send, the shared pots, Track, Take out, It's in your
// wallet, Goal reached and Export my account read their words from the catalog (useCopy / useT),
// write no capitalised English inline, and no longer format with en-US.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { potErrorLine, potIdFromText, potInviteText, POT_ERRORS } from "../shared/pots";
import { SEND_REFUSALS, formatAtomicUsd, sendRefusalLine } from "../shared/send";
import { RENT_EXEMPT_LAMPORTS, SOL_DUST_LEFT, solSendProblem } from "../shared/send-sol";
import { arrivesLine, backInWalletLine, beforeDateCard, goalReachedRows, takeOutAsk } from "../shared/take-out";
import { addLabel, countedPhrases, missedMonthText, monthDoneLine, welcomeBackLine } from "../shared/track-copy";
import { englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const SCREENS = [
  "app/money/receive.tsx",
  "app/money/send.tsx",
  "app/pot/[id].tsx",
  "app/pot/join.tsx",
  "app/pot/new.tsx",
  "components/kobby/pots-ui.tsx",
  "app/plan/track.tsx",
  "app/take-out.tsx",
  "app/take-out-done.tsx",
  "app/goal-reached.tsx",
  "app/me/export.tsx",
  "components/kobby/secure-export.tsx",
  "components/kobby/secure-export.native.tsx",
];

const MODULES = ["shared/send.ts", "shared/send-sol.ts", "shared/pots.ts", "shared/take-out.ts", "shared/track-copy.ts", "shared/export-account.ts"];

const pt = { copy: copyFor("pt-BR"), locale: "pt-BR" as const };
const es = { copy: copyFor("es"), locale: "es" as const };

describe("the move-money screens read the catalog", () => {
  it("write no capitalised English inline", () => {
    for (const file of SCREENS) expect(englishJsxLiterals(read(file)), file).toEqual([]);
  });

  it("read useCopy() or useT()", () => {
    for (const file of SCREENS) expect(read(file), file).toMatch(/useCopy\(\)|useT\(\)/);
  });

  it("no longer format with en-US", () => {
    for (const file of [...SCREENS, ...MODULES]) expect(read(file), file).not.toMatch(/toLocale(Time)?String\("en-US"|Intl\.NumberFormat\("en-US"/);
  });
});

describe("the move-money helpers speak the screen's language", () => {
  it("keep their English without a Tr", () => {
    expect(arrivesLine(298.5)).toBe("You get about $298.50 USDC");
    expect(backInWalletLine(null)).toBe("Your money is back in your wallet, as USDC.");
    expect(formatAtomicUsd(12_500_000n)).toBe("$12.50");
    expect(addLabel({ now: new Date(2026, 11, 12), monthly: 84, currency: "USD" })).toBe("Add December's $84");
    expect(solSendProblem({ balance: 1_000_000n, lamports: 500_000n, recipientExists: true })).toBe(SOL_DUST_LEFT);
  });

  it("write Portuguese and Spanish amounts, months and dates", () => {
    expect(arrivesLine(298.5, pt)).toBe("Você recebe cerca de US$ 298,50 em USDC");
    expect(backInWalletLine(1234.5, es)).toBe("US$ 1.234,50 volvió a tu cuenta, en USDC.");
    expect(formatAtomicUsd(12_500_000n, pt)).toBe("US$ 12,50");
    expect(addLabel({ now: new Date(2026, 11, 12), monthly: 84, currency: "USD" }, pt)).toBe("Adicionar US$ 84 de dezembro");
    expect(monthDoneLine({ now: new Date(2026, 11, 12), monthsLeft: 1, phrase: "Lisboa" }, es)).toBe("Diciembre está hecho. Falta 1 mes para Lisboa.");
    expect(beforeDateCard({ goalBy: "2027-06", now: new Date(2026, 11, 12), part: "steady" }, pt)?.heading).toBe("A sua data é junho de 2027. Se você retirar agora:");
    expect(takeOutAsk({ choice: "part", typed: 500, heldUsd: 100 }, es)).toEqual({ ok: false, problem: "Hay unos US$ 100 en este fondo de ahorro. Escribe ese monto o menos." });
    expect(goalReachedRows({ savedUsd: 1000, putInUsd: 900, depositMonths: [], firstDepositDay: null, goalBy: null }, pt).map((r) => r.label)).toEqual(["Guardado", "Rendeu"]);
    expect(welcomeBackLine({ lastOpenDay: "2026-11-01", today: "2026-12-12", phraseCap: "Lisboa", saved: 340, target: 1500 }, pt)).toBe(
      "Que bom ver você de volta. Lisboa está onde você deixou: US$ 340 de US$ 1.500.",
    );
    const missed = missedMonthText({ month: "2026-11", phrase: "Lisboa", saved: 0, target: 1200, currency: "USD", goalBy: "2027-12", now: new Date(2026, 11, 12) }, es);
    expect(missed.line).toMatch(/^Ningún depósito con Plunko en noviembre\./);
    expect(missed.keepLabel).toBe("Mantener diciembre de 2027");
  });

  it("shows the minimum SOL with each language's decimal mark", () => {
    expect(solSendProblem({ balance: 1_000_000n, lamports: 500_000n, recipientExists: true }, pt)).toContain("0,00089088 SOL");
    expect(RENT_EXEMPT_LAMPORTS).toBe(890_880n);
  });

  it("turns the English refusals into the reader's language and leaves other text alone", () => {
    expect(sendRefusalLine(SEND_REFUSALS.ownWallet, pt)).toBe("Essa é a sua própria conta.");
    expect(sendRefusalLine(SEND_REFUSALS.cap("$50"), es)).toBe("Plunko envía hasta US$ 50 por vez.");
    expect(sendRefusalLine("Something the wallet said", es)).toBe("Something the wallet said");
    expect(sendRefusalLine(SEND_REFUSALS.ownWallet)).toBe(SEND_REFUSALS.ownWallet);
    expect(potErrorLine(POT_ERRORS.tooOld, es)).toBe("Esa firma es demasiado antigua. Firma de nuevo.");
    expect(potErrorLine("The goal must be between $10 and $100,000.", pt)).toBe("A meta precisa ficar entre US$ 10 e US$ 100.000.");
    expect(countedPhrases(["the USDC in your wallet", "something new"], pt)).toEqual(["o USDC na sua conta", "something new"]);
  });

  it("writes the invite in the reader's language, and still reads a translated invite's code", () => {
    const id = "4Nd1x9QmBq9KfT3sLzWv2a";
    const invite = potInviteText({ id, name: "Viagem" }, "https://plunko.app", pt);
    expect(invite).toMatch(/^Entre na minha caixinha compartilhada "Viagem"/);
    expect(potIdFromText(invite.split("\n").slice(0, 3).join("\n"))).toBe(id);
    expect(potIdFromText(`Código: ${id}`)).toBe(id);
  });
});
