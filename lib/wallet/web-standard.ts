import { getTransactionEncoder, type Address, type SignatureBytes, type TransactionSendingSigner } from "@solana/kit";
import {
  SolanaSignAndSendTransaction,
  SolanaSignIn,
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignAndSendTransactionFeature,
  type SolanaSignTransactionFeature,
  type SolanaSignInFeature,
  type SolanaSignMessageFeature,
} from "@solana/wallet-standard-features";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  StandardConnect,
  StandardDisconnect,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
} from "@wallet-standard/features";

import { buildSiwsMessage, type SiwsPayload } from "./siws";

/**
 * The web wallet path: any Solana wallet that speaks the Wallet Standard (Phantom, Solflare,
 * Backpack, as a desktop extension or inside the wallet app's own browser on an iPhone or an
 * Android phone). The wallet signs AND sends; Plunko never holds a key. Everything here is pure
 * or takes the wallet as an argument, so the tests drive it with a fake wallet.
 */

export const SOLANA_MAINNET = "solana:mainnet" as const;

export type StandardWallet = Wallet;

/** A wallet Plunko can trade through: it connects, is on mainnet and can sign and send. */
export function isUsableWallet(wallet: Wallet): boolean {
  const features = wallet.features as Record<string, unknown>;
  return (
    wallet.chains.includes(SOLANA_MAINNET) &&
    StandardConnect in features &&
    SolanaSignAndSendTransaction in features
  );
}

export function usableWallets(wallets: readonly Wallet[]): Wallet[] {
  return wallets.filter(isUsableWallet);
}

function feature<T>(wallet: Wallet, name: string): T | null {
  const features = wallet.features as Record<string, unknown>;
  return name in features ? (features[name] as T) : null;
}

/** Connect and return the first mainnet account. `silent` reconnects without a prompt after a reload. */
export async function connectAccount(wallet: Wallet, silent = false): Promise<WalletAccount | null> {
  const connect = feature<StandardConnectFeature[typeof StandardConnect]>(wallet, StandardConnect);
  if (!connect) return null;
  const { accounts } = await connect.connect(silent ? { silent: true } : undefined);
  return accounts.find((account) => account.chains.includes(SOLANA_MAINNET)) ?? accounts[0] ?? null;
}

export async function disconnectWallet(wallet: Wallet): Promise<void> {
  const disconnect = feature<StandardDisconnectFeature[typeof StandardDisconnect]>(wallet, StandardDisconnect);
  await disconnect?.disconnect();
}

export type WebSignedIn = { account: WalletAccount; address: string; signedMessage: Uint8Array; signature: Uint8Array };

/**
 * Sign-In-With-Solana through the wallet's own `solana:signIn` when it has it (one prompt that
 * connects and signs), else connect and sign the same SIWS text with `solana:signMessage`.
 * The caller checks the result with checkSignIn before trusting it.
 */
export async function signInWithWallet(wallet: Wallet, payload: SiwsPayload): Promise<WebSignedIn> {
  const signIn = feature<SolanaSignInFeature[typeof SolanaSignIn]>(wallet, SolanaSignIn);
  if (signIn) {
    const [output] = await signIn.signIn({ ...payload, chainId: SOLANA_MAINNET });
    if (!output) throw new Error("The wallet returned no sign-in result.");
    return { account: output.account, address: output.account.address, signedMessage: output.signedMessage, signature: output.signature };
  }
  const signMessage = feature<SolanaSignMessageFeature[typeof SolanaSignMessage]>(wallet, SolanaSignMessage);
  if (!signMessage) throw new Error("This wallet can't sign a message.");
  const account = await connectAccount(wallet);
  if (!account) throw new Error("The wallet connected without an account.");
  const message = new TextEncoder().encode(buildSiwsMessage(account.address, payload));
  const [output] = await signMessage.signMessage({ account, message });
  if (!output) throw new Error("The wallet returned no signature.");
  return { account, address: account.address, signedMessage: output.signedMessage, signature: output.signature };
}

/**
 * A Kit sending signer over the wallet's `solana:signAndSendTransaction`. trade-send hands it
 * the exact message the guard checked; the wallet signs it and sends it, one at a time.
 */
export function sendingSigner(wallet: Wallet, account: WalletAccount): TransactionSendingSigner {
  const send = feature<SolanaSignAndSendTransactionFeature[typeof SolanaSignAndSendTransaction]>(wallet, SolanaSignAndSendTransaction);
  if (!send) throw new Error("This wallet can't sign and send transactions.");
  const encoder = getTransactionEncoder();
  return {
    address: account.address as Address,
    async signAndSendTransactions(transactions) {
      const signatures: SignatureBytes[] = [];
      for (const transaction of transactions) {
        const [output] = await send.signAndSendTransaction({
          account,
          chain: SOLANA_MAINNET,
          transaction: new Uint8Array(encoder.encode(transaction)),
        });
        if (!output) throw new Error("The wallet didn't send the transaction.");
        signatures.push(output.signature as SignatureBytes);
      }
      return signatures;
    },
  };
}

/** The wallet can sign without sending (`solana:signTransaction`): what the fee relay needs. */
export function canSignOnly(wallet: Wallet): boolean {
  return SolanaSignTransaction in (wallet.features as Record<string, unknown>);
}

/**
 * The fee relay's owner signature over `solana:signTransaction`: the wallet signs the bytes Kora
 * already signed, and sends nothing (lib/wallet/owner-sign.ts takes only the saver's signature).
 */
export function signOnlyBytes(wallet: Wallet, account: WalletAccount): (transaction: Uint8Array) => Promise<Uint8Array> {
  const sign = feature<SolanaSignTransactionFeature[typeof SolanaSignTransaction]>(wallet, SolanaSignTransaction);
  if (!sign) throw new Error("This wallet can't sign without sending.");
  return async (transaction) => {
    const [output] = await sign.signTransaction({ account, chain: SOLANA_MAINNET, transaction });
    if (!output) throw new Error("The wallet didn't sign the transaction.");
    return output.signedTransaction;
  };
}

/**
 * On a phone browser with no wallet (Safari on an iPhone, Chrome on Android), the way in is to
 * open this page inside a wallet app's own browser. These are the wallets' published
 * universal links; each opens the URL in that app.
 */
export function openInWalletLinks(pageUrl: string): { name: string; url: string }[] {
  const url = encodeURIComponent(pageUrl);
  const ref = encodeURIComponent(new URL(pageUrl).origin);
  return [
    { name: "Phantom", url: `https://phantom.app/ul/browse/${url}?ref=${ref}` },
    { name: "Solflare", url: `https://solflare.com/ul/v1/browse/${url}?ref=${ref}` },
  ];
}
