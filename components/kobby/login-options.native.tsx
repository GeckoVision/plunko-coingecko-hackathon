import { useMobileWallet } from "@wallet-ui/react-native-kit";
import * as Crypto from "expo-crypto";
import { Fragment, useState } from "react";
import { Platform, Text } from "react-native";

import { EmailSignIn } from "@/components/kobby/email-sign-in";
import { LastMethodHint, useLastMethod } from "@/components/kobby/last-method-hint";
import { PreviewSignIn } from "@/components/kobby/preview-sign-in";
import { SocialSignIn } from "@/components/kobby/social-sign-in";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useSession } from "@/lib/state/session";
import { classifyWalletSignInError, splitSignedPayload, type WalletSignInFailure } from "@/lib/wallet/sign-in-errors";
import {
  SignInCheckError,
  buildSignInPayload,
  buildSiwsMessage,
  checkSignIn,
  makeNonce,
  type SiwsPayload,
} from "@/lib/wallet/siws";
import { cdpConfigured } from "@/src/features/core/data-access/app-providers";
import { useCopy } from "@/lib/i18n/use-copy";
import { loginOrder } from "@/shared/login-order";

type Signed = { address: string; signedMessage: Uint8Array; signature: Uint8Array };

/**
 * The phone. Google first (founder, 10 Dec 2026), through Coinbase CDP and shown only when CDP is
 * configured. On Android the wallet comes right after it, open (founder, 12 Dec 2026: the Solana
 * Mobile track signs in through MWA), then email and "Look around first". On iOS the wallet stays
 * closed under "More ways to sign in" (shared/login-order.ts). The wallet is Sign-In-With-Solana
 * through the Mobile Wallet Adapter, which lets Android offer every installed wallet (Seed Vault,
 * Phantom, Solflare). One round trip authorizes AND signs; a connect-then-signMessage fallback
 * covers wallets without MWA sign-in.
 */
export function LoginOptions() {
  const LOGIN_COPY = useCopy().login;
  const lastMethod = useLastMethod();
  const mwa = useMobileWallet();
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<WalletSignInFailure | null>(null);

  async function signWithWallet(payload: SiwsPayload): Promise<Signed> {
    try {
      const output = await mwa.signIn(payload);
      return {
        address: String(output.account.address),
        signedMessage: output.signedMessage,
        signature: output.signature,
      };
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (!/sign in result not retrieved/i.test(message)) throw caught;
    }
    // The wallet connected but did not return a sign-in result: sign the same SIWS text as a message.
    const account = await mwa.connect();
    const address = String(account.address);
    const signedMessage = new TextEncoder().encode(buildSiwsMessage(address, payload));
    const signedPayload = await mwa.signMessages(signedMessage);
    const signature = splitSignedPayload(signedMessage, signedPayload);
    if (!signature) throw new SignInCheckError("The wallet returned something that is not a signature.");
    return { address, signedMessage, signature };
  }

  async function onWallet() {
    setBusy(true);
    setFailure(null);
    try {
      const payload = buildSignInPayload(makeNonce(Crypto.randomUUID()), new Date());
      const signed = await signWithWallet(payload);
      checkSignIn({ ...signed, payload });
      // Only who and when are kept; the signature and message go out of scope here.
      await signIn("wallet", signed.address);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      setFailure(classifyWalletSignInError(message, caught instanceof SignInCheckError));
    } finally {
      setBusy(false);
    }
  }

  if (failure === "no-wallet" && !cdpConfigured) {
    return (
      <>
      <Card className="gap-3">
        <Eyebrow>{LOGIN_COPY.none.title}</Eyebrow>
        <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.none.body}</Text>
        <Button label={LOGIN_COPY.none.retry} loading={busy} onPress={onWallet} />
      </Card>
      <PreviewSignIn />
      </>
    );
  }

  const failureLine =
    failure === "cancelled"
      ? LOGIN_COPY.wallet.cancelled
      : failure === "check"
        ? LOGIN_COPY.wallet.checkFailed
        : failure === "no-wallet"
          ? LOGIN_COPY.none.body
          : failure === "failed"
            ? LOGIN_COPY.wallet.failed
            : null;

  // Android names the Seeker wallet; any MWA wallet answers the same button.
  const seeker = Platform.OS === "android";
  const walletCard = (
    <Card className="gap-3">
      <Button
        label={busy ? LOGIN_COPY.wallet.busy : seeker ? LOGIN_COPY.wallet.seeker.button : LOGIN_COPY.wallet.button}
        icon="wallet-outline"
        variant={cdpConfigured ? "secondary" : "primary"}
        loading={busy}
        onPress={onWallet}
      />
      {seeker ? <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.wallet.seeker.sub}</Text> : null}
      <Text className="font-sans text-xs text-muted">{LOGIN_COPY.wallet.explain}</Text>
      {failureLine ? (
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
          {failureLine}
        </Text>
      ) : null}
    </Card>
  );

  // Without CDP (no project id in this build) the wallet is the only way in, so it leads.
  if (!cdpConfigured) {
    return (
      <>
        {walletCard}
        <PreviewSignIn />
      </>
    );
  }

  return (
    <>
      {loginOrder(Platform.OS).map((step) => {
        switch (step) {
          case "social":
            return <SocialSignIn key={step} />;
          case "wallet":
            // Open, right after Google: the same card and handler the disclosure holds elsewhere.
            return (
              <Fragment key={step}>
                <LastMethodHint method="wallet" last={lastMethod} />
                {walletCard}
              </Fragment>
            );
          case "email":
            return <EmailSignIn key={step} />;
          case "preview":
            return <PreviewSignIn key={step} />;
          case "more":
            // Closed: the hint stays visible above it.
            return (
              <Fragment key={step}>
                <LastMethodHint method="wallet" last={lastMethod} />
                <AdvancedDisclosure title={LOGIN_COPY.more.title}>
                  <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.more.body}</Text>
                  {walletCard}
                </AdvancedDisclosure>
              </Fragment>
            );
        }
      })}
    </>
  );
}
