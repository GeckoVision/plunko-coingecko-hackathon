import Constants from "expo-constants";
import { Platform } from "react-native";

import { pickConfiguredApiBase, resolveApiBaseUrl, type DevWebLocation } from "@/lib/_core/api-base";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

export function getApiBaseUrl(): string {
  const devWebLocation: DevWebLocation | undefined =
    __DEV__ && Platform.OS === "web" && typeof window !== "undefined" ? window.location : undefined;
  return resolveApiBaseUrl(
    Platform.OS,
    pickConfiguredApiBase([extra.apiBaseUrl, process.env.EXPO_PUBLIC_API_BASE_URL]),
    devWebLocation,
  );
}
