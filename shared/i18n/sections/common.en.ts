// The small shared pieces in English (13 Dec 2026): the sources line and sheet, the back button,
// the mascot, the range gauge, the demo pill, the typing dots (components/kobby/ui.tsx,
// learn-ui.tsx, chat.tsx) and the Seeker "save your progress" sheet. "Plunko AI" is the brand.
import { TRUST_COPY, TRUST_SOURCE_WORDS } from "../../trust-copy";
import { AGO_WORDS } from "../../kobby";

export const COMMON_EN = {
  sources: {
    view: "View sources",
    drawer: TRUST_COPY.sourcesDrawer,
    close: "Close sources",
    none: "We don't have a source for this value, so Plunko shows “can't tell”.",
    /** "Read Dec 12, 2:05 PM · ok". */
    read: (when: string, status: string) => `Read ${when} · ${status}`,
    statusUnknown: "source status unknown",
    keeps: "Plunko keeps the source and read time next to the data. Missing data stays missing; it is never turned into zero.",
    ...TRUST_SOURCE_WORDS,
    ago: AGO_WORDS,
  },
  ui: {
    goBack: "Go back",
    mascot: "Plunko the pufferfish",
    cantTell: "Can't tell",
    /** "now $1.02" under the range gauge. */
    now: (value: string) => `now ${value}`,
    cantTellLower: "can't tell",
    demoPill: "Demo · pretend money",
    /** "Snapshot · 12 Dec, 14:02" on a lesson's figure. */
    snapshot: (readAt: string) => `Snapshot · ${readAt}`,
    /** The tip jar, read aloud: "Jar is 40 percent full. Tips collected so far: $1.20." */
    jarA11y: (pct: string, fees: string) => `Jar is ${pct} percent full. Tips collected so far: ${fees}.`,
    typing: "Plunko is typing",
  },
  seekerSave: {
    title: "Save your progress?",
    web: "This is a preview. On a Seeker phone you could keep your streak with your wallet. Nothing is signed on the web.",
    phone: "Connect your Seeker wallet to keep your streak. Plunko asks for a signature only to prove it is you. No money moves.",
    save: "Save with my wallet",
    later: "Not now, keep learning",
  },
};
