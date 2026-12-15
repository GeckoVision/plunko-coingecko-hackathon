import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ComputeBudgetProgram, type Connection } from "@solana/web3.js";
import { address, compileTransaction, createNoopSigner, getBase64Decoder, getTransactionEncoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { ownerAta } from "../lib/wallet/trade-guard";
import { verifyVaultLanded, type LandedMeta } from "../lib/wallet/trade-landed";
import { compileWithTables, type CompileDeps } from "../lib/wallet/trade-send";
import { explainInputSchema } from "../server/services/explain";
import { toAtomic } from "../server/services/swap";
import { copyFor } from "../shared/i18n/catalog";
import { VAULT_OFF_REASON as SERVER_VAULT_OFF } from "../server/services/trade-config";
import { instructionsFromKtx } from "../server/services/vault";
import type { BacktestResult } from "../shared/backtest";
import type { Split } from "../shared/best-fit";
import { PROFILE_IDS, profileSplit } from "../shared/profiles";
import { networkFeeLamports } from "../lib/wallet/network-fee";
import {
  fundingCheck,
  fundingNeeds,
  reviewCostRows,
  swapOutputAccountMint,
  tradeAccountCost,
  vaultAccountCost,
  vaultFundingNeeds,
  vaultReviewRows,
} from "../shared/buy";
import { compactUsd, explainLabel, explainRequest, instantNow, liveInstantNow, rateOf, trackTotals } from "../shared/plan";
import type { SerializedInstruction } from "../shared/portfolio";
import { JITOSOL_MINT, TOKEN_ACCOUNT_RENT_LAMPORTS, USDC_MINT, WSOL_MINT, type SwapPreparation } from "../shared/trade";
import {
  SHARE_ACCOUNT_RENT_LAMPORTS,
  STEADY_VAULT,
  VAULT_OFF_REASON,
  expectedShares,
  formatShares,
  isVaultOff,
  usdcAtomic,
  vaultDepositAsk,
  vaultRefusalLine,
  vaultWithdrawAsk,
  type VaultDepositPreparation,
  type VaultInstant,
  type VaultRequest,
  type VaultWithdrawPreparation,
} from "../shared/vault";
import { depositLedger, fakeVaultConnection, fixture, KTX_OWNER, TOKENS_PER_SHARE } from "./helpers/vault-fixtures";

/**
 * The path's vault follow-up, pure parts first: the live "instant now" line, the explainer's
 * input (checked against the server's own zod schema), what Track counts, the device's vault
 * requests, funding with account rent, and the landed check for a vault deposit and withdraw.
 * Nothing here signs or sends.
 */

const READ_AT = "2026-12-09T10:00:00.000Z";
const reading = (patch: Partial<Extract<VaultInstant, { ok: true }>> = {}): VaultInstant => ({
  ok: true,
  part: "steady",
  vault: STEADY_VAULT.address,
  instantUsd: 9_200_000,
  instantPct: 0.69,
  tvlUsd: 13_300_000,
  idleUsd: 1_000_000,
  queuedUsd: 0,
  asOf: "2026-12-09T09:59:00.000Z",
  readAt: READ_AT,
  stale: false,
  source: "Kamino API",
  ...patch,
});

describe("instant now, live from kobby.vaultInstant", () => {
  it("says about $X can come out instantly now, with Kamino's own time as the source", () => {
    const line = liveInstantNow("steady", 10, reading());
    expect(line.live).toBe(true);
    expect(line.line).toMatch(/^About \$9\.2M can come out instantly now \(69% of the vault\)/);
    expect(line.yours).toBe("Your $10.00: all of it could come out now.");
    expect(line.source).toMatchObject({ label: "Data provided by Kamino", at: "2026-12-09T09:59:00.000Z" });
    expect(line.source?.url).toContain(STEADY_VAULT.address);
    expect(line.staleLabel).toBeNull();
  });

  it("labels a stale reading with when Plunko last read it", () => {
    const line = liveInstantNow("steady", 10, reading({ stale: true }));
    expect(line.stale).toBe(true);
    expect(line.staleLabel).toBe("Last good reading, 9 Dec 2026, 10:00 UTC");
  });

  it("says only part could come out when the amount is above the instant cash", () => {
    expect(liveInstantNow("steady", 40, reading({ instantUsd: 25 })).yours).toBe("Your $40.00: about $25.00 could come out now; the rest would wait in line.");
  });

  it("falls back to the dated static line on ok: false, on an error (null) and before it answers", () => {
    for (const value of [{ ok: false as const, reason: "no" }, null, undefined]) {
      const line = liveInstantNow("steady", 14, value);
      expect(line.live).toBe(false);
      expect(line.line).toBe(instantNow("steady", 14).line);
      expect(line.line).toMatch(/9 Dec 2026/);
    }
  });

  it("never shows the steady vault's reading as the higher-yield vault's", () => {
    const line = liveInstantNow("higher", 6, reading());
    expect(line.live).toBe(false);
    expect(line.line).toBe(instantNow("higher", 6).line);
    expect(line.line).toMatch(/Almost nothing can come out instantly/);
    expect(line.yours).toBeNull();
  });

  it("formats vault-sized dollars short", () => {
    expect(compactUsd(9_200_000)).toBe("$9.2M");
    expect(compactUsd(412_500)).toBe("$412.5k");
    expect(compactUsd(38.1)).toBe("$38.10");
  });
});

const backtest = (patch: Partial<BacktestResult> = {}): BacktestResult => ({
  start: "2026-01-14",
  end: "2026-12-09",
  days: 329,
  currency: "USD",
  startValue: 1000,
  endValue: 1038.45,
  returnPct: 3.85,
  worst: { value: 990.1, day: "2026-03-01", drawdownPct: -1.2 },
  path: [],
  parts: [],
  sources: [],
  gaps: [],
  notes: [],
  mode: "live",
  ...patch,
});

describe("the explainer's input", () => {
  const schema = explainInputSchema();

  it("passes the server's own schema for every profile's split, before and after the backtest", () => {
    for (const currency of ["USD", "BRL", "EUR"] as const) {
      for (const months of [null, 0, 3, 12, 30, 72]) {
        for (const feeling of PROFILE_IDS) {
          const split = profileSplit(feeling);
          const goal = { currency, months, feeling: null };
          expect(schema.safeParse(explainRequest(split, goal, undefined)).success, `${currency} ${months} ${feeling}`).toBe(true);
          const withCdb = currency === "BRL" ? backtest({ currency: "BRL", cdb: { endValue: 1100, returnPct: 10, path: [] } }) : backtest();
          expect(schema.safeParse(explainRequest(split, goal, withCdb)).success, `${currency} ${months} ${feeling} + backtest`).toBe(true);
        }
      }
    }
  });

  it("maps the backtest per #18: returnPct, worst.drawdownPct, endValue, cdb.*", () => {
    const split: Split = { parts: [{ id: "steady", pct: 100 }], why: "" };
    const request = explainRequest(split, { currency: "BRL", months: 12, feeling: "calm" }, backtest({ cdb: { endValue: 1100.5, returnPct: 10.05, path: [] } }));
    expect(request.backtest).toEqual({ returnPct: 3.85, worstDrawdownPct: -1.2, endValue: 1038.45, startValue: 1000, days: 329, cdbEndValue: 1100.5, cdbReturnPct: 10.05 });
    expect(request.parts[0]).toEqual({ id: `kvault:${STEADY_VAULT.address}`, partId: "steady", label: "Steady dollars", pct: 100, ratePct: 4.1 });
    expect(request.riskiestPartId).toBe("steady");
  });

  it("names the riskiest part in code: keep < steady < higher < jitosol, never by size", () => {
    const mix = (parts: Split["parts"]) => explainRequest({ parts, why: "" }, { currency: "USD", months: 12, feeling: null }, null).riskiestPartId;
    // The Seeker walk: 70% steady, 30% higher. The smaller RWA part is the riskiest.
    expect(mix([{ id: "steady", pct: 70 }, { id: "higher", pct: 30 }])).toBe("higher");
    expect(mix([{ id: "steady", pct: 50 }, { id: "higher", pct: 20 }, { id: "jitosol", pct: 30 }])).toBe("jitosol");
    expect(mix([{ id: "keep", pct: 90 }, { id: "steady", pct: 10 }])).toBe("steady");
  });

  it("refuses a riskiest part that is not the plan's riskiest", () => {
    const request = explainRequest({ parts: [{ id: "steady", pct: 70 }, { id: "higher", pct: 30 }], why: "" }, { currency: "USD", months: 12, feeling: null }, null);
    expect(schema.safeParse(request).success).toBe(true);
    expect(schema.safeParse({ ...request, riskiestPartId: "steady" }).success).toBe(false);
  });

  it("sends no backtest until it has loaded, and no months under one", () => {
    const request = explainRequest({ parts: [{ id: "keep", pct: 100 }], why: "" }, { currency: "USD", months: 0, feeling: null }, null);
    expect(request.backtest).toBeUndefined();
    expect(request.goal.months).toBeNull();
  });

  it("reads the first percentage of a rate line", () => {
    expect(rateOf("about 4.1% a year over the last 12 months (2.9% today)")).toBe(4.1);
    expect(rateOf("0%")).toBe(0);
    expect(rateOf("changes every day")).toBeUndefined();
  });

  it("labels who wrote it", () => {
    expect(explainLabel("ai")).toBe("Written by Plunko AI from your plan and its backtest");
    expect(explainLabel("rules")).toBe("Plunko's rule");
  });
});

describe("Track: what the goal bar counts", () => {
  it("counts USDC plus the vault value for a dollar goal, and shows JitoSOL without counting it", () => {
    const totals = trackTotals({ currency: "USD", usdc: 5.5, vaultUsd: 10.25, jitoAtomic: 100_000_000n, jitoPriceUsd: 80 });
    expect(totals.saved).toBe(15.75);
    expect(totals.counted).toEqual(["the USDC in your wallet", "your Steakhouse vault savings"]);
    expect(totals.jitoUsd).toBeCloseTo(8, 6);
  });

  it("counts nothing toward a goal that is not in dollars", () => {
    expect(trackTotals({ currency: "BRL", usdc: 5, vaultUsd: 10, jitoAtomic: null, jitoPriceUsd: null })).toEqual({ saved: 0, counted: [], jitoUsd: null });
  });

  it("leaves out what has not been read", () => {
    expect(trackTotals({ currency: "USD", usdc: null, vaultUsd: null, jitoAtomic: 1n, jitoPriceUsd: null })).toEqual({ saved: 0, counted: [], jitoUsd: null });
    expect(trackTotals({ currency: "USD", usdc: 2, vaultUsd: 0, jitoAtomic: null, jitoPriceUsd: 80 }).counted).toEqual(["the USDC in your wallet"]);
  });
});

describe("the device's vault requests", () => {
  it("builds the deposit's atomic amount with the server's own rounding", () => {
    for (const usd of [10, 12.34, 0.01, 33.333333, 49.999999]) {
      const ask = vaultDepositAsk(KTX_OWNER, usd);
      expect(ask?.request.atomic).toBe(toAtomic(ask?.input.amountUsdc as number, 6).toString());
      expect(ask?.request.atomic).toBe(usdcAtomic(usd).toString());
      expect(ask?.request.vault).toBe(STEADY_VAULT.address);
      expect(ask?.input.part).toBe("steady");
    }
  });

  it("refuses a deposit of nothing or above the cap", () => {
    expect(vaultDepositAsk(KTX_OWNER, 0)).toBeNull();
    expect(vaultDepositAsk(KTX_OWNER, Number.NaN)).toBeNull();
    // The device holds one deposit to the hard ceiling (the saver's live total is the server's to check).
    expect(vaultDepositAsk(KTX_OWNER, 10_000.01)).toBeNull();
    expect(vaultDepositAsk(KTX_OWNER, 10_000)).not.toBeNull();
    // A deposit above the old $50 is a legitimate ask now.
    expect(vaultDepositAsk(KTX_OWNER, 50.01)).not.toBeNull();
    // A screen can still pass a lower cap.
    expect(vaultDepositAsk(KTX_OWNER, 500.01, "steady", 500)).toBeNull();
  });

  it("builds a withdraw of dollars or of everything, never with a share count", () => {
    expect(vaultWithdrawAsk(KTX_OWNER, { all: true })).toEqual({
      request: { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: null, all: true },
      input: { owner: KTX_OWNER, part: "steady", all: true },
    });
    const some = vaultWithdrawAsk(KTX_OWNER, { amountUsd: 7.5 });
    expect(some?.request).toEqual({ action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 7.5, all: false });
    expect(some?.input).toEqual({ owner: KTX_OWNER, part: "steady", amountUsdc: 7.5 });
    expect(vaultWithdrawAsk(KTX_OWNER, { amountUsd: 0 })).toBeNull();
    // Money coming out is never capped.
    expect(vaultWithdrawAsk(KTX_OWNER, { amountUsd: 500 })).not.toBeNull();
  });

  it("says the kill switch plainly, anything else in the server's words, and always ends with Nothing was sent.", () => {
    expect(SERVER_VAULT_OFF).toBe(VAULT_OFF_REASON);
    expect(isVaultOff(VAULT_OFF_REASON)).toBe(true);
    expect(vaultRefusalLine("deposit", VAULT_OFF_REASON)).toBe("Vault deposits are switched off right now. Nothing was sent.");
    expect(vaultRefusalLine("withdraw", VAULT_OFF_REASON)).toBe("Vault withdrawals are switched off right now. Nothing was sent.");
    const instant = "About $12.00 can come out of the vault right now; anything above waits in line. Try $12.00 or less. Nothing was prepared.";
    expect(isVaultOff(instant)).toBe(false);
    expect(vaultRefusalLine("withdraw", instant)).toBe(
      "About $12.00 can come out of the vault right now; anything above waits in line. Try $12.00 or less. Nothing was sent.",
    );
    expect(vaultRefusalLine("deposit", null)).toBe("Plunko couldn't prepare this. Nothing was sent.");
    expect(vaultRefusalLine("deposit", "Kamino returned a transaction Plunko can't read")).toBe("Kamino returned a transaction Plunko can't read. Nothing was sent.");
    expect(vaultRefusalLine("deposit", "Plunko couldn't prepare this deposit: x. Nothing was signed or sent.")).toBe("Plunko couldn't prepare this deposit: x. Nothing was sent.");
    for (const reason of [VAULT_OFF_REASON, instant, null, "", "Nothing was sent.", "Odd reason"]) {
      for (const action of ["deposit", "withdraw"] as const) {
        const line = vaultRefusalLine(action, reason);
        expect(line.endsWith("Nothing was sent."), line).toBe(true);
        expect(line.match(/Nothing was/g)).toHaveLength(1);
      }
    }
  });

  it("expects shares at the share price read earlier, rounded down", () => {
    expect(expectedShares(10_000_000n, TOKENS_PER_SHARE)).toBe(9_350_249n);
    expect(expectedShares(10_000_000n, null)).toBeNull();
    expect(expectedShares(10_000_000n, "nonsense")).toBeNull();
    expect(formatShares(9_350_249n)).toBe("9.350249");
    expect(formatShares(5n)).toBe("0.000005");
  });
});

const fee = { ok: true, logs: [], error: null, unitsConsumed: 1, feeLamports: 5_000 };

function depositPrep(patch: Partial<VaultDepositPreparation> = {}): VaultDepositPreparation {
  return {
    ok: true,
    reason: null,
    action: "deposit",
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    groups: [{ instructions: [], addressLookupTableAddresses: [], simulation: fee, sizeBytes: 910 }],
    valueUsd: 10,
    capUsd: 50,
    preparedAt: "",
    source: null,
    atomic: "10000000",
    rentLamports: 2_039_280,
    ...patch,
  };
}

function withdrawPrep(patch: Partial<VaultWithdrawPreparation> = {}): VaultWithdrawPreparation {
  return {
    ok: true,
    reason: null,
    action: "withdraw",
    owner: KTX_OWNER,
    vault: STEADY_VAULT.address,
    groups: [{ instructions: [], addressLookupTableAddresses: [], simulation: fee, sizeBytes: 943 }],
    valueUsd: 10,
    capUsd: 50,
    preparedAt: "",
    source: null,
    shares: "9350249",
    expectedAtomic: "9999999",
    tokensPerShare: TOKENS_PER_SHARE,
    all: false,
    rentLamports: 0,
    ...patch,
  };
}

describe("funding: rent for the accounts a move opens", () => {
  it("a first vault deposit needs its USDC, the fee and the share account's rent", () => {
    const needs = vaultFundingNeeds(depositPrep());
    expect(needs).toEqual({ lamports: 2_044_280n, usdcAtomic: 10_000_000n, rentLamports: 2_039_280n });
    const short = fundingCheck({ lamports: 1_000_000n, usdcAtomic: 10_000_000n }, needs);
    expect(short.lines).toEqual(["You need 0.00104428 SOL more. 0.00104428 SOL of it opens a new account in your wallet, and you get it back if you ever close that account."]);
    const shorter = fundingCheck({ lamports: 0n, usdcAtomic: 10_000_000n }, needs);
    expect(shorter.lines[0]).toBe("You need 0.00204428 SOL more. 0.00203928 SOL of it opens a new account in your wallet, and you get it back if you ever close that account.");
    expect(fundingCheck({ lamports: 2_044_280n, usdcAtomic: 10_000_000n }, needs).ok).toBe(true);
  });

  it("a later deposit (share account exists) needs no rent; a withdraw needs no USDC", () => {
    expect(vaultFundingNeeds(depositPrep({ rentLamports: 0 }))).toEqual({ lamports: 5_000n, usdcAtomic: 10_000_000n });
    expect(vaultFundingNeeds(withdrawPrep())).toEqual({ lamports: 5_000n, usdcAtomic: 0n });
    expect(vaultFundingNeeds(withdrawPrep({ rentLamports: 2_039_280 }))).toEqual({ lamports: 2_044_280n, usdcAtomic: 0n, rentLamports: 2_039_280n });
  });

  it("the estimate before prepare uses one token account's rent", () => {
    expect(SHARE_ACCOUNT_RENT_LAMPORTS).toBe(TOKEN_ACCOUNT_RENT_LAMPORTS);
    expect(TOKEN_ACCOUNT_RENT_LAMPORTS).toBe(2_039_280);
  });

  it("a first swap into USDC or JitoSOL adds the rent of the account it opens", () => {
    const swap = (outputMint: string, inputMint = WSOL_MINT) =>
      ({
        ok: true,
        action: "swap",
        groups: [{ simulation: { ok: true, feeLamports: 5_000 } }],
        quote: { inputMint, outputMint, inAmount: "100000000", outAmount: "1", otherAmountThreshold: "1", slippageBps: 50, priceImpactPct: "0", routeLabels: [], platformFeeBps: 0 },
      }) as unknown as SwapPreparation;
    expect(swapOutputAccountMint(swap(USDC_MINT))).toBe(USDC_MINT);
    expect(swapOutputAccountMint(swap(JITOSOL_MINT, USDC_MINT))).toBe(JITOSOL_MINT);
    expect(swapOutputAccountMint(swap(WSOL_MINT, USDC_MINT))).toBeNull();
    expect(fundingNeeds(swap(USDC_MINT), { newTokenAccounts: 1 })).toEqual({ lamports: 102_044_280n, usdcAtomic: 0n, rentLamports: 2_039_280n });
    expect(fundingNeeds(swap(USDC_MINT), { newTokenAccounts: 0 })).toEqual({ lamports: 100_005_000n, usdcAtomic: 0n });
    expect(fundingNeeds(swap(USDC_MINT))).toEqual({ lamports: 100_005_000n, usdcAtomic: 0n });
  });
});

describe("the vault review's lines", () => {
  const depositRequest: VaultRequest = { action: "deposit", owner: KTX_OWNER, vault: STEADY_VAULT.address, atomic: "10000000" };
  const withdrawRequest: VaultRequest = { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 10, all: false };

  it("deposit: amount and shares expected; costs are the review's cost rows", () => {
    expect(vaultReviewRows(depositRequest, depositPrep(), 9_350_249n)).toEqual([
      { label: "You put in", value: "10 USDC" },
      { label: "Shares you expect", value: "about 9.350249" },
    ]);
    const later = vaultReviewRows(depositRequest, depositPrep({ rentLamports: 0 }), null);
    expect(later[1].value).toBe("Read after it lands");
    expect(vaultAccountCost(depositPrep())).toEqual({ lamports: 2_039_280n, refundable: 2_039_280n });
    expect(vaultAccountCost(depositPrep({ rentLamports: 0 }))).toEqual({ lamports: 0n, refundable: 0n });
  });

  it("withdraw: shares that leave, the USDC expected back, Plunko's fee and what the saver receives", () => {
    // No fee in the bytes (nothing earned, or the fee could not be told): the review says $0.
    expect(vaultReviewRows(withdrawRequest, withdrawPrep(), null)).toEqual([
      { label: "Shares that leave", value: "9.350249" },
      { label: "USDC you expect back", value: "about 9.999999 USDC" },
      { label: "Plunko fee", value: "$0" },
      { label: "You receive", value: "about $10.00" },
    ]);
    expect(vaultReviewRows({ ...withdrawRequest, amountUsd: null, all: true }, withdrawPrep({ all: true }), null).map((row) => row.label)).toContain("What is left");
  });
});

describe("the review's cost rows", () => {
  const cb = (ix: { programId: { toBase58(): string }; data: Buffer }): SerializedInstruction => ({
    programId: ix.programId.toBase58(),
    keys: [],
    data: ix.data.toString("base64"),
  });

  it("show a separate network fee and one-time account cost, never one lump", () => {
    expect(reviewCostRows({ networkFee: 105_000n, accountCost: { lamports: 2_039_280n, refundable: 2_039_280n } })).toEqual([
      { label: "Network fee", value: "0.000105 SOL" },
      { label: "One-time account cost", value: "0.00203928 SOL, back if you close the account" },
    ]);
    expect(reviewCostRows({ networkFee: null, accountCost: null }).map((row) => row.value)).toEqual(["Can't tell", "Can't tell"]);
    expect(reviewCostRows({ networkFee: undefined, accountCost: undefined }).map((row) => row.value)).toEqual(["Checking…", "Checking…"]);
    expect(reviewCostRows({ networkFee: 5_000n, accountCost: { lamports: 0n, refundable: 0n } })[1].value).toBe("None");
    expect(reviewCostRows({ networkFee: 5_000n, accountCost: { lamports: 71_437_440n, refundable: 0n } })[1].value).toBe("0.07143744 SOL, doesn't come back");
  });

  it("say Plunko pays the network fee and show no rent line when the relay pays (audit, 12 Dec 2026)", () => {
    // Kora pays the fee and the first share account's rent: the saver neither pays it nor gets it back.
    const rows = reviewCostRows({ networkFee: 105_000n, accountCost: { lamports: 2_039_280n, refundable: 2_039_280n }, relayPaid: true });
    expect(rows).toEqual([{ label: "Network fee", value: "Paid by Plunko" }]);
    expect(JSON.stringify(rows)).not.toMatch(/back if you close|SOL/);
    expect(reviewCostRows({ networkFee: undefined, accountCost: undefined, relayPaid: true })).toEqual([{ label: "Network fee", value: "Paid by Plunko" }]);
  });

  it("the vault review passes who pays to its cost rows", () => {
    const code = readFileSync(join(__dirname, "..", "components/kobby/vault-review.tsx"), "utf8");
    expect(code).toMatch(/<ReviewCosts[^>]*relayPaid=\{prepared\.relayPaid === true\}/);
  });

  it("compute the network fee from the compiled Compute Budget instructions: base plus priority", () => {
    const limit = cb(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
    const price = cb(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 500_000 }));
    // 5,000 base + 200,000 units x 0.5 lamports = 105,000 lamports.
    expect(networkFeeLamports([[limit, price]])).toBe(105_000n);
    expect(networkFeeLamports([[]])).toBe(5_000n);
    expect(networkFeeLamports([[limit, price], []])).toBe(110_000n);
    expect(networkFeeLamports([])).toBeNull();
    expect(networkFeeLamports([[{ ...price, data: Buffer.from([9, 9]).toString("base64") }]])).toBeNull();
  });

  it("count a first swap's new token account as a refundable one-time cost", () => {
    const swap = { ok: true, action: "swap", groups: [] } as unknown as SwapPreparation;
    expect(tradeAccountCost(swap, { newTokenAccounts: 1 })).toEqual({ lamports: BigInt(TOKEN_ACCOUNT_RENT_LAMPORTS), refundable: BigInt(TOKEN_ACCOUNT_RENT_LAMPORTS) });
    expect(tradeAccountCost(swap)).toEqual({ lamports: 0n, refundable: 0n });
  });

  it("print them on both signing reviews instead of 'including rent and network fees'", () => {
    for (const file of ["components/kobby/trade-review.tsx", "components/kobby/vault-review.tsx"]) {
      const code = readFileSync(join(__dirname, "..", file), "utf8");
      expect(code, file).toMatch(/<ReviewCosts |reviewCostRows\(/);
      expect(code, file).not.toMatch(/including rent and network fees/);
    }
  });
});

// ------------------------------------------------------------------ landed check

const b64 = getBase64Decoder();
const BLOCKHASH = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n, slot: 1n };

