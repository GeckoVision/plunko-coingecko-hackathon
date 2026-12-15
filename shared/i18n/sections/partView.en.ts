// A basket's facts (components/kobby/basket-detail.tsx) and a profile's page (app/profile/[id].tsx),
// in English. The parts' own prose is en.parts; these are the screens' words around it.
import { DETAILS_TITLE } from "../../summary";

export const PART_VIEW_EN = {
  partView: {
    canLose: "Can you lose money? Yes.",
    /** "Rate: About 4.4% a year over the last 90 days." */
    rate: (line: string) => `Rate: ${line}`,
    readingRate: "reading Kamino's rate now.",
    whoPays: "Who pays you?",
    takeOut: "Can you take it out?",
    queueWarning: "Before you sign this part, Plunko asks you to confirm that a withdrawal can wait in a queue.",
    readingVault: "Reading the vault on Kamino…",
    /** "Last good reading, 9 Dec 2026, 04:31 UTC. A fresh reading failed, so this may be out of date." */
    stale: (label: string) => `${label}. A fresh reading failed, so this may be out of date.`,
    seeHow: "See how in Details.",
    howItLoses: "How it can lose.",
    comesOutNow: "What can come out now",
    details: DETAILS_TITLE,
  },
  profileDetail: {
    rateUnread: "Rate not read",
    inside: "What's inside",
    /** "50% Steady dollars. Opens its page." */
    partA11y: (pct: string, label: string) => `${pct}% ${label}. Opens its page.`,
    why: "Why this profile",
    howLose: "How you can lose",
    howFast: "How fast it comes out",
    writingA11y: "Plunko is writing why this profile fits you",
    chartNote: "The past-days chart buys once on the first day and holds.",
  },
};
