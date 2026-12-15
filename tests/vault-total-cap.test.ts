// The savings total (founder, 14 Dec 2026): a vault deposit is limited by what the saver already
// holds across BOTH pinned Kamino vaults plus the deposit, not by $50 per transaction. The server
// reads the position from Solana (share balances) and Kamino (tokens per share), refuses over the
// total with the room left, and refuses when it cannot read the position. Swaps and positions keep
// their $50 per transaction.
import { PublicKey, type Connection } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { PHONE_TRADE_POLICY, PHONE_VAULT_POLICY } from "../lib/wallet/phone-policy";
import { serverTradePolicy, tradeMaxUsd, vaultTotalMaxUsd } from "../server/services/trade-config";
import { vaultDepositPrepare, type VaultDeps } from "../server/services/vault";
import { savedAcrossVaults } from "../server/services/vault-liquidity";
import { swapAmountCheck } from "../shared/buy";
import { copyFor } from "../shared/i18n/catalog";
import type { Locale } from "../shared/i18n/locale";
import { DEFAULT_TRADE_MAX_USD, VAULT_TOTAL_CEILING_USD, VAULT_TOTAL_DEFAULT_USD } from "../shared/trade";
import {
  HIGHER_VAULT,
  parseVaultTotalReason,
  refusalDollars,
  usdcForShares,
  VAULT_POSITION_UNREAD,
  vaultRefusalLine,
  vaultRoomUsd,
  vaultTotalCap,
  vaultTotalFullReason,
  vaultTotalRoomReason,
  type VaultInstant,
} from "../shared/vault";
import { ata } from "./helpers/trade-builders";
import { tokenAccount, type Ledger } from "./helpers/trade-ledger";
import {
  depositLedger,
  fakeKamino,
  fakeVaultConnection,
  HIGHER_SHARES,
  HIGHER_TOKENS_PER_SHARE,
  KTX_OWNER,
  OWNER,
  SHARE_ATA,
  SHARES,
  TOKENS_PER_SHARE,
  USDC,
  type KaminoResponses,
} from "./helpers/vault-fixtures";

const ENV = { KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on" };
const HIGHER_SHARE_ATA = ata(OWNER, HIGHER_SHARES);
const usdc = (dollars: number) => BigInt(Math.round(dollars * 1e6));
const INSTANT: VaultInstant = {
  ok: true,
  part: "steady",
  vault: "x",
  instantUsd: 1_000_000,
  instantPct: 0.5,
  tvlUsd: 2_000_000,
  idleUsd: 0,
  queuedUsd: 0,
  asOf: "2026-12-14T00:00:00.000Z",
  readAt: "2026-12-14T00:00:00.000Z",
  stale: false,
  source: "Kamino API",
};

function deps(ledger: Ledger, options: { env?: Record<string, string>; saved?: VaultDeps["saved"]; kamino?: KaminoResponses; relay?: () => Promise<string> } = {}) {
  const kamino = fakeKamino(options.kamino);
  const node = fakeVaultConnection(ledger);
  const value: VaultDeps = {
    fetch: kamino.fetch,
    connection: node.connection as unknown as Connection,
    env: options.env ?? ENV,
    now: () => Date.parse("2026-12-14T05:00:00Z"),
    instant: async () => INSTANT,
    ...(options.saved ? { saved: options.saved } : {}),
    ...(options.relay ? { relayFeePayer: options.relay } : {}),
  };
  return { deps: value, kamino };
}

const posted = (kamino: ReturnType<typeof fakeKamino>) => kamino.calls.filter((call) => call.method === "POST");

describe("KOBBY_VAULT_TOTAL_MAX_USD", () => {
  it("defaults to $500 under a compiled $10,000 ceiling", () => {
    expect(VAULT_TOTAL_DEFAULT_USD).toBe(500);
    expect(VAULT_TOTAL_CEILING_USD).toBe(10_000);
    expect(vaultTotalMaxUsd({})).toBe(500);
  });

  it("takes any value in (0, ceiling], lower or higher than the default", () => {
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "200" })).toBe(200);
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: " 2500 " })).toBe(2_500);
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "750.5" })).toBe(750.5);
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "10000" })).toBe(10_000);
  });

  it("holds a value above the ceiling at the ceiling", () => {
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "10000.01" })).toBe(10_000);
    expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "1000000" })).toBe(10_000);
  });

  it("never turns a broken value into 'no cap': empty, unreadable, zero or below is the default", () => {
    for (const raw of ["", "   ", "lots", "0", "-5", "NaN", "Infinity", "-Infinity", "5 hundred"]) {
      expect(vaultTotalMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: raw }), JSON.stringify(raw)).toBe(500);
    }
  });

  it("is independent of KOBBY_TRADE_MAX_USD", () => {
    expect(vaultTotalMaxUsd({ KOBBY_TRADE_MAX_USD: "5" })).toBe(500);
    expect(tradeMaxUsd({ KOBBY_VAULT_TOTAL_MAX_USD: "5000" })).toBe(50);
  });
});

