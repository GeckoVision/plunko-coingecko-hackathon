// As peças pequenas e compartilhadas, em português do Brasil (você). Carteira = um app de carteira.
import type { Catalog } from "../catalog";

export const COMMON_PT_BR = {
  sources: {
    view: "Ver fontes",
    drawer: "Ver as fontes de dados conferidas (GeckoTerminal da CoinGecko e Solana)",
    close: "Fechar fontes",
    none: "Não temos uma fonte para este valor, então o Plunko mostra “não dá para saber”.",
    read: (when: string, status: string) => `Lido em ${when} · ${status}`,
    statusUnknown: "situação da fonte desconhecida",
    keeps: "O Plunko guarda a fonte e a hora da leitura junto com o dado. Um dado que falta continua faltando; nunca vira zero.",
    verified: (list: string) => `Conferido via ${list}`,
    verifiedLive: (list: string) => `Conferido ao vivo via ${list}`,
    cantTell: "Fonte: não dá para saber",
    ago: {
      justNow: "agora mesmo",
      minutes: (minutes: number) => `há ${minutes} min`,
      hours: (hours: number) => `há ${hours} h`,
      days: (days: number) => `há ${days} dias`,
      unknown: "hora desconhecida",
    },
  },
  ui: {
    goBack: "Voltar",
    mascot: "Plunko, o baiacu",
    cantTell: "Não dá para saber",
    now: (value: string) => `agora ${value}`,
    cantTellLower: "não dá para saber",
    demoPill: "Demonstração · dinheiro fictício",
    snapshot: (readAt: string) => `Foto do momento · ${readAt}`,
    jarA11y: (pct: string, fees: string) => `O frasco de gorjetas está ${pct} por cento cheio. Gorjetas juntadas até agora: ${fees}.`,
    typing: "O Plunko está digitando",
  },
  seekerSave: {
    title: "Salvar o seu progresso?",
    web: "Esta é uma prévia. Num celular Seeker, você poderia manter a sua sequência com a sua carteira. Nada é assinado na web.",
    phone: "Conecte a sua carteira Seeker para manter a sua sequência. O Plunko pede uma assinatura só para provar que é você. Nenhum dinheiro se move.",
    save: "Salvar com a minha carteira",
    later: "Agora não, continuar aprendendo",
  },
} satisfies Pick<Catalog, "sources" | "ui" | "seekerSave">;
