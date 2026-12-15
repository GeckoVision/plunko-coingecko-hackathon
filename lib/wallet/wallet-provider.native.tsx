import { fetchAddressesForLookupTables, type Base64EncodedWireTransaction } from "@solana/kit";
import { useMobileWallet } from "@wallet-ui/react-native-kit";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

import {
  signAndSendWithTables as sendCheckedWithTables,
  TradeRefusal,
  type LatestBlockhash,
  type SentTransaction,
  type TableGroup,
  type TradeCheck,
} from "./trade-send";
import { trpc } from "../trpc";
import { useSession } from "../state/session-store";

import { feeRoute } from "../../shared/fee-route";
import { useCdpSigner } from "./cdp-signer";
import { mwaOwnerSigner, relayThenSelfPaid } from "./owner-sign";
import { relaySendWithTables } from "./relay-send";

import { type WalletContextValue, type WalletProviderProps } from "./types";
import { PLUNKO_WALLET_SIGN_SOON, resolveWallet } from "./wallet-source";

const WalletContext = createContext<WalletContextValue | null>(null);

function NativeWalletBridge({ children }: WalletProviderProps) {
  const wallet = useMobileWallet();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { session } = useSession();
  const cdp = useCdpSigner();
  const utils = trpc.useUtils();
  const appAddress = wallet.account?.address ? String(wallet.account.address) : null;
  // A connected wallet app wins; else the wallet Coinbase made at a Google or email sign-in.
  const { address, source } = resolveWallet({ appAddress, session });

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      await wallet.connect();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (/dismiss|cancel|closed|reject/i.test(message)) {
        setError("Wallet connection was cancelled. Nothing changed.");
      } else {
        setError(message || "The wallet couldn't connect. Is a Solana wallet installed?");
      }
    } finally {
      setConnecting(false);
    }
  }, [wallet]);

  const disconnect = useCallback(async () => {
    try {
      await wallet.disconnect();
    } catch {
      // A disconnected wallet is already the desired state.
    }
    setError(null);
  }, [wallet]);

  const signAndSendWithTables = useCallback(
    async (
      groups: TableGroup[],
      options: { check: TradeCheck; onSent?: (sent: SentTransaction, index: number) => void; sponsorRentMint?: string; feeRelay?: boolean },
    ) => {
      setError(null);
      const account = wallet.account;
      if (!account && source === "plunko" && address) {
        // The sign-in wallet: Kora pays the fee, CDP signs as the saver (lib/wallet/relay-send.ts).
        if (!cdp) throw new TradeRefusal(PLUNKO_WALLET_SIGN_SOON);
        const rpc = wallet.client.rpc;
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
      if (!account) throw new TradeRefusal("Connect your wallet to sign.");
      const rpc = wallet.client.rpc;
      const readLatest = async (): Promise<LatestBlockhash> => {
        const { context, value } = await rpc.getLatestBlockhash().send();
        return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight, slot: context.slot };
      };
      // The old path: the wallet pays its own fee, signs AND sends.
      const selfPaid = async () => {
        // The first blockhash also fixes the slot the wallet must have seen before it sends.
        const first = await readLatest().catch(() => {
          throw new TradeRefusal("Plunko couldn't reach Solana to build the transaction. Nothing was sent.");
        });
        let usedFirst = false;
        return sendCheckedWithTables(groups, {
          // The template's MWA signer: the wallet signs AND sends; Plunko never holds a key.
          feePayer: wallet.getTransactionSigner(account.address, first.slot ?? 0n),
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
        // is on for wallet apps; the wallet signs only as the saver (owner-sign.ts).
        const config = options.feeRelay ? await utils.client.kobby.relayConfig.query().catch(() => null) : null;
        if (options.feeRelay && config?.feePayer && feeRoute({ source: "wallet-app", relay: config }) === "relay") {
          const owner = String(account.address);
          const feePayer = config.feePayer;
          return await relayThenSelfPaid(
            groups,
            {
              owner,
              relayFeePayer: async () => feePayer,
              relaySign: async (transaction) => (await utils.client.kobby.relaySign.mutate({ transaction, walletApp: true })).transaction,
              signAsOwner: mwaOwnerSigner((transaction) => wallet.signTransactions(transaction), owner),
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
        if (/dismiss|cancel|closed|reject/i.test(message)) {
          throw new Error("Signature cancelled. Nothing more was sent.");
        }
        throw new Error(message || "The wallet didn't send the transaction.");
      }
    },
    [wallet, source, address, cdp, utils],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      address,
      source,
      connected: Boolean(address),
      connecting,
      mode: "wallet",
      error,
      connect,
      disconnect,
      signAndSendWithTables,
      clearError: () => setError(null),
    }),
    [address, source, connecting, connect, disconnect, error, signAndSendWithTables],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

/**
 * Plunko's wallet API (address, connect, disconnect, the guarded signAndSendWithTables) over the template's
 * MobileWalletProvider, which src/features/core/data-access/app-providers.tsx mounts above
 * this. The provider is no longer created here, so there is one wallet adapter in the tree.
 */
export function WalletProvider({ children }: WalletProviderProps) {
  return <NativeWalletBridge>{children}</NativeWalletBridge>;
}

export function useWallet(): WalletContextValue {
  const context = useContext(WalletContext);
  if (!context) throw new Error("useWallet must be used inside WalletProvider");
  return context;
}
