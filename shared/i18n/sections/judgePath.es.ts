// El camino sin dinero para quien evalúa (Long Tail, dic 2026) y la tarjeta "Dólar hoy" en la
// pantalla de la meta, en español. Glosario: una app de billetera es "billetera".
import type { Catalog } from "../catalog";

export const JUDGE_PATH_ES = {
  judgePath: {
    connectToSign: "Conectar una billetera para firmar",
    signedTitle: "Tu meta está firmada",
    signedFree: "Fue gratis. No se movió dinero.",
    seeSigned: "Ver lo que firmaste",
  },
  dollarToday: {
    title: "Dólar hoy",
    targetUsd: (usd: string, local: string) => `Tu meta de ${usd} es cerca de ${local} hoy.`,
    targetLocal: (local: string, usd: string) => `Tu meta de ${local} es cerca de ${usd} hoy.`,
    up: (pct: string, since: string, against: string) => `Desde el ${since}, el dólar subió ${pct} ${against}.`,
    down: (pct: string, since: string, against: string) => `Desde el ${since}, el dólar bajó ${pct} ${against}.`,
    flat: (since: string, against: string) => `Desde el ${since}, el dólar quedó casi igual ${against}.`,
    against: { brl: "frente al real", ars: "frente al peso" },
    past: "Esto es el pasado, no una promesa.",
    credit: "Datos proporcionados por CoinGecko",
    creditFeed: "Datos proporcionados por CoinGecko y ExchangeRate-API",
  },
} satisfies Pick<Catalog, "judgePath" | "dollarToday">;
