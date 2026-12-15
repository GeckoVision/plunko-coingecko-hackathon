import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

import { FONT } from "@/lib/font-names";
import { KobbyBubble } from "@/components/kobby/learn-ui";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { BackButton, Card, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import { nextLessonId } from "@/shared/lessons";
import { STRATEGIES, SIM_DISCLAIMER, type Strategy } from "@/shared/strategies";
import { TRUST_COPY } from "@/shared/trust-copy";

export default function SimulateMenu() {
  const { state } = useKobby();
  const lesson = nextLessonId(state.completedLessons);
  const dlmm = STRATEGIES.filter((s) => s.family === "DLMM");
  const damm = STRATEGIES.filter((s) => s.family === "DAMM v2");

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}>
        <BackButton fallback="/advanced" />
        <View>
          <Eyebrow>Simulations</Eyebrow>
          <Text className="mt-1 font-display text-[34px] leading-[40px] text-foreground">Try it with pretend money.</Text>
        </View>

        <KobbyBubble text="Replay real months of SOL prices with pretend money. Start with the Jar; the pool strategies are under Advanced." />

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/jar")}
          style={{ backgroundColor: K.accentSoft, borderRadius: 12, padding: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <Ionicons name="flask-outline" size={26} color={K.accentText} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: K.accentText, fontFamily: FONT.textBold, fontSize: 16 }}>The Liquidity Jar</Text>
            <Text style={{ color: K.secondary, fontFamily: FONT.text, fontSize: 13 }}>The gentle first demo. Sunny, breezy or stormy.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={K.accentText} />
        </Pressable>

        <AdvancedDisclosure title={TRUST_COPY.advancedStrategies}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/sim/compare")}
            style={{ backgroundColor: K.accent, borderRadius: 12, padding: 16, flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <Ionicons name="git-compare-outline" size={26} color={K.onAccent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: K.onAccent, fontFamily: FONT.textBold, fontSize: 16 }}>Compare all five</Text>
              <Text style={{ color: K.onAccent, fontFamily: FONT.text, fontSize: 13 }}>Same market, side by side. See how each one behaves.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={K.onAccent} />
          </Pressable>

          <Group title="Meteora DLMM" note="Price steps (bins) with three shapes" items={dlmm} />
          <Group title="Meteora DAMM v2" note="No bins. Full range or a simple min and max" items={damm} />
        </AdvancedDisclosure>

        <Pressable
          accessibilityRole="button"
          onPress={() => (lesson ? router.push(`/lesson/${lesson}`) : router.push("/ask"))}
          style={{ borderRadius: 12, borderWidth: 1, borderColor: K.border, padding: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: K.surface }}
        >
          <Ionicons name="book-outline" size={24} color={K.accent} />
          <Text style={{ flex: 1, color: K.text, fontFamily: FONT.textSemibold, fontSize: 15 }}>
            {lesson ? "Back to the course" : "Back to Ask Plunko"}
          </Text>
          <Ionicons name="chevron-forward" size={20} color={K.secondary} />
        </Pressable>

        <Text className="font-sans text-center text-xs text-muted">{SIM_DISCLAIMER}</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

function Group({ title, note, items }: { title: string; note: string; items: Strategy[] }) {
  return (
    <View style={{ gap: 10 }}>
      <View>
        <Text className="text-lg font-semibold text-foreground">{title}</Text>
        <Text className="font-sans text-sm text-muted">{note}</Text>
      </View>
      {items.map((s) => (
        <Pressable key={s.id} accessibilityRole="button" onPress={() => router.push(`/sim/${s.id}`)}>
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 16 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: K.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={s.icon} size={22} color={K.accentText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text className="text-base font-semibold text-foreground">{s.name}</Text>
              <Text className="font-sans text-sm text-muted">{s.short}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={K.secondary} />
          </Card>
        </Pressable>
      ))}
    </View>
  );
}
