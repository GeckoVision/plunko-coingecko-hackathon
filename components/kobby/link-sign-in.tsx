import { useCurrentUser, useLinkEmail, useLinkGoogle, useVerifyEmailOTP } from "@coinbase/cdp-hooks";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Text, TextInput, View } from "react-native";

import { inputStyle } from "@/components/kobby/email-sign-in";
import { Button, K } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { linkedWays } from "@/lib/state/sign-in-account";
import {
  getLinkResult,
  googleLinkResult,
  linkGoogleFlow,
  linkResultLine,
  peekLinkPending,
  setLinkResult,
  startEmailLink,
  subscribeLinkResult,
  takeLinkPending,
  verifyEmailLink,
} from "@/lib/wallet/link-sign-in";

/** The last link result (lib/wallet/link-sign-in.ts), shared with the web return and the phone's /oauth-callback. */
export function useLinkResult() {
  return useSyncExternalStore(subscribeLinkResult, getLinkResult, getLinkResult);
}

/**
 * Me tab, Google or email accounts only: which ways in open this account, and adding the other one,
 * so Google on the phone and email on the web reach the same wallet (founder, 12 Dec 2026). Rendered
 * only inside CDP's provider. A Google link leaves the app; its result comes back through CDP's OAuth
 * state, the phone's /oauth-callback or, on the web, app-providers.web.tsx after the page returns.
 */
export function LinkSignIn() {
  const words = useCopy().account;
  const { currentUser } = useCurrentUser();
  const { linkGoogle, oauthState } = useLinkGoogle();
  const { linkEmail } = useLinkEmail();
  const { verifyEmailOTP } = useVerifyEmailOTP();
  const result = useLinkResult();
  const ways = linkedWays(currentUser);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [flowId, setFlowId] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  // CDP keeps its last OAuth state (a Google sign-in's "success" included), so only a state that
  // arrives after this screen started a link counts as that link's answer.
  const baseline = useRef(oauthState);

  useEffect(() => {
    if (oauthState === baseline.current || peekLinkPending() !== "google") return;
    const answer = googleLinkResult(oauthState);
    if (!answer) return;
    // A closed browser on the phone can still be followed by /oauth-callback with a code, so only a
    // finished link takes the pending mark; a cancel leaves it for that route.
    if (answer.outcome === "linked") takeLinkPending();
    setLinkResult(answer);
  }, [oauthState]);

  async function onGoogle() {
    setLinkResult(null);
    baseline.current = oauthState;
    setGoogleBusy(true);
    const started = await linkGoogleFlow(() => linkGoogle());
    if (!started.ok) {
      setGoogleBusy(false);
      setLinkResult({ method: "google", outcome: started.outcome });
    }
  }

  async function onSendCode() {
    setLinkResult(null);
    setEmailBusy(true);
    const started = await startEmailLink(linkEmail, email);
    setEmailBusy(false);
    if (started.ok) setFlowId(started.flowId);
    else setLinkResult({ method: "email", outcome: started.outcome });
  }

  async function onVerify() {
    if (!flowId) return;
    setEmailBusy(true);
    const verified = await verifyEmailLink(verifyEmailOTP, flowId, code);
    setEmailBusy(false);
    setLinkResult({ method: "email", outcome: verified.ok ? "linked" : verified.outcome });
    if (verified.ok) closeEmail();
  }

  function closeEmail() {
    setEmailOpen(false);
    setFlowId(null);
    setEmail("");
    setCode("");
  }

  const linkedList = [ways.google ? words.way.google : null, ways.apple ? words.way.apple : null, ways.email].filter((way): way is string => Boolean(way));
  // Waiting ends when the link's answer arrives, from whichever door it comes back through.
  const googleWaiting = googleBusy && result?.method !== "google";
  const canAddGoogle = !ways.google;
  const canAddEmail = !ways.email;
  const resultTone = result && result.outcome === "linked" ? K.text : K.destructive;

  return (
    <View className="gap-3">
      {linkedList.length > 0 ? <Text className="font-sans text-xs text-muted">{words.linkedLine(linkedList.join(", "))}</Text> : null}
      {canAddGoogle || canAddEmail ? (
        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{words.addTitle}</Text>
          {canAddGoogle ? (
            <Button
              label={googleWaiting ? words.waitingGoogle : words.addGoogle}
              icon="logo-google"
              variant="secondary"
              loading={googleWaiting}
              disabled={googleWaiting || emailBusy}
              onPress={() => void onGoogle()}
            />
          ) : null}
          {canAddEmail && !emailOpen ? (
            <Button label={words.addEmail} icon="mail-outline" variant="secondary" disabled={googleWaiting} onPress={() => setEmailOpen(true)} />
          ) : null}
          {canAddEmail && emailOpen ? (
            <View className="gap-2">
              {flowId === null ? (
                <View>
                  <Text className="text-[13px] font-semibold text-foreground">{words.emailLabel}</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    inputMode="email"
                    placeholder={words.emailPlaceholder}
                    placeholderTextColor={K.secondary}
                    accessibilityLabel={words.emailLabel}
                    style={inputStyle}
                  />
                </View>
              ) : (
                <View>
                  <Text className="text-[13px] font-semibold text-foreground">{words.codeLabel}</Text>
                  <TextInput
                    value={code}
                    onChangeText={setCode}
                    autoComplete="one-time-code"
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={words.codePlaceholder}
                    placeholderTextColor={K.secondary}
                    accessibilityLabel={words.codeLabel}
                    style={inputStyle}
                  />
                </View>
              )}
              {flowId === null ? (
                <Button label={words.sendCode} loading={emailBusy} disabled={!/\S+@\S+\.\S+/.test(email)} onPress={() => void onSendCode()} />
              ) : (
                <Button label={words.confirm} loading={emailBusy} disabled={code.trim().length < 6} onPress={() => void onVerify()} />
              )}
              <Button label={words.cancel} variant="ghost" onPress={closeEmail} />
            </View>
          ) : null}
        </View>
      ) : null}
      {result ? (
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: resultTone }}>
          {linkResultLine(result, words)}
        </Text>
      ) : null}
    </View>
  );
}
