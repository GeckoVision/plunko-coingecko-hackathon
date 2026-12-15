import { Text, View } from "react-native";

import { GoalPictureBadge } from "@/components/kobby/goal-ui";
import { Chip } from "@/components/kobby/learn-ui";
import { SplitBar } from "@/components/kobby/plan-ui";
import { PriceChart } from "@/components/kobby/price-chart";
import { BacktestCredits } from "@/components/kobby/trust";
import { K } from "@/components/kobby/ui";
import { DREAM_COPY, dreamPreview } from "@/shared/dream";
import { GOAL_KINDS, dayLabel, formatMoney, stampLabel, type GoalKind } from "@/shared/goals";
import { backtestCredits, partLabel } from "@/shared/plan";
import { WELCOME_EXAMPLE } from "@/shared/welcome-example";

/**
 * The dream preview (Welcome and the empty Goal tab): tap a dream and the card shows its monthly
 * step, by when, and what Plunko's suggested mix did on real past days, before any wallet. The
 * past-days figure is the bundled backtest snapshot (shared/data/welcome-backtest.json), a
 * buy-once run, scaled in a straight line to the example amount, dated and credited. The card
 * says "Example", so it is never read as the user's own numbers or a promise.
 */
export function DreamPreviewCard({ kind, onKind }: { kind: GoalKind; onKind: (kind: GoalKind) => void }) {
  const { split, result, fetchedAt } = WELCOME_EXAMPLE;
  const preview = dreamPreview(kind, new Date(), result);
  const from = dayLabel(result.start, true);
  const to = dayLabel(result.end, true);
  const scale = result.startValue > 0 ? preview.backtest.startValue / result.startValue : 1;
  const parts = split.map((p) => `${p.pct}% ${partLabel(p.id).toLowerCase()}`).join(", ");
  const start = formatMoney(preview.backtest.startValue, "USD");
  const end = formatMoney(preview.backtest.endValue, "USD");
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2" accessibilityLabel={DREAM_COPY.heading}>
        {GOAL_KINDS.map((k) => (
          <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => onKind(k.id)} />
        ))}
      </View>

      <View className="gap-3 rounded-xl border bg-surface p-4" style={{ borderColor: K.accentLine }}>
        <View className="flex-row items-center justify-between gap-3">
          <GoalPictureBadge picture={GOAL_KINDS.find((k) => k.id === kind)?.picture ?? null} size={40} />
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: K.surface2 }}>
            <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
              {DREAM_COPY.example}
            </Text>
          </View>
        </View>

        <View accessibilityLiveRegion="polite">
          <Text accessibilityRole="header" className="font-display text-[24px] leading-[30px] text-foreground">
            {preview.line}
          </Text>
          <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{preview.sub}</Text>
        </View>

        <View className="gap-1.5">
          <SplitBar split={{ parts: split, why: "" }} />
          <Text className="font-sans text-xs leading-5 text-muted">Plunko&apos;s suggestion: {parts}.</Text>
        </View>

        <View>
          <PriceChart
            height={90}
            showGrid={false}
            values={result.path.map((p) => p.value * scale)}
            label={`Example: ${start} in this mix on real past days became ${end}, ${from} to ${to}.`}
          />
          <Text className="font-sans mt-2 text-[13px] leading-5 text-foreground">
            This mix on real past days: {start} became{" "}
            <Text style={{ color: K.accentText }} className="font-semibold">
              {end}
            </Text>{" "}
            ({from} to {to}). Past days, not a promise.
          </Text>
          <View className="mt-1">
            <BacktestCredits sources={backtestCredits(result)} detail={`snapshot from ${stampLabel(fetchedAt)}`} />
          </View>
        </View>
      </View>
    </View>
  );
}
