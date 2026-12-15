import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router, type Href } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { dedupeSourcesByLabel } from "@/lib/_core/sources";
import { palette } from "@/theme.config";
import { cn } from "@/lib/utils";
import { stampLabel } from "@/shared/goals";
import type { Tr } from "@/shared/i18n/catalog";
import type { SourceRef, Tone } from "@/shared/kobby";
import { formatDateTime, formatPrice, timeAgo, truncateAddress } from "@/shared/kobby";
import { trustLineFor } from "@/shared/trust-copy";

/**
 * Design tokens for inline styles (same values as theme.config.js). Light only, cold gray plus
 * one blue (the pufferfish's #0062FF); status differs by lightness, and amber is the one status hue.
 */
export const K = {
  bg: palette.background,
  surface: palette.surface,
  surface2: palette.surface2,
  border: palette.border,
  text: palette.foreground,
  secondary: palette.muted,
  /** Decorative only (about 3.4:1): rules, disabled marks. Never body text. */
  dim: palette.dim,
  /** Brand accent #0062FF: fills (white text on top), borders, icons, large display text. Not body text (4.4 to 5.0:1, under 4.5 on surface2). */
  accent: palette.accent,
  /** Blue for text and links on light surfaces (5.8:1 or more). */
  accentText: palette.primary,
  /** Lighter blue for fills that sit next to the accent or mark "here". */
  accentBright: "#4D8EFF",
  accentSoft: palette.accentSoft,
  accentLine: palette.accentLine,
  /** Text and icons on a blue fill: white, 5.0:1 on the accent. */
  onAccent: "#FFFFFF",
  /** Needs a look: dark amber text on a pale amber fill. */
  watch: palette.warning,
  watchSoft: "#FFF4E0",
  /** Good: dark cool gray. */
  good: palette.success,
  infoSoft: "#E8F0FF",
  infoText: "#0A3D91",
  destructive: palette.error,
  scrim: "rgba(28, 31, 36, 0.45)",
} as const;

export const cardShadow = {
  shadowColor: "#000000",
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.08,
  shadowRadius: 18,
  elevation: 2,
};

/**
 * The logo: the pufferfish plus "plunko" in ink (`text-foreground`) on the light ground. The
 * brand art's navy wordmark stays in store art and the icon; in the app the word follows the theme. A screen reader hears the product name.
 */
export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <View className="flex-row items-center gap-2" accessible accessibilityRole="header" accessibilityLabel="Plunko AI">
      <Image
        source={require("@/assets/images/plunko-fish.png")}
        style={{ width: compact ? 30 : 42, height: compact ? 30 : 42 }}
        contentFit="contain"
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text
        className="font-display-bold text-foreground"
        style={{ letterSpacing: -1, fontSize: compact ? 24 : 32, lineHeight: compact ? 30 : 38 }}
      >
        plunko
      </Text>
      <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1, marginTop: compact ? 4 : 8 }}>
        AI
      </Text>
    </View>
  );
}

/**
 * The wordmark reduced to the fish alone: the logo, for a header whose title is the user's goal.
 * It is the brand mark, not the mascot: it has no mood and never moves. A screen reader hears the
 * product name.
 */
export function FishMark({ size = 28 }: { size?: number }) {
  return <Image source={require("@/assets/images/plunko-fish.png")} style={{ width: size, height: size }} contentFit="contain" accessibilityLabel="Plunko AI" />;
}

// One drawing for now: the brand art has a single pose. The moods stay in the API so a
// designer's later poses drop in here without touching the screens.
const MASCOT_IMAGES = {
  idle: require("@/assets/images/plunko-fish.png"),
  celebrating: require("@/assets/images/plunko-fish.png"),
  thinking: require("@/assets/images/plunko-fish.png"),
} as const;

export type MascotMood = keyof typeof MASCOT_IMAGES;

export function Mascot({ size = 72, mood = "idle" }: { size?: number; mood?: MascotMood }) {
  const label = useT().copy.ui.mascot;
  return (
    <Image
      source={MASCOT_IMAGES[mood]}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityLabel={label}
    />
  );
}

export function Card({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      className={cn("rounded-xl border border-border bg-surface p-5", className)}
      style={[cardShadow, style]}
    >
      {children}
    </View>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
      {children}
    </Text>
  );
}

export function SectionTitle({
  title,
  kicker,
  right,
}: {
  title: string;
  kicker?: string;
  right?: ReactNode;
}) {
  return (
    <View className="mb-3 flex-row items-end justify-between gap-3">
      <View className="flex-1">
        {kicker ? <Eyebrow>{kicker}</Eyebrow> : null}
        <Text className="mt-1 font-display text-[24px] leading-[30px] text-foreground">{title}</Text>
      </View>
      {right}
    </View>
  );
}

const toneStyles: Record<Tone, { bg: string; text: string; dot: string; label?: string }> = {
  // good = light gray, watch = amber (the one status hue), unknown = muted gray, info = light blue.
  good: { bg: K.surface2, text: K.good, dot: K.good },
  watch: { bg: K.watchSoft, text: K.watch, dot: K.accentBright },
  unknown: { bg: K.surface2, text: K.secondary, dot: K.dim },
  info: { bg: K.infoSoft, text: K.infoText, dot: K.accentText },
};

