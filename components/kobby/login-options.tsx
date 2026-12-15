import { useState } from "react";
import { Linking, Platform, Text } from "react-native";

import { EmailSignIn } from "@/components/kobby/email-sign-in";
import { LastMethodHint, useLastMethod } from "@/components/kobby/last-method-hint";
import { PreviewSignIn } from "@/components/kobby/preview-sign-in";
import { SocialSignIn } from "@/components/kobby/social-sign-in";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useSession } from "@/lib/state/session";
import { classifyWalletSignInError, type WalletSignInFailure } from "@/lib/wallet/sign-in-errors";
import { SignInCheckError, buildSignInPayload, checkSignIn, makeNonce } from "@/lib/wallet/siws";
import { openInWalletLinks, signInWithWallet, type StandardWallet } from "@/lib/wallet/web-standard";
import { setSelection, useWebWallets } from "@/lib/wallet/web-wallet-store";
import { cdpConfigured } from "@/src/features/core/data-access/app-providers";
import { useCopy } from "@/lib/i18n/use-copy";
import { PLUNKO_SITE_URL } from "@/shared/site";

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return makeNonce(Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""));
}

/**
 * Web. Same order as the phone (founder, 11 Dec 2026): Google, then email with a one-time code,
 * both through Coinbase CDP and shown only when CDP is configured. Then "Look around first", the
 * read-only preview (UX review, 11 Dec 2026). Then, closed under "More ways to sign in",
 * Sign-In-With-Solana through any Wallet Standard wallet in this browser (an extension on a
 * computer, or the wallet app's own browser on a phone), or, with none, links to open the page
 * inside a wallet app. Without CDP the wallets lead, open, and the preview follows.
 */
export function LoginOptions() {
  const LOGIN_COPY = useCopy().login;
  const lastMethod = useLastMethod();
  const { signIn } = useSession();
  const wallets = useWebWallets();
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<WalletSignInFailure | null>(null);

  async function onWallet(wallet: StandardWallet) {
    setBusy(wallet.name);
    setFailure(null);
    try {
      // The wallet compares the sign-in domain with the page it runs on.
      const domain = Platform.OS === "web" && typeof window !== "undefined" ? window.location.host : undefined;
      const base = buildSignInPayload(randomNonce(), new Date());
      const payload = domain ? { ...base, domain } : base;
      const signed = await signInWithWallet(wallet, payload);
      checkSignIn({ address: signed.address, payload, signedMessage: signed.signedMessage, signature: signed.signature });
      setSelection({ wallet, account: signed.account });
      await signIn("wallet", signed.address);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      setFailure(classifyWalletSignInError(message, caught instanceof SignInCheckError));
    } finally {
      setBusy(null);
    }
  }

  const failureLine =
    failure === "cancelled"
      ? LOGIN_COPY.wallet.cancelled
      : failure === "check"
        ? LOGIN_COPY.wallet.checkFailed
        : failure
          ? LOGIN_COPY.wallet.failed
          : null;

  const pageUrl = typeof window !== "undefined" ? window.location.origin : PLUNKO_SITE_URL;

  const walletOptions =
    wallets.length > 0 ? (
      <Card className="gap-3">
        {wallets.map((wallet) => (
          <Button
            key={wallet.name}
            label={busy === wallet.name ? LOGIN_COPY.wallet.busy : LOGIN_COPY.web.walletButton(wallet.name)}
            icon="wallet-outline"
            variant={cdpConfigured ? "secondary" : "primary"}
            loading={busy === wallet.name}
            onPress={() => onWallet(wallet)}
          />
        ))}
        <Text className="font-sans text-xs text-muted">{LOGIN_COPY.wallet.explain}</Text>
        {failureLine ? (
          <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
            {failureLine}
          </Text>
        ) : null}
      </Card>
    ) : (
      <Card className="gap-3">
        <Eyebrow>{LOGIN_COPY.web.noWalletTitle}</Eyebrow>
        <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.web.noWalletBody}</Text>
        {openInWalletLinks(pageUrl).map((link) => (
          <Button key={link.name} label={LOGIN_COPY.web.openIn(link.name)} icon="open-outline" onPress={() => Linking.openURL(link.url)} />
        ))}
      </Card>
    );

  // Without CDP the browser wallet is the only way in, so it leads, open.
  if (!cdpConfigured) {
    return (
      <>
        {walletOptions}
        <PreviewSignIn />
      </>
    );
  }

  return (
    <>
      <SocialSignIn />
      <EmailSignIn />
      <PreviewSignIn />
      {/* Under "More ways to sign in", closed: the hint stays visible above it. */}
      <LastMethodHint method="wallet" last={lastMethod} />
      <AdvancedDisclosure title={LOGIN_COPY.more.title}>
        <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.more.body}</Text>
        {walletOptions}
      </AdvancedDisclosure>
    </>
  );
}
