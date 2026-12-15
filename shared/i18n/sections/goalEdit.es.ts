// El editor de la meta (app/goal/edit.tsx), en español.
import type { Catalog } from "../catalog";

export const GOAL_EDIT_ES = {
  goalEdit: {
    eyebrow: "Tu meta",
    title: "¿Para qué estás ahorrando?",
    what: "Qué",
    nameA11y: "Nombre de la meta",
    picture: "Imagen",
    pictureA11y: "Imagen de la meta",
    pictureLabel: {
      plane: "Avión",
      phone: "Teléfono",
      home: "Casa",
      study: "Estudio",
      gift: "Regalo",
      bike: "Bicicleta",
      heart: "Corazón",
      music: "Música",
      shield: "Escudo",
    },
    howMuch: "Cuánto",
    currency: { BRL: "Reales", USD: "Dólares", EUR: "Euros" },
    amountHint: "ej.: 1500",
    amountA11y: (currency: string) => `Monto de la meta en ${currency}`,
    currencyNote: "Tu meta queda en la moneda que elijas. Plunko nunca la convierte por ti.",
    byWhen: "Para cuándo",
    notSure: "Todavía no sé",
    save: "Guardar mi meta",
  },
} satisfies Pick<Catalog, "goalEdit">;
