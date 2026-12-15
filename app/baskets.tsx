import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { useMemo } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { DataCredits, TrustBadge } from "@/components/kobby/trust";
import { RealUsdcCheck } from "@/components/kobby/real-usdc";
import { ThisWeek } from "@/components/kobby/this-week";
import { UsdcToday } from "@/components/kobby/usdc-today";
import { BackButton, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { readRegionHints } from "@/lib/device-region";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { useT } from "@/lib/i18n/use-copy";
import { basketFor, basketRateLine, basketScreenWords, visibleBaskets } from "@/shared/baskets";
import { stampLabel } from "@/shared/goals";
import { basketHref } from "@/shared/plan";

/**
 * The Baskets screen (founder, 9 Dec 2026 evening; out of the tab bar 11 Dec 2026, opened from Simulate): where the money can go and how the places differ,
 * one row each: its name, about how much it has paid a year, how fast it comes out, a small icon.
 * A tap opens the basket's page. Rates are Kamino's own, read now and dated.
 */
export default function BasketsScreen() {
  const { state } = useKobby();
  const tr = useT();
  const W = basketScreenWords(tr);
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const ids = useMemo(() => visibleBaskets(state.currency, readRegionHints()), [state.currency]);
  const read = rates.isError ? null : rates.data;
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }}>
        <BackButton fallback={"/simulate" as Href} />
        <View>
          <Eyebrow>{W.eyebrow}</Eyebrow>
          <Text accessibilityRole="header" className="mt-1 font-display text-[30px] leading-[36px] text-foreground">
            {W.title}
          </Text>
        </View>
        {ids.map((id) => {
          const basket = basketFor(id, tr);
          const rate = basketRateLine(id, read, tr);
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={W.rowA11y(basket.name, rate, basket.out)}
              onPress={() => router.push(basketHref(id) as Href)}
              className="flex-row items-center gap-3 rounded-xl border border-border bg-surface p-4"
              style={{ minHeight: 64 }}
            >
              <View className="items-center justify-center rounded-full" style={{ width: 40, height: 40, backgroundColor: K.accentSoft }}>
                <Ionicons name={basket.icon} size={20} color={K.accentText} />
              </View>
              <View className="flex-1">
                <Text className="text-[16px] font-semibold text-foreground">{basket.name}</Text>
                <Text className="font-sans text-[13px] leading-5 text-foreground">{rate}</Text>
                <Text className="font-sans text-[12px] leading-5 text-muted">{basket.out}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={K.secondary} />
            </Pressable>
          );
        })}
        <Text className="font-sans text-[12px] font-semibold leading-5 text-foreground">{tr.copy.plan.profiles.footer}</Text>
        <DataCredits sources={["kamino"]} detail={read && read.ok ? W.ratesRead(stampLabel(read.readAt, tr.copy.dates)) : null} />
        <UsdcToday />
        <RealUsdcCheck />
        <ThisWeek />
        <TrustBadge />
      </ScrollView>
    </ScreenContainer>
  );
}
