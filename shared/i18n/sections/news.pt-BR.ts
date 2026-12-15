// A tela de Notícias e o link "Ver todas as notícias", em português do Brasil ("você").
// As manchetes ficam como cada fonte publicou; a tela avisa isso.
import type { Catalog } from "../catalog";

export const NEWS_PT_BR = {
  news: {
    title: "Notícias",
    lead: "O que mexeu nesta semana, reunido de fontes públicas.",
    seeAll: "Ver todas as notícias",
    seeAllHint: "Abre a tela de notícias",
    pricesTitle: "Preços da semana",
    cryptoTitle: "Notícias de cripto",
    worldTitle: "Economia mundial",
    worldLead: "O que mexeu com os mercados do mundo nesta semana, e por quê, em palavras simples.",
    worldOriginal: "Resumos no seu idioma; títulos das fontes no idioma original.",
    worldCredit: (at: string) => `Resumo do Plunko a partir das fontes abaixo, reunidas com o Gecko. Lido em ${at}.`,
    original: "Manchetes em inglês, como foram publicadas.",
    openSource: "Abrir a fonte",
    opensHint: "Abre no navegador a página de quem publicou",
    loading: "Lendo as notícias…",
    empty: "Não deu para ler as notícias agora. Tente de novo mais tarde.",
    retry: "Tentar de novo",
    sparkLabel: (coin: string) => `Preço de ${coin} nos últimos 7 dias`,
  },
} satisfies Pick<Catalog, "news">;