describe("the legacy Advanced tools keep $50 per transaction", () => {
  it("on the server, on the phone and in the swap check", () => {
    expect(DEFAULT_TRADE_MAX_USD).toBe(50);
    expect(tradeMaxUsd({})).toBe(50);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "500" })).toBe(50);
    expect(tradeMaxUsd({ KOBBY_TRADE_MAX_USD: "20" })).toBe(20);
    expect(serverTradePolicy({ KOBBY_VAULT_TOTAL_MAX_USD: "5000" }).capUsd).toBe(50);
    expect(PHONE_TRADE_POLICY.capUsd).toBe(50);
    expect(swapAmountCheck({ from: "USDC", amountUi: 50.01, solPriceUsd: 150 }).ok).toBe(false);
    expect(swapAmountCheck({ from: "USDC", amountUi: 50, solPriceUsd: 150 }).ok).toBe(true);
  });

  it("while one vault deposit on the phone is held to the ceiling, not $50", () => {
    expect(PHONE_VAULT_POLICY.capUsd).toBe(VAULT_TOTAL_CEILING_USD);
    expect(Object.isFrozen(PHONE_VAULT_POLICY)).toBe(true);
  });
});

describe("vaultDepositPrepare: the total across both vaults", () => {
  it("prepares a deposit under the total, and says the room that was left", async () => {
    const { deps: d, kamino } = deps(depositLedger(10_000_000n), { saved: async () => usdc(100) });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.totalCapUsd).toBe(500);
    expect(prepared.capUsd).toBe(500);
    expect(prepared.roomUsd).toBe(400);
    expect(posted(kamino)).toHaveLength(1);
  });

  it("prepares a deposit that lands exactly on the total", async () => {
    const { deps: d } = deps(depositLedger(10_000_000n), { saved: async () => usdc(490) });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBeNull();
    expect(prepared.ok).toBe(true);
    expect(prepared.roomUsd).toBe(10);
  });

  it("refuses one base unit over the total, before Kamino is asked, with the room rounded down", async () => {
    const { deps: d, kamino } = deps(depositLedger(10_000_000n), { saved: async () => usdc(490) + 1n });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe("You can add up to $9.99 more while Plunko is new: savings are limited to $500.00 in total. Nothing was prepared.");
    expect(prepared.roomUsd).toBe(9.99);
    expect(prepared.valueUsd).toBe(10);
    expect(prepared.groups).toEqual([]);
    expect(kamino.calls).toHaveLength(0);
  });

  it("refuses over the total with the right room left", async () => {
    const { deps: d, kamino } = deps(depositLedger(10_000_000n), { saved: async () => usdc(123.45) });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 400 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe(vaultTotalRoomReason(376.55, 500));
    expect(prepared.reason).toBe("You can add up to $376.55 more while Plunko is new: savings are limited to $500.00 in total. Nothing was prepared.");
    expect(prepared.roomUsd).toBe(376.55);
    expect(kamino.calls).toHaveLength(0);
  });

  it("has no separate per-deposit limit: a single deposit may use all the room, above the old $50", async () => {
    // The live total from the env; the recorded KTX deposit is 10 USDC, so a larger ask reaches the
    // builder and the guard (and stops there on the amount, not on any cap).
    const { deps: d, kamino } = deps(depositLedger(10_000_000n), { env: { ...ENV, KOBBY_VAULT_TOTAL_MAX_USD: "2000" }, saved: async () => 0n });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 2_000 }, d);
    expect(posted(kamino)).toHaveLength(1);
    expect(prepared.reason).not.toMatch(/at most|more while Plunko is new|limit/);
    expect(prepared.roomUsd).toBe(2_000);
  });

  it("says the total is reached when nothing is left (or the total was lowered below what is held)", async () => {
    for (const held of [usdc(500), usdc(500) - 5_000n, usdc(800)]) {
      const { deps: d, kamino } = deps(depositLedger(1_000_000n), { saved: async () => held });
      const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 1 }, d);
      expect(prepared.ok).toBe(false);
      expect(prepared.reason).toBe("Your savings have reached the $500.00 limit while Plunko is new, so nothing more can go in yet. Nothing was prepared.");
      expect(prepared.roomUsd).toBe(0);
      expect(kamino.calls).toHaveLength(0);
    }
  });

  it("follows a lower or higher env total", async () => {
    const { deps: low } = deps(depositLedger(30_000_000n), { env: { ...ENV, KOBBY_VAULT_TOTAL_MAX_USD: "35" }, saved: async () => usdc(10) });
    expect((await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 30 }, low)).reason).toBe(vaultTotalRoomReason(25, 35));
    const { deps: high } = deps(depositLedger(30_000_000n), { env: { ...ENV, KOBBY_VAULT_TOTAL_MAX_USD: "99999" }, saved: async () => usdc(9_990) });
    expect((await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 30 }, high)).reason).toBe(vaultTotalRoomReason(10, 10_000));
  });

  it("refuses when the position cannot be read, and never prepares without the total", async () => {
    for (const saved of [
      async () => {
        throw new Error("rpc down https://rpc.example/?api-key=secret");
      },
      async () => -1n,
      async () => 5 as unknown as bigint,
    ]) {
      const { deps: d, kamino } = deps(depositLedger(10_000_000n), { saved });
      const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
      expect(prepared.ok).toBe(false);
      expect(prepared.reason).toBe(VAULT_POSITION_UNREAD);
      expect(prepared.reason).toBe("Plunko couldn't read how much you already have saved, so it can't check the limit while Plunko is new. Nothing was prepared.");
      expect(prepared.roomUsd).toBeNull();
      expect(posted(kamino)).toHaveLength(0);
    }
  });

  it("checks the total on the relay path and the higher-yield vault too, before anything else is asked", async () => {
    let asked = 0;
    const relay = async () => {
      asked += 1;
      return PublicKey.unique().toBase58();
    };
    const { deps: d, kamino } = deps(depositLedger(10_000_000n), { saved: async () => usdc(495), relay });
    const relayed = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, relay: true }, d);
    expect(relayed.reason).toBe(vaultTotalRoomReason(5, 500));
    expect(asked).toBe(0);
    const higher = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10, part: "higher", queueAcknowledged: true }, d);
    expect(higher.reason).toBe(vaultTotalRoomReason(5, 500));
    expect(kamino.calls).toHaveLength(0);
  });
});

