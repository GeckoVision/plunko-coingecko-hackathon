import { Text, View, ScrollView } from "react-native";

import { Term } from "@/components/kobby/term";
import { BackButton, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { whoFeeLine, whoRows } from "@/shared/who-does-what";

/**
 * "Who does what?": the same rows as the card (shared/who-does-what.ts), with what Plunko does not
 * do in each piece. A partner's name is the glossary word, so a tap opens its sheet. Opens before
 * sign-in too (lib/navigation.ts), because the login screen links here.
 */
export default function WhoScreen() {
  const t = useT();
  const WHO_COPY = t.copy.who;
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/login" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {WHO_COPY.title}
          </Text>
        </View>
        <Text className="font-sans text-sm leading-5 text-muted">{WHO_COPY.lead}</Text>
        <View>
          {whoRows(t).map((row) => (
            <View key={row.who} className="gap-1 border-b py-3" style={{ borderColor: K.border }}>
              {row.term ? (
                <Term id={row.term} className="text-[16px] font-semibold leading-6 text-foreground">
                  {row.who}
                </Term>
              ) : (
                <Text className="text-[16px] font-semibold leading-6 text-foreground">{row.who}</Text>
              )}
              <Text className="font-sans text-sm leading-5 text-foreground">{row.does}</Text>
              {row.plunkoDoesnt ? <Text className="font-sans text-[13px] leading-5 text-muted">{row.plunkoDoesnt}</Text> : null}
              {row.term === null ? <Text className="font-sans text-[13px] leading-5 text-muted">{whoFeeLine(t)}</Text> : null}
            </View>
          ))}
        </View>
        <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{WHO_COPY.closing}</Text>
      </ScrollView>
    </ScreenContainer>
  );
}
