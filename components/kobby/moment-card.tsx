// The landed moment: the card a screen shows after the user's OWN deposit or withdrawal landed and
// matched what Plunko checked (VaultReview's onVerified). Never for interest, a balance read, a
// return address or an unverified send. One motion (the ring fills once), one haptic, and a link
// to the transaction. With reduced motion the ring is drawn at its end state.
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useEffect, useRef, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from "react-native-reanimated";

import { GoalRing } from "@/components/kobby/goal-ring";
import { goalTitle } from "@/components/kobby/goal-ui";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Button, Eyebrow, K, Mascot } from "@/components/kobby/ui";
import { track } from "@/lib/data/events";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { explorerUrl } from "@/shared/buy";
import { momentDetail } from "@/shared/events";
import { goalPhrase } from "@/shared/goals";
import { momentText, shortSignature, type ReceiptKind } from "@/shared/memory";
import type { VaultPart } from "@/shared/vault";

/** The fish's one nod: 5 degrees and back, 300 ms in all. It never bounces and never repeats. */
function NoddingFish() {
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    turn.value = withSequence(withTiming(5, { duration: 150 }), withTiming(0, { duration: 150 }));
  }, [reduced, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <Animated.View style={style}>
      <Mascot size={48} mood="celebrating" />
    </Animated.View>
  );
}

export function MomentCard({
  kind,
  part,
  usd,
  signature,
  trial = false,
  fish = false,
  line,
  children,
}: {
  kind: ReceiptKind;
  part: VaultPart;
  usd: number | null;
  signature: string;
  trial?: boolean;
  /** The screen's own words for what moved, when it has them (Sign's "Done. $35.00 is in the steady part. You started saving for Lisbon."). */
  line?: string;
  /** The fish nods on Track only. It is never drawn on Sign or next to a review. */
  fish?: boolean;
  /** The way on: one button, chosen by the screen. */
  children?: ReactNode;
}) {
  const { state } = useKobby();
  const t = useT();
  const MEMORY_COPY = t.copy.home.memory;
  const DETAILS_TITLE = t.copy.onboarding.details;
  const progress = useGoalProgress();
  const text = momentText(
    { kind, part, usd, trial, saved: progress.saved, target: state.target, pct: progress.pct, phrase: goalPhrase(state.goal, state.goalName, t.copy.goalPhrase) },
    t,
  );
  // One medium tap, once, when the card appears: the user's own move landed.
  const tapped = useRef(false);
  useEffect(() => {
    if (tapped.current || Platform.OS === "web") return;
    tapped.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  }, []);

  // Counted as which moment it was. Never the amount, the goal or the transaction.
  useEffect(() => {
    track("moment_shown", momentDetail(kind, trial));
  }, [kind, trial]);

  return (
    <View className="rounded-xl border p-5" style={{ borderColor: K.accentLine, backgroundColor: K.surface }} accessibilityLiveRegion="polite">
      <View className="flex-row items-center gap-4">
        <View className="flex-1">
          <Eyebrow>{kind === "deposit" ? MEMORY_COPY.landed : MEMORY_COPY.back}</Eyebrow>
          <Text accessibilityRole="header" className="mt-1 font-display text-[22px] leading-[28px] text-foreground">
            {goalTitle(state, t)}
          </Text>
          <Text className="font-sans mt-1 text-[15px] font-semibold leading-6 text-foreground">{line ?? text.line}</Text>
          {text.saved ? <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{text.saved}</Text> : null}
        </View>
        {fish ? <NoddingFish /> : null}
        <GoalRing progress={progress} size={80} fillOnce />
      </View>
      <Button
        label={MEMORY_COPY.viewTransaction}
        variant="ghost"
        icon="open-outline"
        onPress={() => void Linking.openURL(explorerUrl(signature))}
        style={{ marginTop: 8, minHeight: 44 }}
      />
      {children}
      <View className="mt-2">
        <AdvancedDisclosure title={DETAILS_TITLE}>
          <Text className="font-sans text-xs leading-5 text-muted">{MEMORY_COPY.momentDetails}</Text>
          <Text className="font-mono text-xs text-muted" accessibilityLabel={MEMORY_COPY.transactionA11y(shortSignature(signature))}>
            {shortSignature(signature)}
          </Text>
        </AdvancedDisclosure>
      </View>
    </View>
  );
}