describe("the position read (savedAcrossVaults, the default reader)", () => {
  /** A deposit ledger where the wallet already holds shares in both vaults. */
  function holding(steadyShares: bigint, higherShares: bigint, depositAtomic: bigint): Ledger {
    const ledger = depositLedger(depositAtomic);
    ledger.set(SHARE_ATA, steadyShares > 0n ? tokenAccount(SHARES, OWNER, steadyShares) : null);
    ledger.set(HIGHER_SHARE_ATA, higherShares > 0n ? tokenAccount(HIGHER_SHARES, OWNER, higherShares) : null);
    return ledger;
  }

  it("adds both vaults' shares at each vault's own tokens per share, as a withdraw converts them", async () => {
    const ledger = holding(200_000_000n, 150_000_000n, 1n);
    const { kamino } = deps(ledger);
    const node = fakeVaultConnection(ledger);
    const saved = await savedAcrossVaults(KTX_OWNER, { connection: node.connection as unknown as Connection, fetch: kamino.fetch });
    const expected = usdcForShares(200_000_000n, TOKENS_PER_SHARE) + usdcForShares(150_000_000n, HIGHER_TOKENS_PER_SHARE);
    expect(saved).toBe(expected);
    // About $213.90 + $157.00.
    expect(Number(saved) / 1e6).toBeGreaterThan(370);
    expect(kamino.calls.map((call) => call.url).sort()).toEqual([
      `https://api.kamino.finance/kvaults/vaults/${HIGHER_VAULT.address}/metrics`,
      "https://api.kamino.finance/kvaults/vaults/HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E/metrics",
    ]);
  });

  it("reads no price for a vault the wallet holds nothing in", async () => {
    const ledger = holding(0n, 0n, 1n);
    const { kamino } = deps(ledger);
    const node = fakeVaultConnection(ledger);
    expect(await savedAcrossVaults(KTX_OWNER, { connection: node.connection as unknown as Connection, fetch: kamino.fetch })).toBe(0n);
    expect(kamino.calls).toHaveLength(0);
  });

  it("refuses a deposit over the total when the position is spread across both vaults", async () => {
    const ledger = holding(200_000_000n, 150_000_000n, 10_000_000n);
    const { deps: d, kamino } = deps(ledger);
    const held = usdcForShares(200_000_000n, TOKENS_PER_SHARE) + usdcForShares(150_000_000n, HIGHER_TOKENS_PER_SHARE);
    const room = Number((usdc(500) - held) / 10_000n) / 100;
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 200 }, d);
    expect(prepared.ok).toBe(false);
    expect(prepared.reason).toBe(vaultTotalRoomReason(room, 500));
    expect(prepared.roomUsd).toBe(room);
    // Neither vault alone is over: only the sum is.
    expect(Number(usdcForShares(200_000_000n, TOKENS_PER_SHARE)) / 1e6 + 200).toBeLessThan(500);
    expect(Number(usdcForShares(150_000_000n, HIGHER_TOKENS_PER_SHARE)) / 1e6 + 200).toBeLessThan(500);
    expect(posted(kamino)).toHaveLength(0);
  });

  it("refuses when Kamino's share price can't be read for a vault the wallet holds", async () => {
    const ledger = holding(0n, 150_000_000n, 10_000_000n);
    const { deps: d, kamino } = deps(ledger, { kamino: { down: true } });
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBe(VAULT_POSITION_UNREAD);
    expect(posted(kamino)).toHaveLength(0);
  });

  it("refuses when a share account can't be read", async () => {
    const ledger = holding(0n, 0n, 10_000_000n);
    // A "share account" that holds another mint is not a balance Plunko can count.
    ledger.set(SHARE_ATA, tokenAccount(USDC, OWNER, 5_000_000n));
    const { deps: d, kamino } = deps(ledger);
    const prepared = await vaultDepositPrepare({ owner: KTX_OWNER, amountUsdc: 10 }, d);
    expect(prepared.reason).toBe(VAULT_POSITION_UNREAD);
    expect(posted(kamino)).toHaveLength(0);
  });
});

