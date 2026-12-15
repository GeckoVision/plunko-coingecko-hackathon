import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { PICTURE_ICON } from "@/components/kobby/goal-ui";
import { Chip } from "@/components/kobby/learn-ui";
import { TrustBadge } from "@/components/kobby/trust";
import { BackButton, Button, Eyebrow, K, goBack } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { Ionicons } from "@expo/vector-icons";
import { FONT } from "@/lib/font-names";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { DREAM_PRESETS, dreamLine, interestLine, splitRate90dPct } from "@/shared/dream";
import { cleanGoalName, goalNamedLine } from "@/shared/onboarding";
import { planLead } from "@/shared/plan";
import {
  CURRENCIES,
  GOAL_KINDS,
  GOAL_PICTURES,
  addMonths,
  monthLabel,
  monthlyAmount,
  monthsLeft,
  type Currency,
  type GoalKind,
  type GoalPicture,
} from "@/shared/goals";

const MONTH_CHOICES = [6, 12, 18, 24];

function parseAmount(text: string): number | null {
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000_000) : null;
}

export default function GoalEditScreen() {
  const { state, update } = useKobby();
  const t = useT();
  const W = t.copy.goalEdit;
  const COPY = t.copy.onboarding;
  const now = new Date();
  // A dream tapped on the empty Goal tab arrives as ?dream=trip and fills the example the preview
  // showed. It only applies while there is no goal: an existing goal is never overwritten.
  const params = useLocalSearchParams<{ dream?: string }>();
  const dream = state.goal === null ? (GOAL_KINDS.find((k) => k.id === params.dream) ?? null) : null;
  const preset = dream ? DREAM_PRESETS[dream.id] : null;
  const [kind, setKind] = useState<GoalKind | null>(state.goal ?? dream?.id ?? null);
  const [name, setName] = useState(state.goalName ?? "");
  const [picture, setPicture] = useState<GoalPicture | null>(state.goalPicture ?? dream?.picture ?? null);
  const [amountText, setAmountText] = useState(state.target ? String(state.target) : preset ? String(preset.target) : "");
  const [currency, setCurrency] = useState<Currency>(state.currency);
  const [goalBy, setGoalBy] = useState<string | null>(state.goalBy ?? (preset ? addMonths(now, preset.months) : null));

  const target = parseAmount(amountText);
  const months = monthsLeft(goalBy, now);
  const monthly = monthlyAmount(target, state.pretendSaved, months);
  const choices = MONTH_CHOICES.map((n) => ({ n, month: addMonths(now, n) }));
  const keepsOwnDate = goalBy !== null && !choices.some((c) => c.month === goalBy);
  // What the last 90 days' rate of this goal's profile (the user's own, or Plunko's suggestion) would
  // have added. Kamino's own rate, read now; when it cannot be read the line is left out.
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { enabled: currency === "USD", staleTime: 10 * 60_000, retry: 1 });
  const plan = planLead({ currency, months }, state.profile);
  const interest = interestLine({
    currency,
    monthly,
    months,
    ratePct: splitRate90dPct(plan.split, rates.isError ? null : rates.data),
    readAt: rates.data?.ok ? rates.data.readAt : null,
  }, t);
  const named = goalNamedLine(name, goalBy !== null, COPY.named);

  const pickKind = (k: GoalKind) => {
    setKind(k);
    // A picture follows the kind until the user picks one themselves.
    if (!picture || GOAL_KINDS.some((g) => g.picture === picture)) {
      setPicture(GOAL_KINDS.find((g) => g.id === k)?.picture ?? null);
    }
  };

  const save = () => {
    update({
      goal: kind,
      goalName: cleanGoalName(name),
      goalPicture: picture,
      target,
      currency,
      goalBy,
    });
    track("goal_set", cleanGoalName(name) ? "named" : "unnamed");
    goBack("/");
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 20 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{W.eyebrow}</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">{W.title}</Text>
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{W.what}</Text>
          <View className="flex-row flex-wrap gap-2">
            {GOAL_KINDS.map((k) => (
              <Chip key={k.id} label={COPY.goalLabel[k.id]} selected={kind === k.id} onPress={() => pickKind(k.id)} />
            ))}
          </View>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder={COPY.nameHint[kind ?? "own"]}
            placeholderTextColor={K.secondary}
            accessibilityLabel={W.nameA11y}
            style={{
              minHeight: 48,
              borderWidth: 1,
              borderColor: K.border,
              borderRadius: 8,
              paddingHorizontal: 14,
              color: K.text,
              backgroundColor: K.surface,
              fontFamily: FONT.text,
              fontSize: 16,
              marginTop: 4,
            }}
          />
          {named ? (
            <Text className="font-sans text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
              {named}
            </Text>
          ) : null}
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{W.picture}</Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={W.pictureA11y}>
            {GOAL_PICTURES.map((p) => {
              const selected = picture === p;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="radio"
                  accessibilityLabel={W.pictureLabel[p]}
                  accessibilityState={{ selected, checked: selected }}
                  onPress={() => setPicture(p)}
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 12,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? K.accent : K.border,
                    backgroundColor: selected ? K.accentSoft : K.surface,
                  }}
                >
                  <Ionicons name={PICTURE_ICON[p]} size={26} color={selected ? K.accentText : K.secondary} />
                </Pressable>
              );
            })}
          </View>
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{W.howMuch}</Text>
          <View className="flex-row flex-wrap gap-2">
            {CURRENCIES.map((c) => (
              <Chip key={c.id} label={`${c.symbol} ${W.currency[c.id]}`} selected={currency === c.id} onPress={() => setCurrency(c.id)} />
            ))}
          </View>
          <TextInput
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder={W.amountHint}
            placeholderTextColor={K.secondary}
            accessibilityLabel={W.amountA11y(W.currency[currency])}
            style={{
              minHeight: 48,
              borderWidth: 1,
              borderColor: K.border,
              borderRadius: 8,
              paddingHorizontal: 14,
              color: K.text,
              backgroundColor: K.surface,
              fontFamily: FONT.textSemibold,
              fontSize: 18,
            }}
          />
          <Text className="font-sans text-xs leading-5 text-muted">
            {W.currencyNote}
          </Text>
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{W.byWhen}</Text>
          <View className="flex-row flex-wrap gap-2">
            {keepsOwnDate ? <Chip label={monthLabel(goalBy, t.copy.dates)} selected onPress={() => {}} /> : null}
            {choices.map((c) => (
              <Chip key={c.n} label={monthLabel(c.month, t.copy.dates)} selected={goalBy === c.month} onPress={() => setGoalBy(c.month)} />
            ))}
            <Chip label={W.notSure} selected={goalBy === null} onPress={() => setGoalBy(null)} />
          </View>
        </View>


        <View className="rounded-xl border border-border bg-surface p-4" accessibilityLiveRegion="polite">
          <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">
            {monthly !== null && goalBy !== null
              ? dreamLine({ kind, name, monthly, currency, goalBy }, t)
              : target === null
                ? COPY.dream.needAmount
                : COPY.dream.needMonth}
          </Text>
          <Text className="font-sans mt-1 text-xs leading-5 text-muted">{COPY.dream.contributionsOnlyWhy}</Text>
          {interest ? <Text className="font-sans mt-1 text-xs leading-5 text-muted">{interest}</Text> : null}
        </View>

        <Button label={W.save} onPress={save} disabled={kind === null} />
        <TrustBadge />
      </ScrollView>
    </ScreenContainer>
  );
}