function compileDeps(): CompileDeps {
  return { feePayer: createNoopSigner(address(KTX_OWNER)), getLatestBlockhash: async () => BLOCKHASH, fetchTables: async () => ({}) };
}

async function recorded(name: string, rewrite: bigint | null): Promise<SerializedInstruction[]> {
  const node = fakeVaultConnection(depositLedger(1n));
  return instructionsFromKtx(node.connection as unknown as Connection, fixture<{ transaction: string }>(name).transaction, STEADY_VAULT, KTX_OWNER, rewrite);
}

async function landedOf(instructions: SerializedInstruction[]) {
  const [compiled] = await compileWithTables([{ instructions, addressLookupTableAddresses: [] }], compileDeps());
  const transactionBase64 = b64.decode(getTransactionEncoder().encode(compileTransaction(compiled.message)));
  return { compiled, transactionBase64 };
}

async function vaultMeta(keys: readonly string[], moves: { usdc: bigint; shares: bigint; sharesPre: bigint }, err: unknown = null): Promise<LandedMeta> {
  const usdcAta = await ownerAta(KTX_OWNER, USDC_MINT);
  const shareAta = await ownerAta(KTX_OWNER, STEADY_VAULT.sharesMint);
  const pre = keys.map(() => 1n);
  const post = keys.map(() => 1n);
  const ownerAt = keys.indexOf(KTX_OWNER);
  const usdcAt = keys.indexOf(usdcAta);
  const shareAt = keys.indexOf(shareAta);
  const created = moves.sharesPre === 0n;
  pre[ownerAt] = 1_000_000_000n;
  post[ownerAt] = 1_000_000_000n - 5_000n - (created ? 2_039_280n : 0n);
  pre[usdcAt] = 2_039_280n;
  post[usdcAt] = 2_039_280n;
  pre[shareAt] = created ? 0n : 2_039_280n;
  post[shareAt] = 2_039_280n;
  const token = (at: number, mint: string, amount: bigint) => ({ accountIndex: at, mint, owner: KTX_OWNER, amount: amount.toString() });
  return {
    err,
    preBalances: pre,
    postBalances: post,
    preTokenBalances: [token(usdcAt, USDC_MINT, 100_000_000n), ...(created ? [] : [token(shareAt, STEADY_VAULT.sharesMint, moves.sharesPre)])],
    postTokenBalances: [token(usdcAt, USDC_MINT, 100_000_000n + moves.usdc), token(shareAt, STEADY_VAULT.sharesMint, moves.sharesPre + moves.shares)],
    loadedAddresses: { writable: [], readonly: [] },
  };
}

