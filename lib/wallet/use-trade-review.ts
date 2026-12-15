import { address, createNoopSigner, fetchAddressesForLookupTables, type TransactionPartialSigner } from "@solana/kit";
import { useQueries } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import {
  fundingCheck,
  fundingNeeds,
  lostRentLine,
  swapOutputAccountMint,
  tradeAccountCost,
  vaultAccountCost,
  vaultFundingNeeds,
  type AccountCost,
  type FundingResult,
} from "../../shared/buy";
import { MAX_TRANSACTION_BYTES, WSOL_MINT, type TradePreparation } from "../../shared/trade";
import { vaultByAddress, type VaultPreparation, type VaultRequest } from "../../shared/vault";
import {
  readDevicePrices,
  readLiveActiveBin,
  readWalletFunds,
  phoneRpc,
  rpcAccountData,
  rpcFunds,
  rpcLandedTransaction,
  rpcSimulator,
  type DevicePrices,
} from "./device-reads";
import { openFacts, ownerAta, type TradeGuardResult, type TradeRequest } from "./trade-guard";
import { verifyLanded, verifyVaultLanded, type LandedCheck } from "./trade-landed";
import { networkFeeLamports } from "./network-fee";
import { phoneCheck, type DeviceReads, type PhoneSimulation, type PhoneSimulator } from "./trade-phone";
import { compileWithTables, TradeRefusal, type SentTransaction, type TableGroup, type TradeCheck } from "./trade-send";
import { guardView, RELAY_OFF, sponsorShareRent } from "./relay-send";
import { vaultPhoneCheck } from "./vault-phone";
import { vaultOwnerAccounts } from "./vault-balances";
import { vaultPreviewFromWatched, type RelayPreview } from "./relay-preview";
import { trpc } from "../trpc";
import { getApiBaseUrl } from "../../constants/api";
import { useWallet } from "./wallet-provider";

export type ReviewState = {
  checking: boolean;
  /** The guard's verdict on the message this phone compiled, with the app's own policy. */
  guard: TradeGuardResult | null;
  /** Wire size of each transaction as compiled on this phone, with its lookup tables. */
  sizes: number[];
  prices: DevicePrices | null;
  funding: FundingResult | null;
  /** Open only: the rent for new price-range accounts that doesn't come back, from this phone's compile. */
  lostRent: string | null;
  /** The same rent's facts, so a screen can say it in its own language (lostRentLine with a Tr). */
  lostRentFacts: { binArrayInits: number; solPriceUsd: number | null } | null;
  /** Base plus priority fee, from the Compute Budget instructions this phone compiled; null when unreadable. */
  networkFee: bigint | null;
  /** Rent for the accounts this move opens; null when the phone couldn't tell which exist. */
  accountCost: AccountCost | null;
};

const EMPTY: ReviewState = { checking: false, guard: null, sizes: [], prices: null, funding: null, lostRent: null, lostRentFacts: null, networkFee: null, accountCost: null };

function groupsOf(prepared: TradePreparation): TableGroup[] {
  return prepared.groups.map((group) => ({
    instructions: group.instructions,
    addressLookupTableAddresses: group.addressLookupTableAddresses ?? [],
  }));
}

/** A fee payer that names the owner and can never sign: the review compiles, it never sends. */
function reviewOnlySigner(owner: string): TransactionPartialSigner {
  return {
    address: address(owner),
    signTransactions: async () => {
      throw new TradeRefusal("The review never signs.");
    },
  };
}

function plain(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

async function readDevice(request: TradeRequest): Promise<{ reads: DeviceReads; prices: DevicePrices | null }> {
  const prices = request.action === "close" ? null : await readDevicePrices(globalThis.fetch as never, Date.now(), getApiBaseUrl());
  const liveActiveBinId = request.action === "open" ? await readLiveActiveBin(rpcAccountData, request.pool) : undefined;
  // The phone's own RPC simulates the exact bytes it compiled; the server's verdict is not enough.
  return { reads: { pricesUsd: prices?.usd, liveActiveBinId, simulate: rpcSimulator() }, prices };
}

const latestFromPhone = async () => {
  const { context, value } = await phoneRpc().getLatestBlockhash().send();
  return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight, slot: context.slot };
};

