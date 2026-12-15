// What this device says about where it is: its preferred locales and its time zone, read from
// Intl (present on web and on Hermes). Nothing here leaves the device; shared/reais.ts decides
// what the hints mean. Any failure reads as "the device does not say".
import type { RegionHints } from "@/shared/reais";

export function readRegionHints(): RegionHints {
  const locales: string[] = [];
  let timeZone: string | null = null;
  try {
    const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator;
    for (const tag of nav?.languages ?? []) if (typeof tag === "string" && tag) locales.push(tag);
    if (locales.length === 0 && typeof nav?.language === "string" && nav.language) locales.push(nav.language);
  } catch {
    // No navigator on this platform: Intl below still answers.
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    if (locales.length === 0 && resolved.locale) locales.push(resolved.locale);
    timeZone = resolved.timeZone || null;
  } catch {
    timeZone = null;
  }
  return { locales, timeZone };
}
