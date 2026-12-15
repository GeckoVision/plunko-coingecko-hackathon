import { Ionicons } from "@expo/vector-icons";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { FONT } from "@/lib/font-names";
import { K, Mascot } from "@/components/kobby/ui";
import { useCopy, useT } from "@/lib/i18n/use-copy";
import { formatMoney } from "@/shared/i18n/format";

export function DemoPill({ label: given }: { label?: string }) {
  const fallback = useCopy().ui.demoPill;
  const label = given ?? fallback;
  return (
    <View
      accessibilityLabel={label}
      className="flex-row items-center gap-1.5 self-start rounded-full bg-accentSoft px-3 py-1.5"
      style={{ backgroundColor: K.watchSoft }}
    >
      <Ionicons name="flask-outline" size={12} color={K.watch} />
      <Text className="text-[11px] font-semibold" style={{ color: K.watch }}>
        {label}
      </Text>
    </View>
  );
}

export function SnapshotPill({ readAt }: { readAt: string }) {
  const snapshot = useCopy().ui.snapshot;
  return (
    <View className="flex-row items-center gap-1.5 self-start rounded-full px-3 py-1.5" style={{ backgroundColor: K.infoSoft }}>
      <Ionicons name="time-outline" size={12} color={K.infoText} />
      <Text className="text-[11px] font-semibold" style={{ color: K.infoText }}>
        {snapshot(readAt)}
      </Text>
    </View>
  );
}

export function CantTell({ why }: { why?: string }) {
  const cantTell = useCopy().ui.cantTell;
  return (
    <View>
      <Text className="text-[17px] font-semibold text-muted">{cantTell}</Text>
      {why ? <Text className="font-sans mt-0.5 text-[12px] leading-4 text-muted">{why}</Text> : null}
    </View>
  );
}

export function KobbyBubble({ text, mood = "idle" }: { text: string; mood?: "idle" | "celebrating" }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    y.value = withTiming(-4, { duration: 1400 }, () => {
      y.value = withTiming(0, { duration: 1400 });
    });
  }, [reduced, y]);
  const bob = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    // A chat message from Plunko: avatar on the left, bubble sized to its text.
    <View className="flex-row items-end gap-2" style={{ maxWidth: "92%" }}>
      <Animated.View style={bob}>
        <Mascot size={mood === "celebrating" ? 56 : 44} mood={mood} />
      </Animated.View>
      <View
        className="flex-shrink rounded-2xl border border-border bg-surface px-4 py-3"
        style={{ borderBottomLeftRadius: 4 }}
        accessibilityRole="text"
      >
        <Text className="font-sans text-[16px] leading-6 text-foreground">{text}</Text>
      </View>
    </View>
  );
}

export function ProgressRing({ done, total }: { done: number; total: number }) {
  const A = useCopy().ask;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={A.progressA11y(done, total)}
      accessibilityValue={{ min: 0, max: total, now: done }}
      className="items-center justify-center rounded-full border-4"
      style={{
        width: 64,
        height: 64,
        borderColor: done === 0 ? K.border : K.accent,
        backgroundColor: K.surface,
      }}
    >
      <Text className="font-display text-[20px] leading-6 text-foreground">{done}</Text>
      <Text className="font-sans text-[12px] text-muted">{A.progressOf(total)}</Text>
    </View>
  );
}

export function LiquidityJarView({
  fill,
  fees,
  height = 200,
}: {
  fill: number;
  fees: number;
  height?: number;
}) {
  const reduced = useReducedMotion();
  const t = useT();
  const tips = t.locale === "en" ? `$${fees.toFixed(2)}` : formatMoney(fees, "USD", t.locale, { decimals: 2 });
  const level = useSharedValue(fill);
  useEffect(() => {
    level.value = reduced ? withTiming(fill, { duration: 0 }) : withSpring(Math.min(fill, 0.92), { damping: 22, stiffness: 120, overshootClamping: true });
  }, [fill, reduced, level]);
  const style = useAnimatedStyle(() => ({ height: `${level.value * 100}%` }));
  return (
    <View
      accessible
      accessibilityLabel={t.copy.ui.jarA11y(String(Math.round(fill * 100)), tips)}
      className="items-center"
    >
      <View
        style={{
          width: 150,
          height,
          borderRadius: 12,
          borderWidth: 3,
          borderColor: K.accent,
          backgroundColor: K.surface,
          overflow: "hidden",
          justifyContent: "flex-end",
        }}
      >
        <Animated.View style={[{ backgroundColor: K.accentBright, width: "100%" }, style]} />
      </View>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 16,
        borderRadius: 99,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: selected ? K.accent : K.border,
        backgroundColor: selected ? K.accent : K.surface,
      }}
    >
      <Text style={{ color: selected ? K.onAccent : K.text, fontFamily: FONT.textSemibold, fontSize: 14 }}>
        {label}
      </Text>
    </Pressable>
  );
}
