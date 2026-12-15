import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { isRpcError, plainRpcError } from "../shared/rpc-error";

const tr = (locale: "en" | "pt-BR" | "es") => ({ locale, copy: copyFor(locale) });

const RAW_32002 =
  "Solana error #-32002; Decode this error by running `npx @solana/errors decode -- -32002 'dGhpcyBpcyBhIGZha2U='`";

describe("plainRpcError", () => {
  it("turns a raw Solana error code into one plain sentence, the raw text only as details", () => {
    const plain = plainRpcError(RAW_32002);
    expect(plain).not.toBeNull();
    expect(plain?.line).toBe("The network refused this transaction. Nothing was sent.");
    expect(plain?.details).toBe(RAW_32002);
    expect(plain?.line).not.toMatch(/npx|#-32002|Decode/);
  });

  it("reads the other raw node errors the same way", () => {
    for (const raw of [
      "Transaction simulation failed: Error processing Instruction 2: custom program error: 0x1771",
      "failed to send transaction: custom program error: 0x1",
      "Blockhash not found",
      "SolanaError: JSON-RPC error: Internal JSON-RPC error (-32603)",
      "Attempt to debit an account but found no record of a prior credit.",
    ]) {
      expect(plainRpcError(raw)?.line, raw).toBe("The network refused this transaction. Nothing was sent.");
      expect(plainRpcError(raw)?.details, raw).toBe(raw);
    }
  });

  it("says an expired blockhash plainly: prepare it again", () => {
    expect(plainRpcError("Blockhash not found")?.line).toMatch(/network refused/);
    expect(plainRpcError("TransactionExpiredBlockheightExceededError: Signature 4x has expired: block height exceeded.")?.line).toBe(
      "The transaction took too long and expired. Nothing was sent. Prepare it again.",
    );
  });

  it("is null for a sentence Plunko wrote itself, so the caller keeps its own words", () => {
    expect(plainRpcError("Signature cancelled. Nothing more was sent.")).toBeNull();
    expect(plainRpcError("Connect your wallet to sign.")).toBeNull();
    expect(plainRpcError("")).toBeNull();
    expect(plainRpcError(null)).toBeNull();
    expect(isRpcError(RAW_32002)).toBe(true);
    expect(isRpcError("Plunko couldn't check this transaction.")).toBe(false);
  });

  it("speaks Portuguese and Spanish, with the same raw details", () => {
    const pt = plainRpcError(RAW_32002, tr("pt-BR"));
    const es = plainRpcError(RAW_32002, tr("es"));
    expect(pt?.line).toBe("A rede recusou esta transação. Nada foi enviado.");
    expect(es?.line).toBe("La red rechazó esta transacción. No se envió nada.");
    expect(pt?.details).toBe(RAW_32002);
    expect(es?.details).toBe(RAW_32002);
    expect(plainRpcError(RAW_32002, tr("en"))?.line).toBe("The network refused this transaction. Nothing was sent.");
  });
});
