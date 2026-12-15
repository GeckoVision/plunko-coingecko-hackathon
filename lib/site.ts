import { DEFAULT_NATIVE_API_BASE } from "./_core/api-base";

/**
 * Where the Privacy and Terms pages live. EXPO_PUBLIC_SITE_URL wins when it is a valid https
 * URL; otherwise the app's own deployment, which serves /privacy and /terms itself
 * (scripts/copy-legal.mjs and vercel.json). An absolute URL works on web and in the APK alike.
 */
export function resolveSiteUrl(configured: string | undefined): string {
  const raw = configured?.trim() ?? "";
  return /^https:\/\/[^/\s]+/.test(raw) ? raw.replace(/\/+$/, "") : DEFAULT_NATIVE_API_BASE;
}

export const SITE_URL: string = resolveSiteUrl(process.env.EXPO_PUBLIC_SITE_URL);

export const PRIVACY_URL = `${SITE_URL}/privacy` as `https://${string}`;
export const TERMS_URL = `${SITE_URL}/terms` as `https://${string}`;
