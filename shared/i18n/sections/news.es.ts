// La pantalla de Noticias y el enlace "Ver todas las noticias", en español neutro ("tú").
// Los titulares quedan como cada fuente los publicó; la pantalla lo dice.
import type { Catalog } from "../catalog";

export const NEWS_ES = {
  news: {
    title: "Noticias",
    lead: "Lo que se movió esta semana, reunido de fuentes públicas.",
    seeAll: "Ver todas las noticias",
    seeAllHint: "Abre la pantalla de noticias",
    pricesTitle: "Precios de la semana",
    cryptoTitle: "Noticias cripto",
    worldTitle: "Economía mundial",
    worldLead: "Lo que movió los mercados del mundo esta semana, y por qué, en palabras simples.",
    worldOriginal: "Resúmenes en tu idioma; títulos de las fuentes en su idioma original.",
    worldCredit: (at: string) => `Resumen de Plunko a partir de las fuentes de abajo, reunidas con Gecko. Leído el ${at}.`,
    original: "Titulares en inglés, tal como se publicaron.",
    openSource: "Abrir la fuente",
    opensHint: "Abre en el navegador la página de quien lo publicó",
    loading: "Leyendo las noticias…",
    empty: "No se pudieron leer las noticias ahora. Inténtalo más tarde.",
    retry: "Intentar de nuevo",
    sparkLabel: (coin: string) => `Precio de ${coin} en los últimos 7 días`,
  },
} satisfies Pick<Catalog, "news">;
