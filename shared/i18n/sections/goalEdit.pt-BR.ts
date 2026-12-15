// O editor da meta (app/goal/edit.tsx), em português do Brasil.
import type { Catalog } from "../catalog";

export const GOAL_EDIT_PT = {
  goalEdit: {
    eyebrow: "A sua meta",
    title: "Para que você está guardando?",
    what: "O quê",
    nameA11y: "Nome da meta",
    picture: "Imagem",
    pictureA11y: "Imagem da meta",
    pictureLabel: {
      plane: "Avião",
      phone: "Celular",
      home: "Casa",
      study: "Estudo",
      gift: "Presente",
      bike: "Bicicleta",
      heart: "Coração",
      music: "Música",
      shield: "Escudo",
    },
    howMuch: "Quanto",
    currency: { BRL: "Reais", USD: "Dólares", EUR: "Euros" },
    amountHint: "ex.: 1500",
    amountA11y: (currency: string) => `Valor da meta em ${currency}`,
    currencyNote: "A sua meta fica na moeda que você escolher. O Plunko nunca converte por você.",
    byWhen: "Até quando",
    notSure: "Ainda não sei",
    save: "Salvar a minha meta",
  },
} satisfies Pick<Catalog, "goalEdit">;