describe("after landing, the phone checks a vault deposit or withdraw it guarded", () => {
  const DEPOSIT: VaultRequest = { action: "deposit", owner: KTX_OWNER, vault: STEADY_VAULT.address, atomic: "10000000" };
  const WITHDRAW: VaultRequest = { action: "withdraw", owner: KTX_OWNER, vault: STEADY_VAULT.address, amountUsd: 10, all: false };

  const depositIxs = async () => [serialize199(), ...(await recorded("ktx-deposit-10.json", null))];
  const withdrawIxs = async () => [serialize199(), ...(await recorded("ktx-withdraw-shares.json", 9_350_249n))];

  it("matches an honest first deposit: USDC out as typed, shares in, share account rent", async () => {
    const { compiled, transactionBase64 } = await landedOf(await depositIxs());
    const meta = await vaultMeta(compiled.staticAccounts, { usdc: -10_000_000n, shares: 9_350_241n, sharesPre: 0n });
    const result = await verifyVaultLanded({ request: DEPOSIT, prepared: depositPrep(), expected: compiled.shape, landed: { transactionBase64, meta } });
    expect(result).toEqual({ ok: true, problems: [], computeBudget: [] });
  });

  it("flags a landed deposit that took more USDC than typed", async () => {
    const { compiled, transactionBase64 } = await landedOf(await depositIxs());
    const meta = await vaultMeta(compiled.staticAccounts, { usdc: -10_000_001n, shares: 9_350_241n, sharesPre: 0n });
    const result = await verifyVaultLanded({ request: DEPOSIT, prepared: depositPrep(), expected: compiled.shape, landed: { transactionBase64, meta } });
    expect(result.ok).toBe(false);
    expect(result.problems.join(" ")).toMatch(/^On chain the deposit took more USDC than you asked/);
  });

  it("flags a deposit that failed on chain", async () => {
    const { compiled, transactionBase64 } = await landedOf(await depositIxs());
    const meta = await vaultMeta(compiled.staticAccounts, { usdc: 0n, shares: 0n, sharesPre: 0n }, { InstructionError: [1, "Custom"] });
    const result = await verifyVaultLanded({ request: DEPOSIT, prepared: depositPrep(), expected: compiled.shape, landed: { transactionBase64, meta } });
    expect(result.problems.join(" ")).toMatch(/failed on chain/);
  });

  it("flags a landed message other than the one the guard passed", async () => {
    const { compiled } = await landedOf(await depositIxs());
    const other = await landedOf(await withdrawIxs());
    const meta = await vaultMeta(other.compiled.staticAccounts, { usdc: -10_000_000n, shares: 9_350_241n, sharesPre: 0n });
    const result = await verifyVaultLanded({ request: DEPOSIT, prepared: depositPrep(), expected: compiled.shape, landed: { transactionBase64: other.transactionBase64, meta } });
    expect(result.ok).toBe(false);
    expect(result.problems.join(" ")).toMatch(/not the one Plunko checked/);
  });

  it("matches an honest withdraw and flags one that burnt other shares", async () => {
    const { compiled, transactionBase64 } = await landedOf(await withdrawIxs());
    const honest = await vaultMeta(compiled.staticAccounts, { usdc: 9_999_999n, shares: -9_350_249n, sharesPre: 40_000_000n });
    expect((await verifyVaultLanded({ request: WITHDRAW, prepared: withdrawPrep(), expected: compiled.shape, landed: { transactionBase64, meta: honest } })).ok).toBe(true);
    const wrong = await vaultMeta(compiled.staticAccounts, { usdc: 9_999_999n, shares: -9_350_250n, sharesPre: 40_000_000n });
    const result = await verifyVaultLanded({ request: WITHDRAW, prepared: withdrawPrep(), expected: compiled.shape, landed: { transactionBase64, meta: wrong } });
    expect(result.problems.join(" ")).toMatch(/On chain the withdrawal burnt a different number of shares/);
  });

  it("cannot tell what was allowed when the preparation was a refusal", async () => {
    const { compiled, transactionBase64 } = await landedOf(await depositIxs());
    const meta = await vaultMeta(compiled.staticAccounts, { usdc: -10_000_000n, shares: 9_350_241n, sharesPre: 0n });
    const result = await verifyVaultLanded({ request: DEPOSIT, prepared: depositPrep({ ok: false }), expected: compiled.shape, landed: { transactionBase64, meta } });
    expect(result.problems).toContain("Plunko couldn't tell what this transaction was allowed to move.");
  });
});

