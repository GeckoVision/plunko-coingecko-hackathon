// The languages Plunko speaks and which one a screen uses (i18n plan, 12 Dec 2026). The order:
// the user's own choice, then the country picked in onboarding (Brazil reads Portuguese; Bolivia,
// Paraguay and Argentina read Spanish), then the phone's own languages, then English. Pure, no React.
import type { CountryId } from "../country";

export const LOCALES = ["en", "pt-BR", "es"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Each language named in itself, so a reader finds theirs whatever the screen is in now. */
export const LANGUAGE_NAMES: Readonly<Record<Locale, string>> = Object.freeze({
  en: "English",
  "pt-BR": "Português",
  es: "Español",
});

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

/** The language a country implies, or null when it implies none ("Somewhere else", or no answer). */
export function localeForCountry(country: CountryId | null | undefined): Locale | null {
  if (country === "BR") return "pt-BR";
  if (country === "BO" || country === "PY" || country === "AR") return "es";
  return null;
}

/**
 * A BCP 47 tag ("pt-BR", "es_419", "en-GB", "pt") as one of Plunko's languages, or null. Any
 * Portuguese reads as pt-BR and any Spanish as the Latin American neutral es: those are the only
 * variants Plunko writes.
 */
export function localeFromTag(tag: string | null | undefined): Locale | null {
  const language = (tag ?? "").trim().toLowerCase().split(/[-_]/)[0];
  if (language === "pt") return "pt-BR";
  if (language === "es") return "es";
  if (language === "en") return "en";
  return null;
}

export interface LocaleInputs {
  /** The language the user picked (KobbyState.language); null until they pick one. */
  choice?: Locale | null;
  /** The onboarding country (KobbyState.country). */
  country?: CountryId | null;
  /** The phone's preferred languages, most preferred first. */
  device?: readonly string[] | null;
}

/** The language to show: the choice, else the country's, else the first device language Plunko speaks, else English. */
export function resolveLocale({ choice, country, device }: LocaleInputs): Locale {
  if (isLocale(choice)) return choice;
  const fromCountry = localeForCountry(country);
  if (fromCountry) return fromCountry;
  for (const tag of device ?? []) {
    const fromDevice = localeFromTag(tag);
    if (fromDevice) return fromDevice;
  }
  return DEFAULT_LOCALE;
}