/**
 * The review screen's half of the phone guard: when a preparation arrives it reads prices, the
 * live bin and the wallet's funds on this phone, compiles the message with lookup tables,
 * measures it and runs the guard on the decompiled result. `send` repeats all of that on fresh
 * reads, inside the wallet path, immediately before the wallet is asked to sign.
 */
export function useTradeReview(request: TradeRequest | null, prepared: TradePreparation | undefined) {
  const wallet = useWallet();
  const [state, setState] = useState<{ for: TradePreparation | null; value: ReviewState }>({ for: null, value: EMPTY });
  const [sentList, setSentList] = useState<SentTransaction[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!request || !prepared || !prepared.ok) return;
    let live = true;
    const run = async (): Promise<ReviewState> => {
      let device: { reads: DeviceReads; prices: DevicePrices | null };
      try {
        device = await readDevice(request);
      } catch (error) {
        return { ...EMPTY, guard: { ok: false, reason: plain(error, "Plunko couldn't read the market on this phone.") } };
      }
      let funding: FundingResult | null = null;
      let accountCost: AccountCost | null = null;
      try {
        // A first swap into USDC or JitoSOL opens that token account: its rent is part of what the wallet needs.
        const outputMint = swapOutputAccountMint(prepared);
        const opens = outputMint && (await rpcAccountData(await ownerAta(request.owner, outputMint))) === null ? 1 : 0;
        accountCost = tradeAccountCost(prepared, { newTokenAccounts: opens });
        funding = fundingCheck(await readWalletFunds(rpcFunds, request.owner), fundingNeeds(prepared, { newTokenAccounts: opens }));
      } catch {
        funding = null;
      }
      try {
        const compiled = await compileWithTables(groupsOf(prepared), {
          feePayer: reviewOnlySigner(request.owner),
          getLatestBlockhash: latestFromPhone,
          fetchTables: (addresses) => fetchAddressesForLookupTables(addresses, phoneRpc()),
        });
        const sizes = compiled.map((group) => group.sizeBytes);
        const over = sizes.find((size) => size > MAX_TRANSACTION_BYTES);
        const guard: TradeGuardResult =
          over !== undefined
            ? { ok: false, reason: `The transaction is ${over} bytes; Solana accepts at most ${MAX_TRANSACTION_BYTES}.` }
            : await phoneCheck(request, prepared, device.reads)({
                groups: compiled.map((group) => group.instructions),
                transactionBytes: sizes,
                staticAccounts: compiled.map((group) => group.staticAccounts),
                wireTransactions: compiled.map((group) => group.wireBase64),
              });
        const lostRentFacts =
          request.action === "open" ? { binArrayInits: openFacts(compiled[0]?.instructions ?? []).binArrayInits, solPriceUsd: device.prices?.usd[WSOL_MINT] ?? null } : null;
        const lostRent = lostRentFacts ? lostRentLine(lostRentFacts.binArrayInits, lostRentFacts.solPriceUsd) : null;
        const networkFee = networkFeeLamports(compiled.map((group) => group.instructions));
        return { checking: false, guard, sizes, prices: device.prices, funding, lostRent, lostRentFacts, networkFee, accountCost };
      } catch (error) {
        return {
          ...EMPTY,
          guard: { ok: false, reason: plain(error, "Plunko couldn't check this transaction.") },
          prices: device.prices,
          funding,
          accountCost,
        };
      }
    };
    setState({ for: prepared, value: { ...EMPTY, checking: true } });
    void run().then((value) => {
      if (live) setState({ for: prepared, value });
    });
    return () => {
      live = false;
    };
  }, [prepared, request]);

  const send = useCallback(async (): Promise<SentTransaction[] | null> => {
    if (!request || !prepared) return null;
    setSendError(null);
    setSending(true);
    const sent: SentTransaction[] = [];
    try {
      // Fresh reads: the check that gates the wallet never reuses the review's numbers.
      const device = await readDevice(request);
      const result = await wallet.signAndSendWithTables(groupsOf(prepared), {
        check: phoneCheck(request, prepared, device.reads),
        onSent: (transaction) => {
          sent.push(transaction);
          setSentList([...sent]);
        },
      });
      setSentList(result);
      return result;
    } catch (error) {
      setSendError(plain(error, "The wallet didn't send the transaction."));
      return null;
    } finally {
      setSending(false);
    }
  }, [prepared, request, wallet]);

  const review = state.for === prepared ? state.value : { ...EMPTY, checking: Boolean(prepared?.ok) };
  const signatures = sentList.map((entry) => entry.signature);
  return { ...review, sent: sentList, signatures, sending, sendError, send, reset: () => setSentList([]) };
}

