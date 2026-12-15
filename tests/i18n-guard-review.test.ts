import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { fundingCheck, fundingLines, formatLamports, lostRentLine, reviewCostRows, sendReadiness, swapAmountCheck, vaultReviewRows } from "../shared/buy";
import { CATALOGS, copyFor } from "../shared/i18n/catalog";
import { LOCALES, type Locale } from "../shared/i18n/locale";
import { depositsBanner, queueWarningLine, RELAY_NO_USDC_ACCOUNT, VAULT_HIGHER_OFF_REASON, VAULT_OFF_REASON, vaultRefusal, vaultRefusalLine } from "../shared/vault";
import { WALLET_MESSAGES, walletMessage } from "../shared/wallet-messages";
import { englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const tr = (locale: Locale) => ({ locale, copy: copyFor(locale) });

/** Every leaf path of an object (strings and functions). */
function paths(node: unknown, path = ""): string[] {
  if (typeof node === "string" || typeof node === "function") return [path];
  if (node && typeof node === "object") return Object.entries(node).flatMap(([key, value]) => paths(value, path ? `${path}.${key}` : key));
  return [path];
}

const SCREENS = ["components/kobby/vault-review.tsx", "components/kobby/trade-review.tsx", "components/kobby/wallet-status.tsx", "components/kobby/buy-ui.tsx"];

describe("the review screens read the catalog", () => {
  for (const file of SCREENS) {
    it(`${file} writes no English inline and reads useT()`, () => {
      const code = read(file);
      expect(englishJsxLiterals(code), file).toEqual([]);
      expect(code, file).toMatch(/useCopy\(\)|useT\(\)/);
    });
  }

  it("no touched file formats with en-US", () => {
    for (const file of [...SCREENS, "shared/buy.ts", "shared/vault.ts", "shared/rpc-error.ts", "shared/wallet-messages.ts", "lib/wallet/use-trade-review.ts"]) {
      expect(read(file), file).not.toMatch(/"en-US"/);
    }
  });

  it("every language fills the review section with exactly the English keys", () => {
    const english = paths(CATALOGS.en.review).sort();
    for (const locale of LOCALES) expect(paths(CATALOGS[locale].review).sort(), locale).toEqual(english);
  });
});

describe("the wallet path's messages", () => {
  it("each English sentence still appears in its lib/wallet source, so the table cannot drift", () => {
    const sources = [
      "lib/wallet/trade-phone.ts",
      "lib/wallet/vault-phone.ts",
      "lib/wallet/use-trade-review.ts",
      "lib/wallet/trade-send.ts",
      "lib/wallet/relay-send.ts",
      "lib/wallet/wallet-provider.tsx",
      "lib/wallet/wallet-provider.native.tsx",
      "lib/wallet/vault-guard.ts",
    ]
      .map(read)
      .join("\n");
    for (const [id, text] of Object.entries(WALLET_MESSAGES)) expect(sources, id).toContain(text);
  });

  it("English keeps a sentence as it is; Portuguese and Spanish translate the ones they know", () => {
    expect(walletMessage(WALLET_MESSAGES.signatureCancelled)).toEqual({ line: WALLET_MESSAGES.signatureCancelled, details: null });
    expect(walletMessage(WALLET_MESSAGES.signatureCancelled, tr("pt-BR")).line).toBe("Assinatura cancelada. Nada mais foi enviado.");
    expect(walletMessage(WALLET_MESSAGES.signatureCancelled, tr("es")).line).toBe("Firma cancelada. No se envió nada más.");
    expect(walletMessage("The transaction is 1300 bytes; Solana accepts at most 1232. Nothing was sent.", tr("pt-BR")).line).toBe(
      "A transação tem 1300 bytes; a Solana aceita no máximo 1232. Nada foi enviado.",
    );
  });

  it("a sentence it does not know shows the plain line, the original behind Details", () => {
    const guard = walletMessage("The vault instruction names a different vault than the one you chose.", tr("es"), "guard");
    expect(guard.line).toBe(copyFor("es").review.messageLines.guardRefused);
    expect(guard.details).toBe("The vault instruction names a different vault than the one you chose.");
    expect(walletMessage("User rejected the request", tr("pt-BR")).line).toBe("A carteira não enviou a transação.");
    expect(walletMessage("The vault instruction names a different vault than the one you chose.").line).toMatch(/^The vault instruction/);
  });

  it("a raw RPC error reads as one plain sentence in every language, raw text behind Details", () => {
    const raw = "Solana error #-32002; Decode this error by running `npx @solana/errors decode -- -32002 'abc'`";
    expect(walletMessage(raw)).toEqual({ line: "The network refused this transaction. Nothing was sent.", details: raw });
    expect(walletMessage(raw, tr("pt-BR")).line).toBe("A rede recusou esta transação. Nada foi enviado.");
    expect(walletMessage(raw, tr("es"), "guard").details).toBe(raw);
  });
});

describe("the review numbers in each language", () => {
  it("writes SOL and USDC with the language's decimal mark, English unchanged", () => {
    expect(formatLamports(5000n)).toBe("0.000005 SOL");
    expect(formatLamports(5000n, tr("pt-BR"))).toBe("0,000005 SOL");
    expect(formatLamports(1_234_500_000_000n, tr("es"))).toBe("1.234,5 SOL");
    expect(reviewCostRows({ networkFee: 5000n, accountCost: { lamports: 2_039_280n, refundable: 2_039_280n } }, tr("pt-BR"))).toEqual([
      { label: "Taxa da rede", value: "0,000005 SOL" },
      { label: "Custo único de conta", value: "0,00203928 SOL, volta se você fechar a conta" },
    ]);
    expect(reviewCostRows({ networkFee: null, accountCost: null, relayPaid: true }, tr("es"))).toEqual([{ label: "Comisión de red", value: "La paga Plunko" }]);
  });

  it("keeps the English sentences byte for byte without a Tr", () => {
    expect(sendReadiness({ mode: "wallet", connected: null, owner: "x", simulationsOk: true, guardOk: true, fundingOk: true, sending: false }).reason).toBe(
      "Connect your wallet to sign.",
    );
    expect(swapAmountCheck({ from: "USDC", amountUi: 60, solPriceUsd: 150 }).reason).toBe("Plunko moves at most $50 per transaction. Choose a smaller amount.");
    expect(swapAmountCheck({ from: "USDC", amountUi: 60, solPriceUsd: 150 }, tr("pt-BR")).reason).toBe("O Plunko move no máximo US$ 50 por transação. Escolha um valor menor.");
    expect(lostRentLine(2, 150)).toBe(
      "This range needs 2 new price-range accounts in the pool: 0.143 SOL (about $21.43) of rent that doesn't come back when you close. Plunko counts it toward the $50 limit.",
    );
    expect(lostRentLine(1, null, tr("es"))).toContain("0,071 SOL");
  });

  it("says a shortfall in the screen's language from the same funding result", () => {
    const result = fundingCheck({ lamports: 0n, usdcAtomic: 0n }, { lamports: 10_000_000n, usdcAtomic: 12_500_000n, rentLamports: 2_039_280n });
    expect(result.lines).toEqual(fundingLines(result));
    expect(result.lines[0]).toMatch(/^You need 0.01 SOL more\. 0.00203928 SOL of it opens/);
    expect(fundingLines(result, tr("pt-BR"))).toEqual([
      "Faltam 0,01 SOL. 0,00203928 SOL disso abre uma conta de token nova para você, e esse valor volta se um dia você fechar essa conta.",
      "Faltam 12,5 USDC para isto.",
    ]);
  });

  it("labels a vault move's rows in the screen's language", () => {
    const request = { action: "deposit", owner: "o", vault: "v", atomic: "12500000" } as const;
    const prepared = { ok: true, action: "deposit", atomic: "12500000" } as never;
    expect(vaultReviewRows(request, prepared, 9_350_241n, tr("es"))).toEqual([
      { label: "Pones", value: "12,5 USDC" },
      { label: "Participaciones que esperas", value: "unos 9,350241" },
    ]);
  });
});

describe("the vault lines in each language", () => {
  it("keeps English as it was and translates the queue warning", () => {
    expect(queueWarningLine(null)).toBe(
      "Almost all of this vault is lent out. Almost nothing can come out instantly, so a withdrawal waits until borrowers repay or new deposits arrive. Kamino gives no usual wait time.",
    );
    expect(queueWarningLine({ instantUsd: 1_200_000, tvlUsd: 22_600_000 })).toMatch(/^Right now about \$1\.2M of this vault's \$22\.6M/);
    expect(queueWarningLine({ instantUsd: 1_200_000, tvlUsd: 22_600_000 }, tr("pt-BR"))).toMatch(/^Agora cerca de US\$ 1,2 mi dos US\$ 22,6 mi deste cofre/);
    expect(queueWarningLine({ instantUsd: 900, tvlUsd: 22_600_000 }, tr("es"))).toMatch(/Casi nada puede salir al momento/);
  });

  it("translates the refusals it knows and keeps the server's words behind Details otherwise", () => {
    expect(vaultRefusalLine("deposit", VAULT_OFF_REASON)).toBe("Vault deposits are switched off right now. Nothing was sent.");
    expect(vaultRefusalLine("deposit", VAULT_OFF_REASON, tr("pt-BR"))).toBe("Os depósitos no cofre estão desligados agora. Nada foi enviado.");
    expect(vaultRefusalLine("withdraw", VAULT_HIGHER_OFF_REASON, tr("es"))).toBe("Los retiros de la bóveda de mayor rendimiento están apagados en este momento. No se envió nada.");
    expect(vaultRefusalLine("withdraw", RELAY_NO_USDC_ACCOUNT, tr("pt-BR"))).toMatch(/^A sua conta Plunko ainda não tem uma conta de USDC/);
    expect(vaultRefusal("withdraw", "Kamino returned 503.", tr("es"))).toEqual({ line: "Plunko no pudo preparar esto. No se envió nada.", details: "Kamino returned 503." });
    expect(vaultRefusalLine("withdraw", "Kamino returned 503.")).toBe("Kamino returned 503. Nothing was sent.");
  });

  it("words both deposit banners in each language", () => {
    expect(depositsBanner("off", "higher").title).toBe("Higher-yield vault deposits are switched off right now");
    expect(depositsBanner("off", "higher", tr("pt-BR")).title).toBe("Os depósitos no cofre de rendimento maior estão desligados agora");
    expect(depositsBanner("unknown", "steady", tr("es")).body).toMatch(/^Plunko no va a adivinar/);
  });
});
