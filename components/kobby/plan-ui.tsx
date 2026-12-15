// Pieces the one-path screens (app/plan/*) share: the split bar and its shades, and the small
// header every path screen carries. Copy and rules live in shared/plan.ts.
import { Text, View } from "react-native";

import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Button, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import type { Split } from "@/shared/best-fit";
import { PART_LABEL, goalSubStepLabel, pathStepLabel, type PathStage } from "@/shared/plan";

/** The split's colours: one blue, told apart by lightness only, always next to a label. */
export const PART_SHADES = [K.accent, K.accentText, K.infoText] as const;

export function partShade(index: number): string {
  return PART_SHADES[index % PART_SHADES.length];
}

export function SplitBar({ split }: { split: Split }) {
  return (
    <View
      accessible
      accessibilityLabel={`The split: ${split.parts.map((p) => `${p.pct}% ${PART_LABEL[p.id]}`).join(", ")}`}
      className="flex-row overflow-hidden rounded-full"
      style={{ height: 14, backgroundColor: K.surface2 }}
    >
      {split.parts.map((p, i) => (
        <View key={p.id} style={{ flex: p.pct, backgroundColor: partShade(i) }} />
      ))}
    </View>
  );
}

/**
 * "Step 2 of 3 · Plan": where the user is on the path, counted from PATH_STAGES. The Goal step spans
 * three quickstart screens, so it also says which one: "Step 1 of 3 · Goal · 2 of 3".
 */
export function PathStep({ stage, screen }: { stage: PathStage; screen?: 1 | 2 | 3 }) {
  const t = useT();
  return (
    <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
      {stage === "Goal" && screen !== undefined ? goalSubStepLabel(screen, t) : pathStepLabel(stage, t)}
    </Text>
  );
}

/**
 * A failure or refusal in plain words, announced politely to a screen reader. The raw message
 * (from the server, the network or the wallet) stays behind "Details"; a retry is offered when
 * the screen can try again.
 */
export function ErrorNote({ line, detail, onRetry, tone = "error" }: { line: string; detail?: string | null; onRetry?: () => void; tone?: "error" | "watch" }) {
  const t = useT();
  return (
    <View className="gap-2">
      <Text accessibilityLiveRegion="polite" className="font-sans text-sm leading-6" style={{ color: tone === "error" ? K.destructive : K.watch }}>
        {line}
      </Text>
      {detail && detail !== line ? (
        <AdvancedDisclosure title={t.copy.onboarding.details}>
          <Text className="font-sans text-[12px] leading-5 text-muted" selectable>
            {detail}
          </Text>
        </AdvancedDisclosure>
      ) : null}
      {onRetry ? <Button label={t.copy.review.walletRow.tryAgain} variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}
