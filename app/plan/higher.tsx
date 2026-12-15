import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { DataCredits } from "@/components/kobby/trust";
import { BackButton, Button, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { planDetail } from "@/shared/events";
import { monthsLeft, stampLabel } from "@/shared/goals";
import { goalDateLine, lentOutLine, profileParam } from "@/shared/higher-yield";
import { PLAN_ROUTES } from "@/shared/plan";
import { PROFILE_IDS, type ProfileId } from "@/shared/profiles";

/**
 * Figma 3b: a profile with a higher-yield part cannot be chosen without this screen. The live
 * lent-out share from Kamino, the goal's months (a "Short goal" pill under six), one required tick,
 * and the safe choice as the main button. The tick travels to Sign, which still holds the deposit
 * until it is ticked.
 */
export default function HigherWarningScreen() {
  const { state, update } = useKobby();
  const t = useT();
  const HIGHER_WARNING_COPY = t.copy.higher;
  const params = useLocalSearchParams<{ profile?: string }>();
  const picked = profileParam(params.profile, PROFILE_IDS) ?? "balanced";
  const instant = trpc.kobby.vaultInstant.useQuery({ part: "higher" }, { staleTime: 60_000, retry: 1 });
  const reading = instant.data?.ok ? { instantUsd: instant.data.instantUsd, tvlUsd: instant.data.tvlUsd } : null;
  const date = goalDateLine(monthsLeft(state.goalBy, new Date()), t);
  const [ticked, setTicked] = useState(false);

  const choose = (profile: ProfileId, ack: boolean) => {
    update({ profile });
    const detail = planDetail(profile);
    if (detail) track("plan_changed", detail);
    router.replace((ack ? `${PLAN_ROUTES.sign}?ack=1` : PLAN_ROUTES.sign) as Href);
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback={PLAN_ROUTES.plan as Href} />
        <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
          {HIGHER_WARNING_COPY.title}
        </Text>

        <View className="gap-2 rounded-xl border p-4" style={{ borderColor: K.watch, backgroundColor: K.watchSoft }}>
          <Text className="font-display text-[20px] leading-[26px]" style={{ color: K.watch }}>
            {HIGHER_WARNING_COPY.heading}
          </Text>
          <Text className="font-sans text-[14px] leading-6 text-foreground" accessibilityLiveRegion="polite">
            {lentOutLine(reading, t)}
          </Text>
          <DataCredits sources={["kamino"]} detail={instant.data?.ok ? HIGHER_WARNING_COPY.read(stampLabel(instant.data.readAt, t.copy.dates)) : null} />
        </View>

        {date ? (
          <View className="flex-row items-center justify-between gap-3">
            <Text className="font-sans flex-1 text-[15px] font-semibold leading-6 text-foreground">{date.line}</Text>
            {date.short ? (
              <View className="rounded-full px-3 py-1" style={{ backgroundColor: K.watchSoft }}>
                <Text className="font-sans text-[12px] font-semibold" style={{ color: K.watch }}>
                  {HIGHER_WARNING_COPY.shortGoal}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: ticked }}
          accessibilityLabel={HIGHER_WARNING_COPY.tick}
          onPress={() => setTicked((now) => !now)}
          className="flex-row items-center gap-3"
          style={{ minHeight: 44 }}
        >
          <Ionicons name={ticked ? "checkbox" : "square-outline"} size={24} color={ticked ? K.accentText : K.text} />
          <Text className="font-sans flex-1 text-[14px] leading-5 text-foreground">{HIGHER_WARNING_COPY.tick}</Text>
        </Pressable>

        <View className="gap-3">
          <Button label={HIGHER_WARNING_COPY.keep} onPress={() => choose("conservative", false)} />
          <Button label={`${HIGHER_WARNING_COPY.anyway}: ${t.copy.plan.profiles.names[picked]}`} variant="secondary" disabled={!ticked} onPress={() => choose(picked, true)} />
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}
