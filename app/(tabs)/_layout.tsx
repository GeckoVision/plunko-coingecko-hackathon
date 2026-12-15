import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FONT } from "@/lib/font-names";
import { useCopy } from "@/lib/i18n/use-copy";
import type { Catalog } from "@/shared/i18n/catalog";
import { HapticTab } from "@/components/haptic-tab";
import { K } from "@/components/kobby/ui";

type IconName = keyof typeof Ionicons.glyphMap;

// Five tabs (founder, 11 Dec 2026): Home, Simulate, Ask Plunko, Earnings, Me. Baskets left the
// bar and opens from Simulate ("See the baskets"); Learn became Ask Plunko, and /learn redirects
// there. The pool Simulate and Check stay under app/advanced/, reached from Ask Plunko.
// The labels are in the screen's language (shared/i18n, `tabs`).
const TABS: { name: keyof Catalog["tabs"]; on: IconName; off: IconName }[] = [
  { name: "index", on: "home", off: "home-outline" },
  { name: "simulate", on: "calculator", off: "calculator-outline" },
  { name: "ask", on: "chatbubbles", off: "chatbubbles-outline" },
  { name: "earnings", on: "trending-up", off: "trending-up-outline" },
  { name: "me", on: "person", off: "person-outline" },
];

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const tabs = useCopy().tabs;
  const bottomPadding = Platform.OS === "web" ? 10 : Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: K.accent,
        tabBarInactiveTintColor: K.secondary,
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarLabelStyle: { fontFamily: FONT.textSemibold, fontSize: 12, marginTop: 1 },
        tabBarStyle: {
          paddingTop: 7,
          paddingBottom: bottomPadding,
          height: 58 + bottomPadding,
          backgroundColor: K.surface,
          borderTopColor: K.border,
          borderTopWidth: 1,
        },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: tabs[t.name].title,
            tabBarAccessibilityLabel: tabs[t.name].a11y,
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? t.on : t.off} size={24} color={typeof color === "string" ? color : K.secondary} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
