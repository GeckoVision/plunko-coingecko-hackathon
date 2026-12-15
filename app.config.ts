// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";

// The one place the app version lives. `pnpm release:bump` raises both numbers; the dApp Store
// and Google Play refuse an update whose versionCode is not higher than the last one.
import appVersion from "./app-version.json";

// Reverse of our domain plunko.app. It can never change once the app is on the dApp Store or Play.
const BUNDLE_ID = "app.plunko";
const SCHEME = "kobby";

// Expo serializes `extra` into native and web bundles: only browser-safe values belong here.
const publicRuntime = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
  // EAS project (team kobbys-team); a public id, not a secret.
  eas: { projectId: "2b96e6e6-b4e9-4c0c-9c04-635b0a58e7b5" },
};

const config: ExpoConfig = {
  name: "Plunko AI",
  slug: "kobby",
  owner: "kobbys-team",
  version: appVersion.version,
  extra: publicRuntime,
  // Over-the-air updates (expo-updates): a JavaScript-only change reaches installed apps without a
  // new APK. runtimeVersion follows the app version, so an update only ever lands on an APK built
  // from the same native code; any native change needs pnpm release:bump and a new build.
  runtimeVersion: { policy: "appVersion" },
  updates: {
    url: `https://u.expo.dev/${publicRuntime.eas.projectId}`,
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0,
  },
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: SCHEME,
  userInterfaceStyle: "light",
  ios: {
    supportsTablet: true,
    bundleIdentifier: BUNDLE_ID,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    // White tile like icon.png; the fish sits inside the 66 dp safe circle (assets/images/source/README.md).
    adaptiveIcon: {
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    package: BUNDLE_ID,
    versionCode: appVersion.versionCode,
    // CAMERA: Scan to pay reads a payment code (app/money/scan.tsx). Asked only when it opens the camera.
    // POST_NOTIFICATIONS (asked at runtime on Android 13+) and RECEIVE_BOOT_COMPLETED (so a scheduled
    // reminder survives a restart) come from expo-notifications; listed here so the manifest's asks are in one place.
    permissions: ["INTERNET", "CAMERA", "POST_NOTIFICATIONS", "RECEIVE_BOOT_COMPLETED"],
    // From the Solana Mobile template: no draw-over-other-apps permission.
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW"],
    // A custom scheme cannot be verified (autoVerify is for https App Links), so none is asked.
    intentFilters: [
      {
        action: "VIEW",
        data: [{ scheme: SCHEME }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    bundler: "metro",
    // One index.html for every route: Vercel rewrites unknown paths to it.
    output: "single",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    // Dev client, plus the secure store and web browser the CDP wallet SDK needs (its OAuth
    // page opens through expo-web-browser).
    [
      "expo-dev-client",
      {
        showMenuAtLaunch: false,
        skipOnboarding: true,
      },
    ],
    "expo-asset",
    "expo-router",
    "expo-secure-store",
    "expo-web-browser",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#F6F7F9",
        dark: {
          backgroundColor: "#F6F7F9",
        },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          minSdkVersion: 24,
          // The "localtest" EAS profile only: a test APK that talks to `pnpm dev` on this computer
          // over `adb reverse` (http://localhost:3000). Every store and preview build keeps https only.
          ...(process.env.PLUNKO_LOCAL_API === "1" ? { usesCleartextTraffic: true } : {}),
        },
      },
    ],
    // Local reminders only (monthly deposit, 25/50/75/100%): no push server, no push token.
    // The status-bar icon is the fish as a white outline; without it Android shows a blank circle
    // (seen on a Seeker, 15 Dec 2026).
    ["expo-notifications", { icon: "./assets/images/notification-icon.png", color: "#0B5FFF" }],
    // Price news (shared/price-news.ts): Android wakes the app a few times a day to read public
    // prices and post a notification from the phone. No push server, no push token.
    "expo-background-task",
    // Scan to pay: the camera reads QR codes only. No microphone, no recording.
    ["expo-camera", { cameraPermission: "Plunko uses the camera to read a payment code.", microphonePermission: false, recordAudioAndroid: false }],
    "./plugins/withSolanaWalletQueries",
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
