import { useSignInWithEmail, useVerifyEmailOTP } from "@coinbase/cdp-hooks";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";

import { LastMethodHint, useLastMethod } from "@/components/kobby/last-method-hint";
import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { FONT } from "@/lib/font-names";
import { useEmbeddedSignIn } from "@/lib/wallet/use-embedded-sign-in";
import { useCopy } from "@/lib/i18n/use-copy";

export const inputStyle = {
  minHeight: 48,
  borderWidth: 1,
  borderColor: K.border,
  borderRadius: 8,
  paddingHorizontal: 14,
  color: K.text,
  backgroundColor: K.surface,
  fontFamily: FONT.text,
  fontSize: 16,
  marginTop: 4,
} as const;

/**
 * Email sign-in through Coinbase's CDP embedded wallets (a one-time code by email). Rendered only
 * when CDP is configured, so these hooks always have their provider. The wallet step after
 * sign-in is shared with Google and Apple (lib/wallet/use-embedded-sign-in.ts).
 */
export function EmailSignIn() {
  const LOGIN_COPY = useCopy().login;
  const { signInWithEmail } = useSignInWithEmail();
  const { verifyEmailOTP } = useVerifyEmailOTP();
  const [flowId, setFlowId] = useState("");
  const embedded = useEmbeddedSignIn(LOGIN_COPY);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const lastMethod = useLastMethod();
  const { error: shownError, setError, settingUp } = embedded;
  const retryWallet = () => embedded.retry("email");

  async function onSend() {
    setBusy(true);
    setError(null);
    try {
      const started = await signInWithEmail({ email: email.trim() });
      setFlowId(started.flowId);
      setStep("code");
    } catch {
      setError(LOGIN_COPY.email.failed);
    } finally {
      setBusy(false);
    }
  }

  async function onVerify() {
    setBusy(true);
    setError(null);
    try {
      await verifyEmailOTP({ flowId, otp: code.trim() });
      embedded.finish("email");
    } catch {
      setError(LOGIN_COPY.email.failed);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Card className="gap-3">
        <Button
          label={LOGIN_COPY.email.button}
          variant="secondary"
          icon="mail-outline"
          onPress={() => {
            setError(null);
            // A CDP session still on this phone skips the code and goes straight to the wallet step.
            if (embedded.hasUser) embedded.finish("email");
            else setOpen(true);
          }}
          loading={settingUp}
        />
        <LastMethodHint method="email" last={lastMethod} />
        <Text className="font-sans text-xs text-muted">{LOGIN_COPY.email.buyNote}</Text>
        {shownError ? <ErrorLine text={shownError} /> : null}
        {shownError === LOGIN_COPY.email.walletFailed ? (
          <Button label={LOGIN_COPY.email.walletRetry} variant="ghost" onPress={retryWallet} />
        ) : null}
      </Card>
    );
  }

  return (
    <Card className="gap-3">
      <Eyebrow>{LOGIN_COPY.email.button}</Eyebrow>
      {settingUp ? (
        <Text className="font-sans text-sm text-foreground">{LOGIN_COPY.email.creatingWallet}</Text>
      ) : step === "email" ? (
        <View>
          <Text className="text-[13px] font-semibold text-foreground">{LOGIN_COPY.email.emailLabel}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            inputMode="email"
            placeholder={LOGIN_COPY.email.emailPlaceholder}
            placeholderTextColor={K.secondary}
            accessibilityLabel={LOGIN_COPY.email.emailLabel}
            style={inputStyle}
          />
        </View>
      ) : (
        <View>
          <Text className="text-[13px] font-semibold text-foreground">{LOGIN_COPY.email.codeLabel}</Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            autoComplete="one-time-code"
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={6}
            placeholder={LOGIN_COPY.email.codePlaceholder}
            placeholderTextColor={K.secondary}
            accessibilityLabel={LOGIN_COPY.email.codeLabel}
            style={inputStyle}
          />
        </View>
      )}
      {settingUp ? null : step === "email" ? (
        <Button label={LOGIN_COPY.email.sendCode} loading={busy} disabled={!/\S+@\S+\.\S+/.test(email)} onPress={onSend} />
      ) : (
        <>
          <Button label={LOGIN_COPY.email.verify} loading={busy} disabled={code.trim().length < 6} onPress={onVerify} />
          <Button
            label={LOGIN_COPY.email.back}
            variant="ghost"
            onPress={() => {
              setStep("email");
              setCode("");
              setError(null);
            }}
          />
        </>
      )}
      <Text className="font-sans text-xs text-muted">{LOGIN_COPY.email.buyNote}</Text>
      {shownError ? <ErrorLine text={shownError} /> : null}
      {shownError === LOGIN_COPY.email.walletFailed ? (
        <Button label={LOGIN_COPY.email.walletRetry} variant="ghost" onPress={retryWallet} />
      ) : null}
    </Card>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
      {text}
    </Text>
  );
}
