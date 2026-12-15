import { useAuthorization, useMobileWallet, type KitMobileWallet } from "@wallet-ui/react-native-kit";

import { useSession } from "@/lib/state/session";
import { useCdpSigner } from "@/lib/wallet/cdp-signer";
import { commitmentRoute, commitmentSignedBy, signForRoute } from "@/lib/wallet/commitment-route";
import { signCommitmentInOneSession, type CommitmentWalletSession, type OneSessionWallet } from "@/lib/wallet/commitment-session";
import { useWallet } from "@/lib/wallet/wallet-provider";

import type { CommitmentSigner, SignedCommitment } from "./commitment-signer-types";

/**
 * Android. A Google, email or Apple saver signs with the Plunko account (Coinbase CDP): no
 * wallet app opens (lib/wallet/commitment-route.ts). A wallet-app saver signs through the
 * Mobile Wallet Adapter in ONE session: connectAnd opens the session; inside it authorizeSession
 * reuses the stored auth token and persists the result exactly as connect() does; then
 * signMessages runs in that same session for the address that session authorized. Bytes only:
 * no transaction and no SOL.
 */
export function useCommitmentSigner(): CommitmentSigner {
  const mwa = useMobileWallet();
  const { authorizeSession } = useAuthorization({ chain: mwa.chain, identity: mwa.identity, store: mwa.store });
  const { session } = useSession();
  const { source, address } = useWallet();
  const cdp = useCdpSigner();
  const route = commitmentRoute({ source, address, method: session?.method ?? null, cdpReady: Boolean(cdp), cdpSignedIn: Boolean(cdp?.signedIn), platform: "native" });
  const wallet: OneSessionWallet = {
    async transact<T>(run: (session: CommitmentWalletSession) => Promise<T>): Promise<T> {
      const box: { done: boolean; value?: T } = { done: false };
      await mwa.connectAnd(async (session) => {
        // connectAnd types the session as AuthorizeAPI; at runtime it is the protocol-kit MobileWallet.
        const kit = session as KitMobileWallet;
        box.value = await run({
          authorize: async () => {
            const account = await authorizeSession(kit);
            return { address: String(account.address), addressBase64: account.addressBase64 };
          },
          signMessages: (params) => kit.signMessages(params),
        });
        box.done = true;
      });
      if (!box.done) throw new Error("The wallet session ended without an answer.");
      return box.value as T;
    },
  };
  const embedded = route.kind === "embedded";
  return {
    available: route.kind !== "unavailable",
    unavailableReason: route.kind === "unavailable" ? route.reason : null,
    signedBy: commitmentSignedBy(source, route),
    address: embedded ? route.address : mwa.account ? String(mwa.account.address) : null,
    mayAskWhichWallet: route.kind === "mwa",
    sign(build: (address: string) => string): Promise<SignedCommitment> {
      return signForRoute(route, { cdp, walletSign: (text) => signCommitmentInOneSession(wallet, text) }, build);
    },
  };
}
