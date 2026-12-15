import { ScrollView, Text, View } from "react-native";

import { BackButton, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { glossaryRows } from "@/shared/glossary";

/** "Words you'll see": every plain word Plunko uses, A to Z, with its real name and meaning. */
export default function WordsScreen() {
  const tr = useT();
  const G = tr.copy.glossary;
  const rows = glossaryRows(tr);
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/ask" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {G.title}
          </Text>
        </View>
        <Text className="font-sans text-sm leading-5 text-muted">{G.lead}</Text>
        <View>
          {rows.map((t) => (
            <View key={t.id} accessibilityRole="summary" className="border-b py-3" style={{ borderColor: K.border }}>
              <Text className="text-[16px] font-semibold leading-6 text-foreground">
                {t.title}
              </Text>
              {t.realName ? <Text className="font-sans text-xs leading-5 text-muted">{t.realName}</Text> : null}
              <Text className="font-sans mt-1 text-sm leading-5 text-foreground">{t.sentence}</Text>
              <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{t.why}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}
