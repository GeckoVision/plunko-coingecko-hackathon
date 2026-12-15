// The screen's language and its words. The choice lives in the Plunko store (KobbyState.language)
// next to the onboarding country, so both persist the same way; resolveLocale decides the order.
import { useCallback, useMemo } from "react";

import { useKobby } from "@/lib/state/kobby-store";
import { copyFor, type Catalog, type Tr } from "@/shared/i18n/catalog";
import { resolveLocale, type Locale } from "@/shared/i18n/locale";

import { deviceLocales } from "./device-locales";

export interface LocaleValue {
  /** The language every screen shows now. */
  locale: Locale;
  /** The language the user picked, or null while Plunko follows the country and the phone. */
  choice: Locale | null;
  /** Keeps the user's pick on this phone; null goes back to following the country and the phone. */
  setLanguage: (locale: Locale | null) => void;
}

export function useLocale(): LocaleValue {
  const { state, update } = useKobby();
  const locale = useMemo(
    () => resolveLocale({ choice: state.language, country: state.country, device: deviceLocales() }),
    [state.language, state.country],
  );
  const setLanguage = useCallback((language: Locale | null) => update({ language }), [update]);
  return { locale, choice: state.language, setLanguage };
}

/** Every word a translated screen shows, in the current language. */
export function useCopy(): Catalog {
  const { locale } = useLocale();
  return copyFor(locale);
}

/** The language and its words together, for the shared helpers that take a Tr. */
export function useT(): Tr {
  const { locale } = useLocale();
  return useMemo(() => ({ locale, copy: copyFor(locale) }), [locale]);
}
