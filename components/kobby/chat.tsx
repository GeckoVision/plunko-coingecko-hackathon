import { useEffect, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { K, Mascot } from "@/components/kobby/ui";
import { FONT } from "@/lib/font-names";
import { useCopy } from "@/lib/i18n/use-copy";

const AVATAR = 36;

/** A left-aligned message from Plunko. The avatar shows on the first message of a group. */
export function KobbyMessage({ children, showAvatar = true }: { children: ReactNode; showAvatar?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(220)}
      // Animated.View takes no className, so layout is inline.
      style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, maxWidth: "88%" }}
    >
      <View style={{ width: AVATAR }}>{showAvatar ? <Mascot size={AVATAR} /> : null}</View>
      <View
        accessibilityRole="text"
        className="flex-shrink rounded-2xl border border-border bg-surface px-4 py-3"
        style={{ borderBottomLeftRadius: showAvatar ? 4 : 16 }}
      >
        {typeof children === "string" ? (
          <Text className="font-sans text-[16px] leading-6 text-foreground">{children}</Text>
        ) : (
          children
        )}
      </View>
    </Animated.View>
  );
}

/** The user's chosen answer, right-aligned. */
export function UserBubble({ text }: { text: string }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(180)} style={{ alignSelf: "flex-end", maxWidth: "80%" }}>
      <View
        accessibilityLabel={`You: ${text}`}
        className="rounded-2xl bg-accent px-4 py-3"
        style={{ borderBottomRightRadius: 4 }}
      >
        <Text style={{ color: K.onAccent, fontFamily: FONT.textMedium, fontSize: 16, lineHeight: 24 }}>{text}</Text>
      </View>
    </Animated.View>
  );
}

function Dot({ delay }: { delay: number }) {
  const o = useSharedValue(0.35);
  useEffect(() => {
    const id = setTimeout(() => {
      o.value = withRepeat(withTiming(1, { duration: 420 }), -1, true);
    }, delay);
    return () => clearTimeout(id);
  }, [delay, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: 99, backgroundColor: K.secondary }, style]} />;
}

/** "Plunko is typing". Static dots when the user asks for reduced motion. */
export function TypingBubble() {
  const reduced = useReducedMotion();
  const typing = useCopy().ui.typing;
  return (
    <View className="flex-row items-end gap-2" accessibilityLabel={typing} accessibilityLiveRegion="polite">
      <View style={{ width: AVATAR }}>
        <Mascot size={AVATAR} />
      </View>
      <View className="flex-row gap-1.5 rounded-2xl border border-border bg-surface px-4 py-4" style={{ borderBottomLeftRadius: 4 }}>
        {reduced
          ? [0, 1, 2].map((i) => <View key={i} style={{ width: 7, height: 7, borderRadius: 99, backgroundColor: K.secondary }} />)
          : [0, 140, 280].map((d) => <Dot key={d} delay={d} />)}
      </View>
    </View>
  );
}

export interface ReplyOption {
  id: string;
  label: string;
  hint?: string;
}

/** Tappable reply chips, right-aligned like the answer they become. */
export function ReplyChips({ options, onPick }: { options: ReplyOption[]; onPick: (option: ReplyOption) => void }) {
  return (
    <View className="flex-row flex-wrap justify-end gap-2">
      {options.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="button"
          accessibilityHint={option.hint}
          onPress={() => onPick(option)}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: option.hint ? 16 : 99,
            borderWidth: 1,
            borderColor: K.accent,
            backgroundColor: pressed ? K.accentSoft : "transparent",
            justifyContent: "center",
          })}
        >
          <Text style={{ color: K.accentText, fontFamily: FONT.textSemibold, fontSize: 15 }}>{option.label}</Text>
          {option.hint ? <Text className="font-sans text-xs text-muted">{option.hint}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}
