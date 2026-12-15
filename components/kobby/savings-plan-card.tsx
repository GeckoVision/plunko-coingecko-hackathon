// Me's first card: the savings plan in one place (11 Dec 2026, replacing the old pools total). The goal,
// the wallet that signs, the plan and its rate, the next deposit and the date, with two ways on:
// change the plan, or open the goal. Pool positions stay under Learn -> Advanced.
import { router, type Href } from "expo-router";
import { Text, View } from "react-native";

import { Button, Eyebrow, K } from "@/components/kobby/ui";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { daysLeftLine, nextDepositLine, planRowLine } from "@/shared/goal-home";
import { goalPhraseCap, monthlyAmount, monthsLeft } from "@/shared/goals";
import { formatAmount } from "@/shared/i18n/format";
import { PLAN_ROUTES } from "@/shared/plan";
import { chosenProfile, profileRatePct } from "@/shared/profiles";
import { monthKey } from "@/shared/track-copy";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
      <Text className="font-sans text-[14px] leading-5 text-muted">{label}</Text>
      <Text className="font-sans flex-shrink pl-3 text-right text-[14px] font-semibold leading-5 text-foreground">{value}</Text>
    </View>
  );
}

export function SavingsPlanCard() {
  const { state } = useKobby();
  const t = useT();
  const SAVINGS_PLAN_COPY = t.copy.home.savingsPlan;
  const GOAL = t.copy.home.goal;
  const wallet = useWallet();
  const progress = useGoalProgress();
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1, enabled: state.goal !== null });
  const now = new Date();

  if (!state.goal) {
    return (
      <View className="gap-3 rounded-xl border p-5" style={{ backgroundColor: K.surface, borderColor: K.border }}>
        <Eyebrow>{SAVINGS_PLAN_COPY.eyebrow}</Eyebrow>
        <Text className="font-sans text-sm leading-6 text-foreground">{SAVINGS_PLAN_COPY.none}</Text>
        <Button label={SAVINGS_PLAN_COPY.start} onPress={() => router.push("/goal/edit")} />
      </View>
    );
  }

  const months = monthsLeft(state.goalBy, now);
  const dollars = state.currency === "USD";
  const profile = chosenProfile(state.profile, months);
  const ratePct = profileRatePct(profile.id, rates.isError ? null : rates.data);
  const saved = progress.saved;
  const monthly = dollars ? monthlyAmount(state.target, saved ?? 0, months) : null;
  const days = daysLeftLine(state.goalBy, now, t);
  const next = nextDepositLine({ monthlyUsd: monthly, monthKept: state.depositMonths.includes(monthKey(now)), now }, t);
  const address = wallet.connected ? wallet.address : null;

  return (
    <View className="gap-3">
      <View className="rounded-xl border p-5" style={{ backgroundColor: K.surface, borderColor: K.border }}>
        <View className="flex-row items-center justify-between">
          <Eyebrow>{SAVINGS_PLAN_COPY.eyebrow}</Eyebrow>
          {address ? <Text className="font-mono text-[11px] text-muted">{shortWallet(address)}</Text> : null}
        </View>
        <Text accessibilityRole="header" className="font-display mt-2 text-[22px] leading-[28px] text-foreground">
          {goalPhraseCap(state.goal, state.goalName, t.copy.goalPhrase)}
        </Text>
        {dollars && state.target !== null && state.target > 0 ? (
          <Text className="font-sans mt-1 text-[14px] leading-5 text-muted">
            {saved !== null ? GOAL.savedOf(formatAmount(saved, "USD", t.locale), formatAmount(state.target, "USD", t.locale)) : `${progress.label} · ${progress.detail}`}
          </Text>
        ) : null}
        <View className="mt-2">
          <Row label={GOAL.plan} value={planRowLine(profile.id, ratePct, t)} />
          {next ? <Row label={GOAL.nextDeposit} value={next} /> : null}
          {days ? <Row label={GOAL.daysLeft} value={days} /> : null}
        </View>
        {ratePct !== null ? <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">{t.copy.plan.profiles.footer}</Text> : null}
      </View>
      <Button label={SAVINGS_PLAN_COPY.change} variant="secondary" icon="options-outline" onPress={() => router.push(PLAN_ROUTES.plan as Href)} />
      <Button label={SAVINGS_PLAN_COPY.goal} variant="ghost" onPress={() => router.navigate("/" as Href)} />
    </View>
  );
}
