/**
 * Where the app finds the Plunko API. Pure, so it is testable without React Native.
 *
 * Web: always same-origin (""). The web build and the API ship as one Vercel project, so a
 * configured EXPO_PUBLIC_API_BASE_URL is ignored there; honouring it would make every web
 * request cross-origin and depend on the CORS allow-list.
 *
 * Native: an absolute URL is required, because an APK has no origin to be relative to.
 */
import { PLUNKO_SITE_URL } from "../../shared/site";

export type DevWebLocation = { protocol: string; hostname: string; port: string };

export function resolveApiBaseUrl(
  platform: string,
  configured: string | undefined,
  devWebLocation?: DevWebLocation,
): string {
  if (platform === "web") {
    // Local dev only: `pnpm dev` serves Metro on 8081 and the API on 3000 of the same host.
    if (devWebLocation?.port === "8081") {
      return `${devWebLocation.protocol}//${devWebLocation.hostname}:3000`;
    }
    return "";
  }
  const value = (configured ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(value) || value.includes("REPLACE-WITH")) {
    throw new Error(
      "Set EXPO_PUBLIC_API_BASE_URL (for example https://plunkoai.vercel.app) before building the Android app. A native build cannot use a relative API URL.",
    );
  }
  return value;
}

/** The deployed API. An APK that was built without a configured URL still reaches it. */
export const DEFAULT_NATIVE_API_BASE = PLUNKO_SITE_URL;

/**
 * The first non-empty configured value, else the deployed API. `extra.apiBaseUrl` is "" (not
 * undefined) when app.config ran without the env var, and `??` kept that "" and threw at launch:
 * the APK opened to a blank screen. Order: app config extra, then the inlined env value.
 */
export function pickConfiguredApiBase(candidates: (string | undefined)[]): string {
  for (const candidate of candidates) {
    if (candidate && candidate.trim()) return candidate;
  }
  return DEFAULT_NATIVE_API_BASE;
}
