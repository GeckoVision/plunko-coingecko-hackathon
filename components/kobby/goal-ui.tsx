import { Ionicons } from "@expo/vector-icons";
import { Linking, Modal, Pressable, Text, View } from "react-native";

import { Button, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import type { KobbyState } from "@/lib/state/kobby-state";
import { GOAL_UI_COPY } from "@/shared/goal-home";
import { goalKindLabel, stampLabel, type Currency, type GoalPicture, type OptionSource } from "@/shared/goals";
import type { Tr } from "@/shared/i18n/catalog";
import { formatAmount } from "@/shared/i18n/format";

type IconName = keyof typeof Ionicons.glyphMap;

export const PICTURE_ICON: Record<GoalPicture, IconName> = {
  plane: "airplane",
  phone: "phone-portrait",
  home: "home",
  study: "school",
  gift: "gift",
  bike: "bicycle",
  heart: "heart",
  music: "musical-notes",
  shield: "shield-checkmark",
};

export { PICTURE_LABEL } from "@/shared/goal-home";

/** The goal's own name, else its kind ("A trip"), else "Your goal". */
export function goalTitle(state: Pick<KobbyState, "goal" | "goalName">, t?: Tr): string {
  if (state.goalName) return state.goalName;
  if (t) return state.goal ? t.copy.onboarding.goalLabel[state.goal] : t.copy.home.goalUi.yourGoal;
  return goalKindLabel(state.goal) ?? GOAL_UI_COPY.yourGoal;
}

export function GoalPictureBadge({ picture, size = 48 }: { picture: GoalPicture | null; size?: number }) {
  const t = useT();
  const UI = t.copy.home.goalUi;
  return (
    <View
      accessible
      accessibilityLabel={picture ? UI.pictureA11y(UI.pictures[picture]) : UI.noPicture}
      style={{
        width: size,
        height: size,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: K.accentSoft,
        borderWidth: 1,
        borderColor: K.accentLine,
      }}
    >
      <Ionicons name={picture ? PICTURE_ICON[picture] : "flag-outline"} size={size * 0.5} color={K.accentText} />
    </View>
  );
}

/** Counted savings against the target, in the goal's own currency. */
export function GoalBar({
  saved,
  target,
  currency,
  onAccent = false,
}: {
  saved: number;
  target: number | null;
  currency: Currency;
  onAccent?: boolean;
}) {
  const t = useT();
  const UI = t.copy.home.goalUi;
  const pct = target ? Math.min(100, Math.round((saved / target) * 100)) : null;
  const track = onAccent ? "rgba(0,0,0,0.2)" : K.surface2;
  const fill = onAccent ? K.onAccent : K.accent;
  return (
    <View>
      <Text className="text-[22px] font-semibold" style={{ color: onAccent ? K.onAccent : K.text }}>
        {formatAmount(saved, currency, t.locale)}
        <Text className="font-sans text-sm font-normal" style={{ color: onAccent ? K.onAccent : K.secondary }}>
          {target ? ` ${UI.of(formatAmount(target, currency, t.locale))}` : ` · ${UI.addAmountHint}`}
        </Text>
      </Text>
      {pct !== null ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={UI.barA11y}
          accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct}%` }}
          style={{ height: 8, borderRadius: 99, backgroundColor: track, marginTop: 12 }}
        >
          <View style={{ width: `${pct}%`, height: 8, borderRadius: 99, backgroundColor: fill }} />
        </View>
      ) : null}
    </View>
  );
}

/** "Data provided by Kamino · read 6 Dec 2026, 07:52 UTC". Opens the source on tap (44 px tall). */
export function SourceLink({ source }: { source: OptionSource }) {
  const t = useT();
  const UI = t.copy.home.goalUi;
  const at = stampLabel(source.at, t.copy.dates);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={UI.sourceA11y(source.label, at)}
      onPress={() => void Linking.openURL(source.url)}
      style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name="information-circle-outline" size={14} color={K.secondary} />
      <Text className="font-sans flex-1 text-[12px] leading-4 text-muted">
        <Text className="font-semibold text-primary">{source.label}</Text> · {UI.read(at)}
      </Text>
    </Pressable>
  );
}

/** One question and its one-line answer, the same three on every option. */
export function Answer({ q, a }: { q: string; a: string }) {
  return (
    <View className="mt-3">
      <Text className="text-[13px] font-semibold text-foreground">{q}</Text>
      <Text className="font-sans mt-0.5 text-[13px] leading-5 text-muted">{a}</Text>
    </View>
  );
}

/** A plain label for the rates' freshness: never hides that a number is a snapshot. */
export function RatesModeNote({ mode, note, at }: { mode: "live" | "mixed" | "snapshot"; note: string | null; at: string }) {
  const t = useT();
  const UI = t.copy.home.goalUi;
  const stamp = stampLabel(at, t.copy.dates);
  const text = note ?? (mode === "live" ? UI.liveRead(stamp) : UI.snapshot(stamp));
  return (
    <View className="flex-row items-center gap-2 rounded-xl px-3 py-2.5" style={{ backgroundColor: K.infoSoft }}>
      <Ionicons name="time-outline" size={14} color={K.infoText} />
      <Text className="font-sans flex-1 text-[12px] leading-4" style={{ color: K.infoText }} accessibilityLiveRegion="polite">
        {text}
      </Text>
    </View>
  );
}

/** Pretend money only: fills the goal bar, moves nothing real. Amounts in the goal's currency. */
export function AddPretendSheet({
  visible,
  currency,
  onAdd,
  onClose,
}: {
  visible: boolean;
  currency: Currency;
  onAdd: (amount: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const UI = t.copy.home.goalUi;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: K.scrim }}>
        <View style={{ backgroundColor: K.bg, padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 12 }}>
          <Text className="font-display text-2xl text-foreground">{UI.pretendTitle}</Text>
          <Text className="font-sans text-sm text-muted">{UI.pretendBody}</Text>
          {[10, 25, 100].map((n) => (
            <Button
              key={n}
              label={UI.pretendAdd(formatAmount(n, currency, t.locale))}
              variant="secondary"
              onPress={() => {
                onAdd(n);
                onClose();
              }}
            />
          ))}
          <Button label={UI.close} variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
