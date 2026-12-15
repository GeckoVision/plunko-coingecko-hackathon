import { fetchAddressesForLookupTables, type Base64EncodedWireTransaction } from "@solana/kit";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { feeRoute } from "../../shared/fee-route";
import { useSession } from "../state/session";
import { trpc } from "../trpc";
import { useCdpSigner } from "./cdp-signer";
import { phoneRpc } from "./device-reads";
import { bytesOwnerSigner, relayThenSelfPaid } from "./owner-sign";
import { relaySendWithTables } from "./relay-send";
import {
  signAndSendWithTables as sendCheckedWithTables,
  TradeRefusal,
  type LatestBlockhash,
  type SentTransaction,
  type TableGroup,
  type TradeCheck,
} from "./trade-send";
import { type WalletContextValue, type WalletProviderProps } from "./types";
import { PLUNKO_WALLET_SIGN_SOON, resolveWallet } from "./wallet-source";
import { canSignOnly, connectAccount, disconnectWallet, sendingSigner, signOnlyBytes } from "./web-standard";
import { currentWallets, setSelection, useWebSelection, useWebWallets } from "./web-wallet-store";

const WalletContext = createContext<WalletContextValue | null>(null);

export const NO_WEB_WALLET =
  "No Solana wallet answered in this browser. On a phone, open Plunko inside your wallet app's browser (Phantom or Solflare). On a computer, install a wallet extension.";

/**
 * Web: any Wallet Standard wallet (an extension on a computer, or the wallet app's own browser
 * on an iPhone or Android phone). The signing path is the same guarded one as Android
 * (trade-send.ts): compile, size, check, simulate on this device, and only then the wallet
 * signs and sends. A Google or email sign-in uses the Plunko wallet Coinbase made for it: Kora
 * pays the fee and CDP signs as the saver, the same relay path as the phone (relay-send.ts).
 * Without either the page stays a read-only preview.
 */
