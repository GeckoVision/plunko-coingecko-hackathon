// Words Plunko does not say, per language (i18n plan, 12 Dec 2026): the promises it cannot keep
// (safe, guaranteed, risk-free, instant, audited, zero fees) and the old name. English has its own
// copy tests; these are the same rules for the translations, read by tests/i18n-catalog.test.ts.
import type { Locale } from "../../shared/i18n/locale";

export const VOICE_BANNED_BY_LOCALE: Readonly<Record<Exclude<Locale, "en">, readonly RegExp[]>> = Object.freeze({
  "pt-BR": [/\bsegur[oa]s?\b/i, /garantid/i, /sem risco/i, /instantâne/i, /auditad/i, /taxa zero/i, /kobby/i, /!/],
  es: [/\bsegur[oa]s?\b/i, /garantiz/i, /sin riesgo/i, /instantáne/i, /auditad/i, /cero comisiones/i, /¡/, /!/, /kobby/i],
});
