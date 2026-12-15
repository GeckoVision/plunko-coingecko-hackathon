// Os fatos de uma cesta e a página de um perfil, em português do Brasil (você).
import type { Catalog } from "../catalog";

export const PART_VIEW_PT_BR = {
  partView: {
    canLose: "Você pode perder dinheiro? Sim.",
    rate: (line: string) => `Taxa: ${line}`,
    readingRate: "lendo a taxa da Kamino agora.",
    whoPays: "Quem paga você?",
    takeOut: "Você pode tirar?",
    queueWarning: "Antes de você assinar esta parte, o Plunko pede que você confirme que uma retirada pode esperar numa fila.",
    readingVault: "Lendo o cofre na Kamino…",
    stale: (label: string) => `${label}. Uma leitura nova falhou, então isto pode estar desatualizado.`,
    seeHow: "Veja como em Detalhes.",
    howItLoses: "Como pode perder.",
    comesOutNow: "O que pode sair agora",
    details: "Detalhes",
  },
  profileDetail: {
    rateUnread: "Taxa não lida",
    inside: "O que tem dentro",
    partA11y: (pct: string, label: string) => `${pct}% ${label}. Abre a página dela.`,
    why: "Por que este perfil",
    howLose: "Como você pode perder",
    howFast: "Em quanto tempo sai",
    writingA11y: "O Plunko está escrevendo por que este perfil combina com você",
    chartNote: "O gráfico dos dias passados compra uma vez no primeiro dia e mantém.",
  },
} satisfies Pick<Catalog, "partView" | "profileDetail">;
