// The goal editor (app/goal/edit.tsx), in English. The goal kinds, name hints, dream lines and
// month names come from the onboarding and dates sections; only the editor's own words live here.
import { PICTURE_LABEL } from "../../goal-home";

export const GOAL_EDIT_EN = {
  goalEdit: {
    eyebrow: "Your goal",
    title: "What are you saving for?",
    what: "What",
    nameA11y: "Goal name",
    picture: "Picture",
    pictureA11y: "Goal picture",
    pictureLabel: PICTURE_LABEL,
    howMuch: "How much",
    currency: { BRL: "Reais", USD: "Dollars", EUR: "Euros" },
    amountHint: "e.g. 1500",
    amountA11y: (currency: string) => `Target amount in ${currency}`,
    currencyNote: "Your goal stays in the currency you pick. Plunko never converts it for you.",
    byWhen: "By when",
    notSure: "Not sure yet",
    save: "Save my goal",
  },
};
