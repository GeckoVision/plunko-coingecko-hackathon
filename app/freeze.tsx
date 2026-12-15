import { router } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { BackButton, Button, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useUsdcFreeze } from "@/lib/data/use-usdc-freeze";
import { useT } from "@/lib/i18n/use-copy";
import { freezeReadLine, freezeRows, freezeTokenLine } from "@/shared/freeze";
import { USDC_MINT } from "@/shared/trade";

/**
 * "Who can freeze this?" (Figma 6b): the USDC mint's freeze authority, read live from the chain by
 * the phone each time this screen opens, with the time of the read. A failed read says so and
 * claims nothing.
 */
export default function FreezeScreen() {
  const freeze = useUsdcFreeze(true);
  const tr = useT();
  const F = tr.copy.freeze;
  const read = freeze.data ?? null;
  const rows = freezeRows(read, tr);
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {F.title}
          </Text>
        </View>

        <Text className="font-sans text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
          {freezeReadLine(read, tr)}
        </Text>

        {rows ? (
          <View>
            {rows.map((row) => (
              <View key={row.who} className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
                <Text className="font-sans flex-1 pr-3 text-[15px] leading-6 text-muted">{row.who}</Text>
                <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{row.answer}</Text>
              </View>
            ))}
          </View>
        ) : read && !read.ok ? (
          <Button label={F.readAgain} variant="secondary" onPress={() => void freeze.refetch()} loading={freeze.isFetching} />
        ) : null}

        <View className="gap-2 rounded-xl p-4" style={{ backgroundColor: K.infoSoft }}>
          <Text className="font-sans text-[16px] font-semibold leading-6" style={{ color: K.infoText }}>
            {F.explainerTitle}
          </Text>
          <Text className="font-sans text-[14px] leading-5" style={{ color: K.infoText }}>
            {F.explainerBody}
          </Text>
        </View>

        <Text className="font-mono text-[12px] leading-5 text-muted" selectable>
          {freezeTokenLine(USDC_MINT, read)}
        </Text>

        <Button label={F.readLessons} variant="secondary" onPress={() => router.push("/ask")} />
      </ScrollView>
    </ScreenContainer>
  );
}
