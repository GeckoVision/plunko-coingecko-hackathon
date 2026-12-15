import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";

import { Button, K } from "@/components/kobby/ui";
import { WhoDoesWhatLink } from "@/components/kobby/who-does-what";
import { track } from "@/lib/data/events";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { addHeading, addWays, type AddWay } from "@/shared/add-money";
import { goalPhraseCap, monthlyAmount, monthsLeft } from "@/shared/goals";
import { MONEY_ROUTES } from "@/shared/money";

/**
 * Add money, Figma 4a (11 Dec 2026). Sending USDC on Solana works from every country, so the
 * screen names that way and opens Receive, which shows the wallet's own address.
 */
export function AddMoneyFlow() {
  const { state } = useKobby();
  const t = useT();
  const A = t.copy.addMoney.screen;
  const progress = useGoalProgress();
  const ways = addWays({ country: state.country }, t);
  const months = monthsLeft(state.goalBy, new Date());
  const monthly = state.currency === "USD" ? monthlyAmount(state.target, progress.saved ?? 0, months) : null;
  const heading = addHeading({ monthlyUsd: monthly, goalPhrase: state.goal ? goalPhraseCap(state.goal, state.goalName) : null }, t);

  // Counted once per visit: the first way offered names the pack.
  const counted = useRef(false);
  const firstWay = ways[0].id;
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    track("add_money_open", firstWay);
  }, [firstWay]);

  return (
    <View className="gap-4">
      <Text accessibilityRole="header" className="font-display text-[28px] leading-[34px] text-foreground">
        {heading}
      </Text>
      <View className="gap-3" accessibilityLabel={A.howToAdd}>
        {ways.map((way) => (
          <WayCard key={way.id} way={way} />
        ))}
      </View>
      <Button label={A.showAddress} onPress={() => router.push(MONEY_ROUTES.receive as Href)} />
      <WhoDoesWhatLink />
    </View>
  );
}

function WayCard({ way }: { way: AddWay }) {
  return (
    <View
      accessible
      accessibilityLabel={`${way.title}. ${way.body} ${way.tag}`}
      className="rounded-xl border p-4"
      style={{ borderColor: K.accent, backgroundColor: K.accentSoft, minHeight: 56 }}
    >
      <View className="flex-row items-start gap-3">
        <Ionicons name="arrow-down-circle-outline" size={20} color={K.accent} style={{ marginTop: 2 }} />
        <View className="flex-1 gap-0.5">
          <Text className="font-sans text-[16px] font-semibold leading-6 text-foreground">{way.title}</Text>
          <Text className="font-sans text-[13px] leading-5 text-muted">{way.body}</Text>
          <Text className="font-sans text-[12px] leading-5" style={{ color: K.accentText }}>
            {way.tag}
          </Text>
        </View>
      </View>
    </View>
  );
}