export function WalletProvider({ children }: WalletProviderProps) {
  const wallets = useWebWallets();
  const selection = useWebSelection();
  const { session } = useSession();
  const cdp = useCdpSigner();
  const utils = trpc.useUtils();
  // A connected browser wallet wins; else the wallet Coinbase made at a Google or email sign-in.
  const { address, source } = resolveWallet({ appAddress: selection?.account.address ?? null, session });
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // After a reload the session remembers the address; reconnect without a prompt to that account.
  useEffect(() => {
    if (selection || session?.method !== "wallet" || !session.address) return;
    let cancelled = false;
    (async () => {
      for (const wallet of wallets) {
        const known = wallet.accounts.find((account) => account.address === session.address);
        const account = known ?? (await connectAccount(wallet, true).catch(() => null));
        if (cancelled) return;
        if (account?.address === session.address) {
          setSelection({ wallet, account });
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selection, session?.method, session?.address, wallets]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const wallet = selection?.wallet ?? currentWallets()[0];
      if (!wallet) {
        setError(NO_WEB_WALLET);
        return;
      }
      const account = await connectAccount(wallet);
      if (!account) throw new Error("The wallet connected without an account.");
      setSelection({ wallet, account });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      setError(/reject|cancel|closed|denied/i.test(message) ? "Wallet connection was cancelled. Nothing changed." : message);
    } finally {
      setConnecting(false);
    }
  }, [selection]);

  const disconnect = useCallback(async () => {
    const wallet = selection?.wallet;
    setSelection(null);
    setError(null);
    if (wallet) await disconnectWallet(wallet).catch(() => undefined);
  }, [selection]);

  const signAndSendWithTables = useCallback(
    async (
      groups: TableGroup[],
      options: { check: TradeCheck; onSent?: (sent: SentTransaction, index: number) => void; sponsorRentMint?: string; feeRelay?: boolean },
    ) => {
      setError(null);
      const rpc = phoneRpc();
      if (!selection && source === "plunko" && address) {
        if (!cdp) throw new TradeRefusal(PLUNKO_WALLET_SIGN_SOON);
        try {
          return await relaySendWithTables(
            groups,
            {
              owner: address,
              relayFeePayer: async () => (await utils.client.kobby.relayConfig.query()).feePayer,
              relaySign: async (transaction) => {
                const accessToken = await cdp.getAccessToken();
                if (!accessToken) throw new TradeRefusal("Your sign-in has expired. Sign in again and retry. Nothing was sent.");
                return (await utils.client.kobby.relaySign.mutate({ transaction, accessToken })).transaction;
              },
              signAsOwner: (wire) => cdp.signTransaction(address, wire),
              sendWire: async (wire) => {
                await rpc.sendTransaction(wire as Base64EncodedWireTransaction, { encoding: "base64" }).send();
              },
              getLatestBlockhash: async () => {
                const { context, value } = await rpc.getLatestBlockhash().send();
                return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight, slot: context.slot };
              },
              fetchTables: (addresses) => fetchAddressesForLookupTables(addresses, rpc),
            },
            options,
          );
        } catch (caught) {
          if (caught instanceof TradeRefusal) throw caught;
          const message = caught instanceof Error ? caught.message : String(caught);
          throw new Error(message || "Your Plunko wallet didn't send the transaction.");
        }
      }
      if (!selection) throw new TradeRefusal("Connect your wallet to sign.");
      const readLatest = async (): Promise<LatestBlockhash> => {
        const { context, value } = await rpc.getLatestBlockhash().send();
        return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight, slot: context.slot };
      };
      // The old path: the wallet pays its own fee, signs AND sends.
      const selfPaid = async () => {
        const first = await readLatest().catch(() => {
          throw new TradeRefusal("Plunko couldn't reach Solana to build the transaction. Nothing was sent.");
        });
        let usedFirst = false;
        return sendCheckedWithTables(groups, {
          feePayer: sendingSigner(selection.wallet, selection.account),
          getLatestBlockhash: async () => {
            if (!usedFirst) {
              usedFirst = true;
              return first;
            }
            return readLatest();
          },
          fetchTables: (addresses) => fetchAddressesForLookupTables(addresses, rpc),
          check: options.check,
          onSent: options.onSent,
        });
      };
      try {
        // A wallet app on a deposit, withdraw or send: Plunko's Kora pays the fee when the relay
        // is on for wallet apps and the wallet can sign without sending (owner-sign.ts).
        const signOnly = canSignOnly(selection.wallet);
        const config = options.feeRelay && signOnly ? await utils.client.kobby.relayConfig.query().catch(() => null) : null;
        if (options.feeRelay && config?.feePayer && feeRoute({ source: "wallet-app", relay: config, canSignOnly: signOnly }) === "relay") {
          const owner = selection.account.address;
          const feePayer = config.feePayer;
          return await relayThenSelfPaid(
            groups,
            {
              owner,
              relayFeePayer: async () => feePayer,
              relaySign: async (transaction) => (await utils.client.kobby.relaySign.mutate({ transaction, walletApp: true })).transaction,
              signAsOwner: bytesOwnerSigner(signOnlyBytes(selection.wallet, selection.account), owner),
              sendWire: async (wire) => {
                await rpc.sendTransaction(wire as Base64EncodedWireTransaction, { encoding: "base64" }).send();
              },
              getLatestBlockhash: readLatest,
              fetchTables: (addresses) => fetchAddressesForLookupTables(addresses, rpc),
            },
            options,
            selfPaid,
          );
        }
        return await selfPaid();
      } catch (caught) {
        if (caught instanceof TradeRefusal) throw caught;
        const message = caught instanceof Error ? caught.message : String(caught);
        if (/reject|cancel|closed|denied/i.test(message)) throw new Error("Signature cancelled. Nothing more was sent.");
        throw new Error(message || "The wallet didn't send the transaction.");
      }
    },
    [selection, source, address, cdp, utils],
  );

  const canSign = Boolean(selection) || wallets.length > 0 || source === "plunko";

  const value = useMemo<WalletContextValue>(
    () => ({
      address,
      source,
      connected: Boolean(address),
      connecting,
      mode: canSign ? "wallet" : "preview",
      error,
      connect,
      disconnect,
      signAndSendWithTables,
      clearError: () => setError(null),
    }),
    [address, source, canSign, connecting, connect, disconnect, error, signAndSendWithTables],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const context = useContext(WalletContext);
  if (!context) throw new Error("useWallet must be used inside WalletProvider");
  return context;
}