export function TonePill({
  tone,
  children,
  compact = false,
}: {
  tone: Tone;
  children: ReactNode;
  compact?: boolean;
}) {
  const style = toneStyles[tone];
  return (
    <View
      className={cn("flex-row items-center gap-1.5 rounded-full", compact ? "px-2.5 py-1" : "px-3 py-1.5")}
      style={{ backgroundColor: style.bg, alignSelf: "flex-start" }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 99, backgroundColor: style.dot }} />
      <Text
        className="font-semibold text-[11px]"
        style={{ color: style.text }}
      >
        {children}
      </Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = {
    primary: { bg: K.accent, text: K.onAccent, border: K.accent },
    secondary: { bg: K.surface2, text: K.text, border: K.border },
    ghost: { bg: "transparent", text: K.accentText, border: K.border },
    danger: { bg: "transparent", text: K.destructive, border: K.destructive },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: 1,
          borderRadius: 8,
          minHeight: 52,
          paddingHorizontal: 18,
          paddingVertical: 13,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: disabled ? 0.48 : pressed ? 0.84 : 1,
          transform: [{ scale: pressed ? 0.99 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.text} />
      ) : icon ? (
        <Ionicons name={icon} size={18} color={palette.text} />
      ) : null}
      <Text style={{ color: palette.text, fontFamily: FONT.textSemibold, fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color = K.text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  label: string;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({
        width: 42,
        height: 42,
        borderRadius: 99,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? K.surface2 : K.surface,
        borderWidth: 1,
        borderColor: K.border,
      })}
    >
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

/** Back one screen, or to `fallback` when there is no history (a deep link or a reload on web). */
export function goBack(fallback: Href = "/") {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

export function BackButton({ onPress, fallback = "/" }: { onPress?: () => void; fallback?: Href }) {
  const label = useT().copy.ui.goBack;
  return <IconButton icon="arrow-back" label={label} onPress={onPress ?? (() => goBack(fallback))} />;
}

export function SourceLine({
  sources,
  onPress,
  readAt,
}: {
  sources: SourceRef[];
  onPress?: () => void;
  readAt?: string | null;
}) {
  const t = useT();
  const S = t.copy.sources;
  const first = sources[0];
  const when = readAt ?? first?.fetchedAt;
  const content = (
    <>
      <Ionicons name="shield-checkmark-outline" size={13} color={K.accentText} />
      {/* The trust badge names providers; the raw endpoints stay in the sources drawer. */}
      <Text className="font-sans flex-1 text-[12px] leading-4 text-muted" numberOfLines={1}>
        {trustLineFor(sources, false, t)} · {timeAgo(when, t)}
      </Text>
      {onPress ? <Text className="text-[12px] font-semibold text-primary">{S.view}</Text> : null}
    </>
  );
  const rowStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    paddingTop: 10,
  };
  // Non-interactive lines must not render a button: they sit inside tappable cards,
  // and nested buttons are invalid DOM on web.
  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={S.drawer}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => ({ ...rowStyle, minHeight: 44, opacity: pressed ? 0.65 : 1 })}
    >
      {content}
    </Pressable>
  );
}

export function SourceSheet({
  visible,
  onClose,
  sources,
  title,
}: {
  visible: boolean;
  onClose: () => void;
  sources: SourceRef[];
  title?: string;
}) {
  const t = useT();
  const S = t.copy.sources;
  const rows = dedupeSourcesByLabel(sources);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={S.close} />
        <SafeAreaView edges={["bottom"]} style={styles.sheet}>
          <View className="flex-row items-start justify-between gap-4">
            <View className="flex-1">
              <Eyebrow>{trustLineFor(rows, false, t)}</Eyebrow>
              <Text className="mt-1 font-display text-2xl text-foreground">{title ?? S.drawer}</Text>
            </View>
            <IconButton icon="close" label={S.close} onPress={onClose} />
          </View>
          <ScrollView className="mt-5" contentContainerStyle={{ paddingBottom: 24 }}>
            {rows.length === 0 ? (
              <Text className="font-sans text-base leading-6 text-muted">{S.none}</Text>
            ) : (
              rows.map((source) => (
                <View
                  key={source.label}
                  className="mb-3 rounded-2xl border border-border bg-background p-4"
                >
                  <Text className="text-sm font-semibold leading-5 text-foreground">
                    {source.label}
                  </Text>
                  <Text className="font-sans mt-1 text-xs leading-5 text-muted">
                    {S.read(readTime(source.fetchedAt, t), source.status ?? S.statusUnknown)}
                  </Text>
                </View>
              ))
            )}
            <Text className="font-sans mt-2 text-xs leading-5 text-muted">{S.keeps}</Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/** When a source was read: "Dec 12, 2:05 PM" in English, "12 de dez de 2026, 14:05 UTC" otherwise. */
function readTime(value: string | null | undefined, t: Tr): string {
  if (t.locale === "en") return formatDateTime(value);
  const at = value ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime()) ? stampLabel(at.toISOString(), t.copy.dates) : t.copy.dates.timeUnknown;
}

