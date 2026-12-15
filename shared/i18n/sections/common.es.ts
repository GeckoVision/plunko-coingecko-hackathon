// Las piezas pequeñas y compartidas, en español neutro latinoamericano (tú). Billetera = una app de billetera.
import type { Catalog } from "../catalog";

export const COMMON_ES = {
  sources: {
    view: "Ver fuentes",
    drawer: "Ver las fuentes de datos verificadas (GeckoTerminal de CoinGecko y Solana)",
    close: "Cerrar fuentes",
    none: "No tenemos una fuente para este valor, así que Plunko muestra “no se sabe”.",
    read: (when: string, status: string) => `Leído el ${when} · ${status}`,
    statusUnknown: "estado de la fuente desconocido",
    keeps: "Plunko guarda la fuente y la hora de lectura junto al dato. Un dato que falta sigue faltando; nunca se convierte en cero.",
    verified: (list: string) => `Verificado vía ${list}`,
    verifiedLive: (list: string) => `Verificado en vivo vía ${list}`,
    cantTell: "Fuente: no se sabe",
    ago: {
      justNow: "recién",
      minutes: (minutes: number) => `hace ${minutes} min`,
      hours: (hours: number) => `hace ${hours} h`,
      days: (days: number) => `hace ${days} días`,
      unknown: "hora desconocida",
    },
  },
  ui: {
    goBack: "Volver",
    mascot: "Plunko, el pez globo",
    cantTell: "No se sabe",
    now: (value: string) => `ahora ${value}`,
    cantTellLower: "no se sabe",
    demoPill: "Demostración · dinero de mentira",
    snapshot: (readAt: string) => `Foto del momento · ${readAt}`,
    jarA11y: (pct: string, fees: string) => `El frasco de propinas está ${pct} por ciento lleno. Propinas juntadas hasta ahora: ${fees}.`,
    typing: "Plunko está escribiendo",
  },
  seekerSave: {
    title: "¿Guardar tu progreso?",
    web: "Esta es una vista previa. En un teléfono Seeker podrías mantener tu racha con tu billetera. En la web no se firma nada.",
    phone: "Conecta tu billetera Seeker para mantener tu racha. Plunko pide una firma solo para comprobar que eres tú. No se mueve dinero.",
    save: "Guardar con mi billetera",
    later: "Ahora no, seguir aprendiendo",
  },
} satisfies Pick<Catalog, "sources" | "ui" | "seekerSave">;
