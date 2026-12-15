// The phone's preferred languages, most preferred first. expo-localization answers on Android,
// iOS and web; it is a native module, so a binary built before it was added has none, and an
// over-the-air update must not crash that binary: it is required lazily, and any failure falls
// back to what Intl and navigator say (lib/device-region.ts). Read once per app session.
import { readRegionHints } from "@/lib/device-region";

interface LocalizationModule {
  getLocales: () => readonly { languageTag?: string | null }[];
}

let cached: readonly string[] | null = null;

function fromExpo(): string[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const localization = require("expo-localization") as LocalizationModule;
    return localization
      .getLocales()
      .map((l) => l.languageTag)
      .filter((tag): tag is string => typeof tag === "string" && tag.length > 0);
  } catch {
    return [];
  }
}

export function deviceLocales(): readonly string[] {
  if (cached) return cached;
  const tags = fromExpo();
  cached = Object.freeze(tags.length > 0 ? tags : readRegionHints().locales);
  return cached;
}
