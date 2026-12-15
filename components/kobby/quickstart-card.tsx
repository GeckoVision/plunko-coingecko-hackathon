// The Quick start card: five first steps, each ticked from what the app knows, each one tap away.
// The Goal tab shows it until every step is done or the saver hides it; Me always offers it back.
import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Button, Eyebrow, K } from "@/components/kobby/ui";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { QUICKSTART_HIDDEN, nextQuickStep, quickStartProgress, quickStartSteps, type QuickStep } from "@/shared/quickstart";

export function useQuickStart(): { steps: QuickStep[]; hidden: boolean } {
  const { state } = useKobby();
  const t = useT();
  const progress = useGoalProgress();
  const steps = quickStartSteps({
    goal: state.goal,
    profile: state.profile,
    moments: state.moments,
    receipts: state.receipts,
    firstDepositDay: state.firstDepositDay,
    completedLessons: state.completedLessons,
    savedUsd: progress.saved,
    vaultUsd: progress.vaultUsd,
  }, t);
  return { steps, hidden: state.moments.includes(QUICKSTART_HIDDEN) };
}

function StepRow({ step, next, doneLabel }: { step: QuickStep; next: boolean; doneLabel: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${step.title}. ${step.done ? doneLabel : step.hint}`}
      onPress={() => router.push(step.href as Href)}
      className="flex-row items-center gap-3 border-b py-3"
      style={{ borderColor: K.border, minHeight: 56 }}
    >
      <Ionicons name={step.done ? "checkmark-circle" : "ellipse-outline"} size={24} color={step.done ? K.accent : next ? K.accentText : K.secondary} />
      <View className="flex-1">
        <Text className="font-sans text-[15px] font-semibold leading-5" style={{ color: step.done ? K.secondary : K.text }}>
          {step.title}
        </Text>
        {!step.done ? <Text className="font-sans mt-0.5 text-[12px] leading-4 text-muted">{step.hint}</Text> : null}
      </View>
      <Text className="text-[22px]" style={{ color: K.secondary }}>
        ›
      </Text>
    </Pressable>
  );
}

/** `onHide` shows the "Hide" link (the Goal tab); without it the card has no hide link (Me). */
export function QuickStartCard({ steps, onHide }: { steps: readonly QuickStep[]; onHide?: () => void }) {
  const t = useT();
  const QUICKSTART_COPY = t.copy.home.quickstart;
  const next = nextQuickStep(steps);
  return (
    <View className="rounded-xl border p-5" style={{ backgroundColor: K.surface, borderColor: K.border }}>
      <View className="flex-row items-center justify-between">
        <Eyebrow>{QUICKSTART_COPY.title}</Eyebrow>
        <Text className="font-sans text-[12px] text-muted">{quickStartProgress(steps, t)}</Text>
      </View>
      {next ? (
        steps.map((s) => <StepRow key={s.id} step={s} next={s.id === next.id} doneLabel={QUICKSTART_COPY.stepDone} />)
      ) : (
        <Text className="font-sans mt-2 text-[14px] leading-5 text-foreground">{QUICKSTART_COPY.done}</Text>
      )}
      {onHide && next ? <Button label={QUICKSTART_COPY.hide} variant="ghost" onPress={onHide} style={{ marginTop: 8 }} /> : null}
    </View>
  );
}
