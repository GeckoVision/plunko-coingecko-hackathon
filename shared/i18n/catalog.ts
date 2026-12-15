// The typed dictionary (i18n plan, 12 Dec 2026). English is the source; every other language is a
// plain object that `satisfies Catalog`, so a missing or misspelt key fails `tsc` rather than
// showing English, or nothing, on a phone. No i18n library: the words are data and the screens
// read them through useCopy() (lib/i18n/use-copy.ts). Pure, no React.
import { en } from "./en";
import { es } from "./es";
import { ptBR } from "./pt-BR";
import type { Locale } from "./locale";

/** A literal-typed object with every string, number and boolean widened, functions and arrays kept. */
export type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (...args: infer A) => infer R
        ? (...args: A) => Widen<R>
        : T extends readonly (infer E)[]
          ? readonly Widen<E>[]
          : T extends object
            ? { readonly [K in keyof T]: Widen<T[K]> }
            : T;

export type Catalog = Widen<typeof en>;

export const CATALOGS: Readonly<Record<Locale, Catalog>> = Object.freeze({
  en,
  "pt-BR": ptBR,
  es,
});

export function copyFor(locale: Locale): Catalog {
  return CATALOGS[locale] ?? en;
}

/**
 * The screen's language and its words together, for the pure helpers that build a sentence with a
 * number or a date in it (shared/plan.ts, shared/sign-preview.ts, ...). Those helpers take it as an
 * optional last argument and speak their own English without it, so a module the English catalog
 * collects never has to import the catalog back (en.ts imports them).
 */
export interface Tr {
  copy: Catalog;
  locale: Locale;
}
