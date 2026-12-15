import { useEffect } from "react";
import { Text, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

import { K } from "@/components/kobby/ui";
import type { GoalProgress } from "@/shared/plan";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** How long the ring takes to fill on the landed moment. One pass, ease-out, no overshoot. */
export const RING_FILL_MS = 700;

/**
 * The arc drawn once from empty to the counted share. Only the landed moment uses it; with
 * reduced motion the caller draws the plain arc at its end state instead.
 */
function FillingArc({ size, radius, stroke, filled, circumference, color }: { size: number; radius: number; stroke: number; filled: number; circumference: number; color: string }) {
  const drawn = useSharedValue(0);
  useEffect(() => {
    drawn.value = withTiming(filled, { duration: RING_FILL_MS, easing: Easing.out(Easing.cubic) });
  }, [drawn, filled]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: circumference - drawn.value }));
  return (
    <AnimatedCircle
      cx={size / 2}
      cy={size / 2}
      r={radius}
      stroke={color}
      strokeWidth={stroke}
      fill="none"
      strokeDasharray={`${circumference} ${circumference}`}
      animatedProps={animatedProps}
      strokeLinecap="round"
      transform={`rotate(-90 ${size / 2} ${size / 2})`}
    />
  );
}

/**
 * A ring for the goal: filled to the counted share; empty with a short word while reading or not
 * countable. `fillOnce` draws the arc from empty one time (the landed moment); the number in the
 * centre is the final one from the start, so digits never roll.
 */
export function GoalRing({ progress, size = 96, onAccent = false, fillOnce = false }: { progress: GoalProgress; size?: number; onAccent?: boolean; fillOnce?: boolean }) {
  const reduced = useReducedMotion();
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = progress.pct === null ? 0 : (progress.pct / 100) * circumference;
  const ink = onAccent ? K.onAccent : K.text;
  const arc = onAccent ? K.onAccent : K.accent;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Progress toward your goal: ${progress.label}. ${progress.detail}`}
      accessibilityValue={progress.pct === null ? undefined : { min: 0, max: 100, now: progress.pct }}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={onAccent ? "rgba(255,255,255,0.28)" : K.surface2} strokeWidth={stroke} fill="none" />
        {filled > 0 && fillOnce && !reduced ? (
          <FillingArc size={size} radius={radius} stroke={stroke} filled={filled} circumference={circumference} color={arc} />
        ) : filled > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={arc}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${filled} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <Text className="font-display text-center" style={{ color: ink, fontSize: progress.pct === null ? 13 : 22, lineHeight: progress.pct === null ? 16 : 26, maxWidth: size - 20 }}>
        {progress.label}
      </Text>
    </View>
  );
}
