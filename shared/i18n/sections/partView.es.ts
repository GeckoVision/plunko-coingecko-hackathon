// Los datos de una canasta y la página de un perfil, en español neutro latinoamericano (tú).
import type { Catalog } from "../catalog";

export const PART_VIEW_ES = {
  partView: {
    canLose: "¿Puedes perder dinero? Sí.",
    rate: (line: string) => `Tasa: ${line}`,
    readingRate: "leyendo la tasa de Kamino ahora.",
    whoPays: "¿Quién te paga?",
    takeOut: "¿Puedes retirarlo?",
    queueWarning: "Antes de que firmes esta parte, Plunko te pide confirmar que un retiro puede esperar en una fila.",
    readingVault: "Leyendo la bóveda en Kamino…",
    stale: (label: string) => `${label}. Una lectura nueva falló, así que esto puede estar desactualizado.`,
    seeHow: "Mira cómo en Detalles.",
    howItLoses: "Cómo puede perder.",
    comesOutNow: "Lo que puede salir ahora",
    details: "Detalles",
  },
  profileDetail: {
    rateUnread: "Tasa no leída",
    inside: "Qué hay adentro",
    partA11y: (pct: string, label: string) => `${pct}% ${label}. Abre su página.`,
    why: "Por qué este perfil",
    howLose: "Cómo puedes perder",
    howFast: "Qué tan rápido sale",
    writingA11y: "Plunko está escribiendo por qué este perfil te encaja",
    chartNote: "El gráfico de los días pasados compra una vez el primer día y mantiene.",
  },
} satisfies Pick<Catalog, "partView" | "profileDetail">;