describe("the total-cap words on the phone", () => {
  const tr = (locale: Locale) => ({ locale, copy: copyFor(locale) });

  it("round-trips the server's amounts, thousands included", () => {
    expect(refusalDollars(9_500)).toBe("$9,500.00");
    expect(refusalDollars(9.999999)).toBe("$9.99");
    expect(refusalDollars(-3)).toBe("$0.00");
    expect(parseVaultTotalReason(vaultTotalRoomReason(9_500, 10_000))).toEqual({ kind: "room", roomUsd: 9_500, capUsd: 10_000 });
    expect(parseVaultTotalReason(vaultTotalFullReason(500))).toEqual({ kind: "full", capUsd: 500 });
    expect(parseVaultTotalReason(VAULT_POSITION_UNREAD)).toBeNull();
    expect(parseVaultTotalReason("You can add up to lots more")).toBeNull();
  });

  it("says each refusal in English, Portuguese and Spanish", () => {
    const room = vaultTotalRoomReason(120, 500);
    const full = vaultTotalFullReason(500);
    expect(vaultRefusalLine("deposit", room)).toBe("You can add up to $120.00 more while Plunko is new: savings are limited to $500.00 in total. Nothing was sent.");
    expect(vaultRefusalLine("deposit", room, tr("pt-BR"))).toBe("Você pode guardar até US$ 120,00 a mais enquanto o Plunko é novo: o limite é de US$ 500,00 no total. Nada foi enviado.");
    expect(vaultRefusalLine("deposit", room, tr("es"))).toBe("Puedes ahorrar hasta US$ 120,00 más mientras Plunko es nuevo: el límite es de US$ 500,00 en total. No se envió nada.");
    expect(vaultRefusalLine("deposit", full, tr("pt-BR"))).toBe("Você chegou ao limite de US$ 500,00 guardados enquanto o Plunko é novo, então nada mais pode entrar por enquanto. Nada foi enviado.");
    expect(vaultRefusalLine("deposit", full, tr("es"))).toBe("Llegaste al límite de US$ 500,00 ahorrados mientras Plunko es nuevo, así que no puede entrar nada más por ahora. No se envió nada.");
    expect(vaultRefusalLine("deposit", VAULT_POSITION_UNREAD, tr("pt-BR"))).toBe(
      "O Plunko não conseguiu ler quanto você já tem guardado, então não consegue conferir o limite enquanto o Plunko é novo. Nada foi preparado.",
    );
    expect(vaultRefusalLine("deposit", VAULT_POSITION_UNREAD, tr("es"))).toBe(
      "Plunko no pudo leer cuánto ya tienes ahorrado, así que no puede revisar el límite mientras Plunko es nuevo. No se preparó nada.",
    );
  });

  it("holds the Sign field to the room left once both positions are read, and to the cap until then", () => {
    expect(vaultTotalCap(undefined)).toBe(500);
    expect(vaultTotalCap(2_000)).toBe(2_000);
    expect(vaultTotalCap(0)).toBe(500);
    expect(vaultTotalCap(20_000)).toBe(500);
    expect(vaultTotalCap("2000")).toBe(500);
    expect(vaultRoomUsd(500, [{ ok: true, valueUsd: 100.004 }, { ok: true, valueUsd: 23.45 }])).toBe(376.54);
    expect(vaultRoomUsd(500, [{ ok: true, valueUsd: 600 }, { ok: true, valueUsd: 0 }])).toBe(0);
    expect(vaultRoomUsd(500, [{ ok: true, valueUsd: 100 }, { ok: false }])).toBeNull();
    expect(vaultRoomUsd(500, [{ ok: true, valueUsd: 100 }, undefined])).toBeNull();
  });
});
