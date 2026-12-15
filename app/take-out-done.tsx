import { router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { BackButton, Button, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { afterTakeOutOptions, backInWalletLine, type AfterTakeOutId } from "@/shared/take-out";

const NEXT: Record<AfterTakeOutId, Href> = { keep: "/", send: "/money/send", goal: "/goal/edit" };

/** "It's in your wallet" (Figma 7b): what came back, and three ways on. No cash-out route until one is wired. */
export default function TakeOutDoneScreen() {
  const params = useLocalSearchParams<{ usd?: string }>();
  const usd = params.usd !== undefined && Number.isFinite(Number(params.usd)) ? Number(params.usd) : null;
  const [choice, setChoice] = useState<AfterTakeOutId>("keep");
  const t = useT();
  const words = t.copy.moneyMove.takeOut;

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {words.doneTitle}
          </Text>
        </View>
        <Text className="font-display text-[22px] leading-[30px]" style={{ color: K.accentText }} accessibilityLiveRegion="polite">
          {backInWalletLine(usd, t)}
        </Text>
        <View className="gap-3" accessibilityRole="radiogroup">
          {afterTakeOutOptions(t).map((o) => {
            const selected = choice === o.id;
            return (
              <Pressable
                key={o.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setChoice(o.id)}
                className="flex-row gap-3 rounded-xl border p-4"
                style={{ backgroundColor: selected ? K.infoSoft : K.surface, borderColor: selected ? K.accent : K.border, borderWidth: selected ? 2 : 1 }}
              >
                <View className="mt-1 h-5 w-5 items-center justify-center rounded-full border-2" style={{ borderColor: selected ? K.accent : K.dim }}>
                  {selected ? <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: K.accent }} /> : null}
                </View>
                <View className="flex-1">
                  <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{o.title}</Text>
                  <Text className="font-sans text-[13px] leading-5 text-muted">{o.line}</Text>
                  {o.tag ? <Text className="font-sans mt-1 text-[12px] font-semibold" style={{ color: K.accentText }}>{o.tag}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Button label={words.continue} onPress={() => router.replace(NEXT[choice])} />
      </ScrollView>
    </ScreenContainer>
  );
}