function serialize199(): SerializedInstruction {
  const ix = ComputeBudgetProgram.setComputeUnitLimit({ units: 199_000 });
  return { programId: ix.programId.toBase58(), keys: [], data: Buffer.from(ix.data).toString("base64") };
}

describe("the screens use the live procedures", () => {
  const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

  it("a basket's check (once the Check screen) reads kobby.vaultInstant and keeps the dated line as the fallback", () => {
    const check = read("components/kobby/basket-detail.tsx");
    expect(check).toMatch(/trpc\.kobby\.vaultInstant\.useQuery\(\{ part: vaultPart \?\? "steady" \}/);
    expect(check).toMatch(/liveInstantNow\(/);
    expect(check).not.toMatch(/TODO\(feat\/vault-deposit\)/);
  });

  it("Sign deposits steady through the prepare mutation, the phone vault check and the landed check", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/trpc\.kobby\.vaultDepositPrepare\.useMutation\(\)/);
    expect(sign).toMatch(/vaultDepositAsk\(/);
    expect(sign).toMatch(/<VaultReview\b/);
    // The kill switch: one fail-closed banner for every vault part that is not on (signDepositsBanner) and the part's own short line.
    expect(sign).toMatch(/signDepositsBanner\(\{ steady: hasSteady \? deposits : null, higher: hasHigher \? higherDeposits : null \}, t\)/);
    expect(sign).toMatch(/depositsState\(higherStatus\)/);
    expect(sign).toMatch(/depositsState\(steadyStatus\)/);
    expect(sign).toMatch(/\{t\.copy\.review\.vaultScreen\.depositsOffInline\}/);
    expect(sign).not.toMatch(/practi[cs]e/i);
    // "No dollars yet?" under the part: the SOL to USDC swap for a wallet app, Add money for the sign-in wallet.
    expect(sign).toMatch(/<NoDollarsYet usd=\{usd\} \/>/);
    // After it lands: the wallet USDC, the vault positions and the wallet card read again (lib/data/balance-refresh.ts).
    expect(sign).toMatch(/onLanded=\{\(\) => void refreshBalances\(queryClient, utils\)\}/);
    const hook = read("lib/wallet/use-trade-review.ts");
    expect(hook).toMatch(/signAndSendWithTables\(vaultGroupsOf\(prepared\), \{\s*check: vaultCheck\(request, prepared\)/);
    expect(hook).toMatch(/vaultPhoneCheck\(request, prepared, \{ simulate: rpcSimulator\(\) \}\)/);
    expect(hook).toMatch(/verifyVaultLanded\(/);
  });

  it("Track withdraws through the prepare mutation and counts the vault in the goal bar", () => {
    // The withdraw mutation lives in the hook Track shares with Take money out.
    const track = read("app/plan/track.tsx") + read("lib/wallet/use-vault-withdraw.ts");
    expect(track).toMatch(/trpc\.kobby\.vaultWithdrawPrepare\.useMutation\(\)/);
    expect(track).toMatch(/trpc\.kobby\.vaultPosition\.useQuery\(/);
    expect(track).toMatch(/vaultRefusalLine\("withdraw", prepared\.reason\)/);
    expect(track).toMatch(/trackTotals\(/);
  });

  it("the profile detail asks for the explanation without blocking on it, only once its Details is opened", () => {
    const plan = read("app/profile/[id].tsx");
    expect(plan).toMatch(/trpc\.kobby\.explainPlan\.useQuery\(/);
    expect(plan).toMatch(/accessibilityLabel=\{t\.copy\.profileDetail\.writingA11y\}/);
    expect(copyFor("en").profileDetail.writingA11y).toMatch(/why this profile fits you/);
    expect(plan).toMatch(/explainLabel\(/);
    expect(plan.replace(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g, "")).not.toMatch(/<WhyItFits /);
  });
});
