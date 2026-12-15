// The dream header and the control line (9 Dec 2026). On the Goal tab and every path screen the
// goal's own picture, name and date are the largest thing, and the Plunko wordmark shrinks to the
// fish alone. Under it, one line says who is in control: the user's own wallet, which signs, and
// from which the money can be taken out. One brand blue for every goal: no per-goal colour.
import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { GoalPictureBadge, goalTitle } from "@/components/kobby/goal-ui";
import { FishMark, K, Wordmark } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { monthLabel } from "@/shared/goals";
import { PLAN_ROUTES } from "@/shared/plan";
import { controlLine, controlLineSpoken } from "@/shared/trust-copy";

/**
 * The goal as the screen's header: its picture, its name (the largest text on the screen's top)
 * and its month. `mark` draws the fish alone in the corner; Check and Sign pass false, because no
 * fish appears where a number must be read before signing. With no goal yet it is the wordmark.
 */
export function DreamHeader({ mark = true }: { mark?: boolean }) {
  const { state } = useKobby();
  const t = useT();
  if (!state.goal) return <Wordmark compact />;
  const CONTROL = t.copy.home.trust.control;
  const title = goalTitle(state, t);
  const by = state.goalBy ? CONTROL.by(monthLabel(state.goalBy, t.copy.dates)) : CONTROL.noDate;
  return (
    <View className="flex-row items-center gap-3" accessible accessibilityRole="header" accessibilityLabel={`${title}. ${by}.`}>
      <GoalPictureBadge picture={state.goalPicture} size={48} />
      <View className="flex-1">
        <Text className="font-display text-[30px] leading-[36px] text-foreground" numberOfLines={2}>
          {title}
        </Text>
        <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
          {by}
        </Text>
      </View>
      {mark ? <FishMark size={28} /> : null}
    </View>
  );
}

/**
 * "Your wallet 7xKp…3fQa · you sign · you can take it out", or, before a wallet is connected,
 * "Nothing moves until your own wallet signs." It only reads the wallet: it never connects one.
 * `link` makes the line a way to Track, where taking money out lives; Sign and Track pass false.
 */
export function ControlStrip({ link = true }: { link?: boolean }) {
  const wallet = useWallet();
  const t = useT();
  const address = wallet.connected ? wallet.address : null;
  const line = controlLine(address, t);
  const body = (
    <>
      <Ionicons name="lock-closed-outline" size={14} color={K.accentText} />
      <Text className={address ? "font-mono flex-1 text-[12px] leading-5 text-foreground" : "font-sans flex-1 text-[13px] leading-5 text-foreground"}>{line}</Text>
    </>
  );
  if (!link) {
    return (
      <View className="flex-row items-center gap-2" accessible accessibilityLabel={controlLineSpoken(address, t)}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${controlLineSpoken(address, t)} ${t.copy.home.trust.control.opens}`}
      onPress={() => router.push(PLAN_ROUTES.track as Href)}
      className="flex-row items-center gap-2"
      style={({ pressed }) => ({ minHeight: 44, opacity: pressed ? 0.6 : 1 })}
    >
      {body}
    </Pressable>
  );
}
