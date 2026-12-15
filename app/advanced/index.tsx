import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

import { BackButton, Card, Disclosure, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";

/**
 * Learn -> "Advanced: pools". Everything that left the one path on 9 Dec 2026 and still teaches:
 * the pool simulators and Meteora strategies, the Jar, the wallet's pool positions and the token
 * check. Their own routes did not move (shared links still open them).
 */
const ADVANCED_ROUTES: { href: string; title: string; body: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { href: "/advanced/simulate", title: "Pool simulations", body: "The Meteora strategies, side by side, on real SOL months.", icon: "git-compare-outline" },
  { href: "/jar", title: "Liquidity Jar", body: "Watch 30 pretend days in a pool.", icon: "flask-outline" },
  { href: "/pools", title: "Pool positions", body: "Look up a wallet's pool positions and fees waiting.", icon: "layers-outline" },
  { href: "/buy/swap", title: "Swap to JitoSOL", body: "Staked SOL is in no profile. Its price moves with SOL, down as well as up.", icon: "swap-horizontal-outline" },
  { href: "/advanced/check", title: "Check a token or pool", body: "Is it the real one? Lookalikes and risky settings.", icon: "search-outline" },
];

export default function AdvancedScreen() {
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
        <BackButton fallback="/ask" />
        <View>
          <Eyebrow>Advanced</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">Pools and checks</Text>
          <Text className="font-sans mt-1 text-sm leading-6 text-muted">
            Not part of your plan. Pools can lose value when prices move, so Plunko keeps them here for learning.
          </Text>
        </View>
        {ADVANCED_ROUTES.map((route) => (
          <Pressable
            key={route.href}
            accessibilityRole="button"
            accessibilityLabel={`${route.title}. ${route.body}`}
            onPress={() => router.push(route.href as Href)}
          >
            <Card>
              <View className="flex-row items-center gap-3">
                <Ionicons name={route.icon} size={24} color={K.accentText} />
                <View className="flex-1">
                  <Text className="text-[16px] font-semibold text-foreground">{route.title}</Text>
                  <Text className="font-sans text-xs leading-5 text-muted">{route.body}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={K.secondary} />
              </View>
            </Card>
          </Pressable>
        ))}
        <Disclosure>Simulations use pretend money on real past prices. Past days are not a promise.</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
