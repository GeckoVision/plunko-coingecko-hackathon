import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";

import { Button, K, Mascot } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { countryCurrency, formatIn, perDollar, rateCodeFor } from "@/shared/country";
import { formatAmount } from "@/shared/i18n/format";
import { putInUsd } from "@/shared/memory";
import { TAKE_OUT_ROUTES, goalReachedKey, goalReachedLine, goalReachedRows } from "@/shared/take-out";

/**
 * "You kept your date." (Figma 7c): shown once per goal when what is saved reaches the target. A
 * quiet reward, not a streak. Opening it marks the goal as celebrated on this phone.
 */
export default function GoalReachedScreen() {
  const { state, update } = useKobby();
  const progress = useGoalProgress();
  const t = useT();
  const words = t.copy.moneyMove.takeOut;
  const local = countryCurrency(state.country);
  const code = rateCodeFor(local);
  const rateQuery = trpc.kobby.usdcRate.useQuery({ vs: code ?? "brl" }, { enabled: code !== null, staleTime: 10 * 60_000, retry: 1 });
  const per = perDollar(local, rateQuery.data ?? null);
  const key = goalReachedKey(state);

  useEffect(() => {
    if (key !== null && state.goalReachedFor !== key) update({ goalReachedFor: key });
  }, [key, state.goalReachedFor, update]);

  const target = state.target ?? 0;
  const amountLabel = per !== null && local !== "USD" ? formatIn(target * per, local) : formatAmount(target, "USD", t.locale);
  // The goal's own name, else its kind in this language (goal-ui's goalTitle speaks English).
  const title = state.goalName || (state.goal ? t.copy.onboarding.goalLabel[state.goal] : null) || words.yourGoal;
  const saved = progress.saved ?? target;
  const rows = goalReachedRows({ savedUsd: saved, putInUsd: putInUsd(state.receipts), depositMonths: state.depositMonths, firstDepositDay: state.firstDepositDay, goalBy: state.goalBy }, t);

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="items-center rounded-2xl py-10" style={{ backgroundColor: K.infoSoft }}>
          <Mascot size={140} mood="celebrating" />
        </View>
        <Text accessibilityRole="header" className="font-display text-[30px] leading-[36px] text-foreground">
          {words.reachedTitle}
        </Text>
        <Text className="font-sans text-[16px] leading-6 text-muted">{goalReachedLine({ amountLabel, goalTitle: title, goalBy: state.goalBy }, t)}</Text>
        <View>
          {rows.map((row) => (
            <View key={row.label} className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
              <Text className="font-sans text-[15px] text-muted">{row.label}</Text>
              <Text className="font-sans text-[15px] font-semibold text-foreground">{row.value}</Text>
            </View>
          ))}
        </View>
        <View className="mt-4 gap-2">
          <Button label={words.nextGoal} onPress={() => router.replace("/goal/edit" as Href)} />
          <Button label={words.takeItOut} variant="ghost" onPress={() => router.replace(TAKE_OUT_ROUTES.takeOut as Href)} />
          <Button label={words.keepSaving} variant="ghost" onPress={() => router.replace("/" as Href)} />
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}