export function useSourceSheet() {
  const [visible, setVisible] = useState(false);
  const [sources, setSources] = useState<SourceRef[]>([]);
  const show = useCallback((next: SourceRef[]) => {
    setSources(next);
    setVisible(true);
  }, []);
  const sheet = (
    <SourceSheet visible={visible} onClose={() => setVisible(false)} sources={sources} />
  );
  return { show, sheet };
}

export function TokenMark({
  symbol,
  logoUrl,
  size = 36,
}: {
  symbol: string;
  logoUrl?: string | null;
  size?: number;
}) {
  if (logoUrl) {
    return (
      <Image
        source={{ uri: logoUrl }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: K.accentSoft }}
        contentFit="cover"
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: K.accentSoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: K.accentText, fontFamily: FONT.textBold, fontSize: size * 0.34 }}>
        {symbol.slice(0, 2).toUpperCase()}
      </Text>
    </View>
  );
}

export function TokenRow({
  symbol,
  amount,
  valueUsd,
  logoUrl,
}: {
  symbol: string;
  amount: string;
  valueUsd: string;
  logoUrl?: string | null;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3 py-2.5">
      <View className="flex-row items-center gap-3">
        <TokenMark symbol={symbol} logoUrl={logoUrl} />
        <View>
          <Text className="text-[15px] font-semibold text-foreground">{symbol}</Text>
          <Text className="font-sans text-xs text-muted">{amount}</Text>
        </View>
      </View>
      <Text className="text-[15px] font-semibold text-foreground">{valueUsd}</Text>
    </View>
  );
}

export function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <View className="flex-1">
      <Text className="text-[11px] font-semibold uppercase text-muted" style={{ letterSpacing: 0.8 }}>
        {label}
      </Text>
      <Text className="mt-1 text-[17px] font-semibold text-foreground">{value}</Text>
      {hint ? <Text className="font-sans mt-0.5 text-[12px] leading-4 text-muted">{hint}</Text> : null}
    </View>
  );
}

export function RangeGauge({
  min,
  max,
  current,
  pct,
  inRange,
}: {
  min: number | null;
  max: number | null;
  current: number | null;
  pct: number | null;
  inRange: boolean | null;
}) {
  const U = useT().copy.ui;
  const color = inRange === false ? K.watch : inRange === null ? K.secondary : K.accent;
  const left = pct === null ? 50 : Math.max(2, Math.min(98, pct));
  return (
    <View>
      <View
        style={{
          height: 12,
          borderRadius: 99,
          backgroundColor: K.accentSoft,
          borderWidth: 1,
          borderColor: K.border,
          overflow: "visible",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            height: 4,
            backgroundColor: K.border,
            borderRadius: 99,
          }}
        />
        <View
          style={{
            position: "absolute",
            left: `${left}%`,
            marginLeft: -9,
            width: 18,
            height: 18,
            borderRadius: 99,
            backgroundColor: color,
            borderWidth: 3,
            borderColor: K.surface,
            ...cardShadow,
          }}
        />
      </View>
      <View className="mt-2 flex-row justify-between">
        <Text className="font-sans text-[12px] text-muted">
          {min === null ? U.cantTell : formatPrice(min)}
        </Text>
        <Text className="text-[12px] font-semibold text-foreground">{U.now(current === null ? U.cantTellLower : formatPrice(current))}</Text>
        <Text className="font-sans text-[12px] text-muted">
          {max === null ? U.cantTell : formatPrice(max)}
        </Text>
      </View>
    </View>
  );
}

export function Disclosure({ children }: { children: ReactNode }) {
  return (
    <View className="rounded-2xl border border-border bg-background p-4">
      <View className="flex-row gap-2">
        <Ionicons name="leaf-outline" size={16} color={K.accent} style={{ marginTop: 2 }} />
        <Text className="font-sans flex-1 text-xs leading-5 text-muted">{children}</Text>
      </View>
    </View>
  );
}

export function AddressText({ address }: { address: string | null }) {
  return (
    <Text className="text-sm font-semibold text-foreground" selectable>
      {truncateAddress(address, 5)}
    </Text>
  );
}

export function EmptyState({
  title,
  body,
  icon = "water-outline",
}: {
  title: string;
  body: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View className="items-center rounded-xl border border-dashed border-border bg-surface px-6 py-8">
      <View className="h-12 w-12 items-center justify-center rounded-full bg-accentSoft">
        <Ionicons name={icon} size={24} color={K.accent} />
      </View>
      <Text className="mt-3 text-center font-display text-xl text-foreground">{title}</Text>
      <Text className="font-sans mt-2 text-center text-sm leading-6 text-muted">{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: K.scrim,
  },
  sheet: {
    backgroundColor: K.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 20,
    paddingTop: 20,
    maxHeight: "82%",
    borderTopWidth: 1,
    borderColor: K.border,
  },
});
