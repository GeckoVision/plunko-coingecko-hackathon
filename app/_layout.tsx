import "@/src/global.css";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";
import { Stack, router, useGlobalSearchParams, usePathname, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import type { Href } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import { FONT_SOURCES } from "@/lib/fonts";
import { ThemeProvider } from "@/lib/theme-provider";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";

import { trpc, createTRPCClient } from "@/lib/trpc";
import { WalletProvider, useWallet } from "@/lib/wallet/wallet-provider";
import { AppProviders } from "@/src/features/core/data-access/app-providers";
import { K } from "@/components/kobby/ui";
import { KobbyStoreProvider, useKobby } from "@/lib/state/kobby-store";
import { gateRedirect } from "@/lib/state/session";
import { SessionProvider, useSession } from "@/lib/state/session-store";
import { bridgeAppFocus } from "@/lib/data/balance-refresh";
import { ProfileSyncPrompt, ProfileSyncProvider, useProfileSync } from "@/components/kobby/profile-sync";

SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * Sign-in first (founder, 11 Dec 2026), then Welcome, then the app. After sign-in,
 * /login hands over to onboarding or the Goal tab. Shared claim, pool, token and position links
 * still skip onboarding. Rules in gateRedirect (lib/state/session.ts).
 */
function SessionGate() {
  const { state, ready } = useKobby();
  const { session, ready: sessionReady } = useSession();
  const segments = useSegments();
  const pathname = usePathname();
  const { next, upgrade } = useGlobalSearchParams<{ next?: string; upgrade?: string }>();
  const first = segments[0] as string | undefined;
  // A saver signing in on a new device waits for their saved plan before onboarding starts.
  const { holdGate } = useProfileSync();
  useEffect(() => {
    if (!ready || !sessionReady || holdGate) return;
    const target = gateRedirect({ session, onboarded: state.onboarded, first, pathname, next, upgrade });
    if (target) router.replace(target as Href);
  }, [ready, sessionReady, holdGate, session, state.onboarded, first, pathname, next, upgrade]);
  return null;
}

/** Signing out also forgets the connected Seeker wallet, so the next sign-in asks again. */
function WalletSignOutBridge() {
  const { registerSignOut } = useSession();
  const { disconnect } = useWallet();
  useEffect(() => registerSignOut(disconnect), [registerSignOut, disconnect]);
  return null;
}

/** Holds the navigator (and the splash) until fonts are in and stored progress is read. */
function AppShell({ fontsReady }: { fontsReady: boolean }) {
  const { ready } = useKobby();
  const { ready: sessionReady } = useSession();
  const show = ready && sessionReady && fontsReady;
  useEffect(() => {
    if (show) SplashScreen.hideAsync().catch(() => {});
  }, [show]);
  if (!show) return null;
  return (
    <ProfileSyncProvider>
      <SessionGate />
      <WalletSignOutBridge />
      {/* Native headers stay hidden so raw route segments such as "(tabs)" never show. */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: K.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="login" options={{ gestureEnabled: false }} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
      </Stack>
      <ProfileSyncPrompt />
    </ProfileSyncProvider>
  );
}

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_SOURCES);

  // Create clients once and reuse them
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );
  const [trpcClient] = useState(() => createTRPCClient());
  // The phone has no window focus: AppState tells react-query when the app is open, so the
  // wallet balance re-reads on return and its 30 s refresh stops in the background. The web
  // build keeps react-query's own visibility listener.
  useEffect(() => {
    if (Platform.OS !== "web") bridgeAppFocus(AppState);
  }, []);

  return (
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <trpc.Provider client={trpcClient} queryClient={queryClient}>
            <QueryClientProvider client={queryClient}>
              {/* Coinbase CDP embedded wallets + Mobile Wallet Adapter. */}
              <SessionProvider>
                <AppProviders>
                  <WalletProvider>
                    <KobbyStoreProvider>
                      <AppShell fontsReady={fontsLoaded || Boolean(fontError)} />
                      <StatusBar style="dark" />
                    </KobbyStoreProvider>
                  </WalletProvider>
                </AppProviders>
              </SessionProvider>
            </QueryClientProvider>
          </trpc.Provider>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
