import { ScrollView, Text, View } from "react-native";

import { LegalLinks } from "@/components/kobby/legal-links";
import { LanguageSwitch } from "@/components/kobby/language-switch";
import { LoginOptions } from "@/components/kobby/login-options";
import { WhoDoesWhatLink } from "@/components/kobby/who-does-what";
import { Disclosure, Mascot, Wordmark } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useCopy } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { loginHeadline } from "@/shared/login-copy";

/**
 * The first screen for everyone. Nothing else opens without a session (app/_layout.tsx
 * SessionGate); once a sign-in lands here, the gate moves on to onboarding or Today.
 * Order (UX review, 11 Dec 2026; Android wallet up front, 12 Dec 2026): the value line, Google, on
 * Android the Seeker wallet, then email and "Look around first"; on iOS and web the wallet apps stay
 * closed under "More ways to sign in". Which options show is platform-specific:
 * components/kobby/login-options(.native).tsx and shared/login-order.ts.
 */
export default function LoginScreen() {
  const { state } = useKobby();
  // The words in the screen's language (the switch below the wordmark changes it).
  const LOGIN_COPY = useCopy().login;
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20, flexGrow: 1 }}>
        <Wordmark />
        <LanguageSwitch />
        <View className="items-center gap-4" style={{ marginTop: 24 }}>
          <Mascot size={120} />
          <Text
            accessibilityRole="header"
            className="font-display text-center text-[26px] text-foreground"
            style={{ letterSpacing: -0.5 }}
          >
            {loginHeadline(state.goalName, LOGIN_COPY)}
          </Text>
          <Text className="font-sans text-center text-[15px] leading-6 text-foreground">{LOGIN_COPY.lead}</Text>
        </View>
        <LoginOptions />
        <View style={{ flex: 1 }} />
        <Disclosure>{LOGIN_COPY.disclosure}</Disclosure>
        <WhoDoesWhatLink />
        <LegalLinks />
      </ScrollView>
    </ScreenContainer>
  );
}
