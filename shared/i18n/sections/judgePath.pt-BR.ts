// O caminho sem dinheiro para quem avalia (Long Tail, dez 2026) e o cartão "Dólar hoje" na
// tela da meta, em português do Brasil. Glossário: um app de carteira é "carteira".
import type { Catalog } from "../catalog";

export const JUDGE_PATH_PT = {
  judgePath: {
    connectToSign: "Conectar uma carteira para assinar",
    signedTitle: "Sua meta está assinada",
    signedFree: "Foi grátis. Nenhum dinheiro saiu.",
    seeSigned: "Ver o que você assinou",
  },
  dollarToday: {
    title: "Dólar hoje",
    targetUsd: (usd: string, local: string) => `Sua meta de ${usd} é cerca de ${local} hoje.`,
    targetLocal: (local: string, usd: string) => `Sua meta de ${local} é cerca de ${usd} hoje.`,
    up: (pct: string, since: string, against: string) => `Desde ${since}, o dólar subiu ${pct} ${against}.`,
    down: (pct: string, since: string, against: string) => `Desde ${since}, o dólar caiu ${pct} ${against}.`,
    flat: (since: string, against: string) => `Desde ${since}, o dólar ficou quase igual ${against}.`,
    against: { brl: "frente ao real", ars: "frente ao peso" },
    past: "Isso é o passado, não uma promessa.",
    credit: "Dados fornecidos por CoinGecko",
    creditFeed: "Dados fornecidos por CoinGecko e ExchangeRate-API",
  },
} satisfies Pick<Catalog, "judgePath" | "dollarToday">;
