import { useSignInWithOAuth } from "@coinbase/cdp-hooks";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import { LastMethodHint, useLastMethod } from "@/components/kobby/last-method-hint";
import { Button, Card, K } from "@/components/kobby/ui";
import { useEmbeddedSignIn } from "@/lib/wallet/use-embedded-sign-in";
import { useCopy } from "@/lib/i18n/use-copy";

type Provider = "google" | "apple";

// Off until Plunko has an Apple Developer account: CDP needs Apple's own keys for Apple sign-in
// (founder, 11 Dec 2026). Google and email cover Android meanwhile.
export const APPLE_SIGN_IN = false;

/**
 * Google and Apple through Coinbase's CDP embedded wallets, first on the sign-in screen: most
 * savers are not crypto users (founder, 10 Dec 2026). Rendered only when CDP is configured. CDP
 * opens the provider's page and comes back through `kobby://oauth-callback`; the shared wallet
 * step then records the session with the saver's Solana address.
 */
export function SocialSignIn() {
  const LOGIN_COPY = useCopy().login;
  const { signInWithOAuth, oauthState } = useSignInWithOAuth();
  const embedded = useEmbeddedSignIn(LOGIN_COPY);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [last, setLast] = useState<Provider>("google");
  const lastMethod = useLastMethod();
  const { stop } = embedded;

  // CDP reports a closed or failed provider page through its OAuth state, not by throwing.
  useEffect(() => {
    if (oauthState?.status !== "error") return;
    const reason = `${oauthState.error ?? ""} ${oauthState.errorDescription ?? ""}`;
    stop(/cancel|dismiss|closed/i.test(reason) ? LOGIN_COPY.social.cancelled : LOGIN_COPY.social.failed);
  }, [oauthState, stop, LOGIN_COPY]);

  async function onProvider(provider: Provider) {
    setBusy(provider);
    setLast(provider);
    embedded.setError(null);
    try {
      // A CDP session still on this phone skips the provider page.
      if (!embedded.hasUser) await signInWithOAuth(provider);
      embedded.finish(provider);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      embedded.setError(/cancel|dismiss|closed/i.test(message) ? LOGIN_COPY.social.cancelled : LOGIN_COPY.social.failed);
    } finally {
      setBusy(null);
    }
  }

  const waiting = busy !== null || embedded.settingUp;
  return (
    <Card className="gap-3">
      <Button
        label={busy === "google" ? LOGIN_COPY.social.busy : LOGIN_COPY.social.google}
        icon="logo-google"
        loading={busy === "google" || (embedded.settingUp && last === "google")}
        disabled={waiting && busy !== "google"}
        onPress={() => onProvider("google")}
      />
      <LastMethodHint method="google" last={lastMethod} />
      {APPLE_SIGN_IN ? (
        <Button
          label={busy === "apple" ? LOGIN_COPY.social.busy : LOGIN_COPY.social.apple}
          icon="logo-apple"
          variant="secondary"
          loading={busy === "apple" || (embedded.settingUp && last === "apple")}
          disabled={waiting && busy !== "apple"}
          onPress={() => onProvider("apple")}
        />
      ) : null}
      {APPLE_SIGN_IN ? <LastMethodHint method="apple" last={lastMethod} /> : null}
      <Text className="font-sans text-xs text-muted">{embedded.settingUp ? LOGIN_COPY.email.creatingWallet : LOGIN_COPY.social.explain}</Text>
      {embedded.error ? (
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
          {embedded.error}
        </Text>
      ) : null}
      {embedded.error === LOGIN_COPY.email.walletFailed ? (
        <Button label={LOGIN_COPY.email.walletRetry} variant="ghost" onPress={() => embedded.retry(last)} />
      ) : null}
    </Card>
  );
}
