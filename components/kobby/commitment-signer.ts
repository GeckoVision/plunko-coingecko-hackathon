import { SolanaSignMessage, type SolanaSignMessageFeature } from "@solana/wallet-standard-features";

import { useSession } from "@/lib/state/session";
import { useCdpSigner } from "@/lib/wallet/cdp-signer";
import { COMMITMENT_UNAVAILABLE, commitmentRoute, commitmentSignedBy, signForRoute } from "@/lib/wallet/commitment-route";
import type { SignedText } from "@/lib/wallet/commitment-session";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { connectAccount } from "@/lib/wallet/web-standard";
import { getSelection, setSelection, useWebSelection, useWebWallets } from "@/lib/wallet/web-wallet-store";

import type { CommitmentSigner, SignedCommitment } from "./commitment-signer-types";

/**
 * Web. A Google, email or Apple saver signs with the Plunko account (Coinbase CDP)
 * (lib/wallet/commitment-route.ts). A wallet saver signs with the Wallet Standard wallet picked
 * at sign-in (`solana:signMessage`); with no selection yet, the first usable wallet in this
 * browser is connected.
 */
export function useCommitmentSigner(): CommitmentSigner {
  const selection = useWebSelection();
  const wallets = useWebWallets();
  const { session } = useSession();
  const { source, address } = useWallet();
  const cdp = useCdpSigner();
  const route = commitmentRoute({ source, address, method: session?.method ?? null, cdpReady: Boolean(cdp), cdpSignedIn: Boolean(cdp?.signedIn), platform: "web" });
  const noBrowserWallet = route.kind === "web-wallet" && !selection && wallets.length === 0;
  const embedded = route.kind === "embedded";

  async function walletSign(build: (address: string) => string): Promise<SignedText> {
    let current = getSelection();
    if (!current) {
      const wallet = wallets[0];
      if (!wallet) throw new Error("No Solana wallet in this browser.");
      const account = await connectAccount(wallet);
      if (!account) throw new Error("The wallet connected without an account.");
      current = { wallet, account };
      setSelection(current);
    }
    const features = current.wallet.features as Record<string, unknown>;
    const signMessage = features[SolanaSignMessage] as SolanaSignMessageFeature[typeof SolanaSignMessage] | undefined;
    if (!signMessage) throw new Error("This wallet can't sign a message.");
    const signerAddress = current.account.address;
    const message = new TextEncoder().encode(build(signerAddress));
    const [output] = await signMessage.signMessage({ account: current.account, message });
    if (!output) throw new Error("The wallet returned no signature.");
    return { address: signerAddress, message: output.signedMessage ?? message, signature: output.signature };
  }

  return {
    available: route.kind !== "unavailable" && !noBrowserWallet,
    unavailableReason: route.kind === "unavailable" ? route.reason : noBrowserWallet ? COMMITMENT_UNAVAILABLE.noWebWallet : null,
    signedBy: commitmentSignedBy(source, route),
    address: embedded ? route.address : (selection?.account.address ?? null),
    // The browser wallet was picked at sign-in; there is no system chooser here.
    mayAskWhichWallet: false,
    sign(build: (address: string) => string): Promise<SignedCommitment> {
      return signForRoute(route, { cdp, walletSign }, build);
    },
  };
}