/**
 * After landing: fetch each confirmed transaction from this phone's RPC and check it is the
 * message the guard checked and that what moved obeys the rules. `null` while not confirmed.
 */
export function useLandedChecks(request: TradeRequest, prepared: TradePreparation, sent: SentTransaction[]): (LandedCheck | null)[] {
  const queries = useQueries({
    queries: sent.map((entry) => ({
      queryKey: ["landed-check", entry.signature],
      queryFn: async (): Promise<LandedCheck | null> => {
        const landed = await rpcLandedTransaction(entry.signature);
        if (!landed) return null;
        return verifyLanded({ request, prepared, expected: entry.expected, landed });
      },
      // Poll until the transaction is confirmed, then stop.
      refetchInterval: (query: { state: { data: LandedCheck | null | undefined } }) => (query.state.data ? false : 4_000),
      retry: 3,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  return queries.map((query) => query.data ?? null);
}

// ------------------------------------------------------------------ vault deposit and withdraw

export type VaultReviewState = {
  checking: boolean;
  guard: TradeGuardResult | null;
  sizes: number[];
  funding: FundingResult | null;
  networkFee: bigint | null;
  accountCost: AccountCost | null;
  /** On the fee relay: what this phone's simulation of the relay's bytes moves, once the check passed. */
  preview: RelayPreview | null;
};

const VAULT_EMPTY: VaultReviewState = { checking: false, guard: null, sizes: [], funding: null, networkFee: null, accountCost: null, preview: null };

function vaultGroupsOf(prepared: VaultPreparation): TableGroup[] {
  return prepared.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: group.addressLookupTableAddresses ?? [] }));
}

/** The phone's vault check with a fresh simulator: lib/wallet/vault-phone.ts, the same check the wallet path runs. */
function vaultCheck(request: VaultRequest, prepared: VaultPreparation): TradeCheck {
  return vaultPhoneCheck(request, prepared, { simulate: rpcSimulator() });
}

/**
 * The review for a vault deposit or withdraw, the trade review's twin: compile on this phone,
 * run vaultPhoneCheck (guard on the decompiled message, every key static, the phone's own
 * simulation held to the vault effect rule), read the wallet's funds against the prepared rent,
 * fees and USDC. `send` runs the check again inside signAndSendWithTables, right before the
 * wallet opens.
 */
export function useVaultReview(request: VaultRequest | null, prepared: VaultPreparation | undefined) {
  const wallet = useWallet();
  const utils = trpc.useUtils();
  const relayPayer = useCallback(async (): Promise<string> => {
    const config = await utils.client.kobby.relayConfig.query();
    if (!config.feePayer) throw new TradeRefusal(RELAY_OFF);
    return config.feePayer;
  }, [utils]);
  const [state, setState] = useState<{ for: VaultPreparation | null; value: VaultReviewState }>({ for: null, value: VAULT_EMPTY });
  const [sentList, setSentList] = useState<SentTransaction[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!request || !prepared || !prepared.ok) return;
    let live = true;
    const run = async (): Promise<VaultReviewState> => {
      let funding: FundingResult | null = null;
      try {
        funding = fundingCheck(await readWalletFunds(rpcFunds, request.owner), vaultFundingNeeds(prepared));
      } catch {
        funding = null;
      }
      try {
        // A sign-in wallet: compile exactly as the relay will send it (Kora pays the fee, and a
        // deposit's share account), and show the guard the saver in Kora's one payer slot
        // (lib/wallet/relay-send.ts). A withdraw names Kora nowhere but the fee slot.
        const kora = prepared.relayPaid ? await relayPayer() : null;
        const mint = request.action === "deposit" ? vaultByAddress(request.vault)?.sharesMint : undefined;
        const groups = kora ? sponsorShareRent(vaultGroupsOf(prepared), request.owner, kora, mint) : vaultGroupsOf(prepared);
        const compiled = await compileWithTables(groups, {
          feePayer: kora ? createNoopSigner(address(kora)) : reviewOnlySigner(request.owner),
          coSigner: kora ? address(request.owner) : undefined,
          getLatestBlockhash: latestFromPhone,
          fetchTables: (addresses) => fetchAddressesForLookupTables(addresses, phoneRpc()),
        });
        const sizes = compiled.map((group) => group.sizeBytes);
        const over = sizes.find((size) => size > MAX_TRANSACTION_BYTES);
        const viewed = compiled.map((group) => group.instructions);
        // The check's own simulation, kept so the card can show what it moved (display only).
        const seen: { run: PhoneSimulation | null } = { run: null };
        const simulator = rpcSimulator();
        const simulate: PhoneSimulator = async (wire, watch) => {
          const run = await simulator(wire, watch);
          seen.run = run;
          return run;
        };
        const guard: TradeGuardResult =
          over !== undefined
            ? { ok: false, reason: `The transaction is ${over} bytes; Solana accepts at most ${MAX_TRANSACTION_BYTES}.` }
            : await vaultPhoneCheck(request, prepared, { simulate })({
                groups: kora ? guardView(viewed, request.owner, kora, mint) : viewed,
                transactionBytes: sizes,
                staticAccounts: compiled.map((group) => group.staticAccounts),
                wireTransactions: compiled.map((group) => group.wireBase64),
              });
        const networkFee = networkFeeLamports(compiled.map((group) => group.instructions));
        // Display only: a preview that can't be read is no preview, never a failed check.
        const vault = vaultByAddress(request.vault);
        const run = seen.run;
        const preview =
          kora && guard.ok && run?.ok && vault
            ? await vaultOwnerAccounts(request.owner, vault)
                .then((accounts) => vaultPreviewFromWatched(run.watched, accounts, vault))
                .catch(() => null)
            : null;
        return { checking: false, guard, sizes, funding, networkFee, accountCost: vaultAccountCost(prepared), preview };
      } catch (error) {
        return {
          ...VAULT_EMPTY,
          guard: { ok: false, reason: plain(error, "Plunko couldn't check this transaction.") },
          funding,
          accountCost: vaultAccountCost(prepared),
        };
      }
    };
    setState({ for: prepared, value: { ...VAULT_EMPTY, checking: true } });
    void run().then((value) => {
      if (live) setState({ for: prepared, value });
    });
    return () => {
      live = false;
    };
  }, [prepared, request, relayPayer]);

  const send = useCallback(async (): Promise<SentTransaction[] | null> => {
    if (!request || !prepared) return null;
    setSendError(null);
    setSending(true);
    const sent: SentTransaction[] = [];
    try {
      // A fresh check gates the wallet; the review's verdict is never reused.
      const result = await wallet.signAndSendWithTables(vaultGroupsOf(prepared), {
        check: vaultCheck(request, prepared),
        // A deposit on the relay: Plunko's Kora may pay the share account's rent (once per saver).
        sponsorRentMint: request.action === "deposit" ? vaultByAddress(request.vault)?.sharesMint : undefined,
        // A wallet app may go through the relay for a deposit or withdraw (owner-sign.ts).
        feeRelay: true,
        onSent: (transaction) => {
          sent.push(transaction);
          setSentList([...sent]);
        },
      });
      setSentList(result);
      return result;
    } catch (error) {
      setSendError(plain(error, "The wallet didn't send the transaction."));
      return null;
    } finally {
      setSending(false);
    }
  }, [prepared, request, wallet]);

  const review = state.for === prepared ? state.value : { ...VAULT_EMPTY, checking: Boolean(prepared?.ok) };
  return { ...review, sent: sentList, signatures: sentList.map((entry) => entry.signature), sending, sendError, send, reset: () => setSentList([]) };
}

/** After landing: the vault twin of useLandedChecks (verifyVaultLanded on this phone's RPC). */
export function useVaultLandedChecks(request: VaultRequest, prepared: VaultPreparation, sent: SentTransaction[]): (LandedCheck | null)[] {
  const queries = useQueries({
    queries: sent.map((entry) => ({
      queryKey: ["vault-landed-check", entry.signature],
      queryFn: async (): Promise<LandedCheck | null> => {
        const landed = await rpcLandedTransaction(entry.signature);
        if (!landed) return null;
        return verifyVaultLanded({ request, prepared, expected: entry.expected, landed });
      },
      refetchInterval: (query: { state: { data: LandedCheck | null | undefined } }) => (query.state.data ? false : 4_000),
      retry: 3,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  return queries.map((query) => query.data ?? null);
}
