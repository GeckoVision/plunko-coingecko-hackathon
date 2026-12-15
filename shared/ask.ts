// Ask Plunko, tap-to-ask (founder, 11 Dec 2026: tap-to-ask first, AI chat later). A fixed list of
// questions a saver new to crypto asks, each answered in 2-4 short sentences that stay true for
// today's app. Facts come from the copy modules that already own them, never restated by hand:
//   the fee: PLUNKO_EARNINGS_FEE_PCT (earnings-fee.ts); freeze: FREEZE_EXPLAINER_* (freeze.ts);
//   taking out: NO_PENALTY_LINE and the queue line (take-out.ts); the words: glossary.ts.
// "If Plunko closes" claims only what the app offers: money in the user's own wallet, and, for the
// Coinbase sign-in wallet, Export my account (app/me/export.tsx, shared/export-account.ts): Coinbase's
// secure export copies the key so the saver can import it into Phantom or Solflare, without Plunko.
// "Why dollars and not a CDB": over the last 5 years a CDB earned more in reais; dollars help when
// the real falls. Pure, no React.
import { EXPORT_ROUTE } from "./export-account";
import type { TermId } from "./glossary";
import { FREEZE_EXPLAINER_BODY, FREEZE_EXPLAINER_TITLE } from "./freeze";
import { PLUNKO_EARNINGS_FEE_PCT } from "./earnings-fee";
import { NO_PENALTY_LINE } from "./take-out";
import type { Tr } from "./i18n/catalog";

export interface AskAction {
  label: string;
  /** An in-app route; tests/ask.test.ts checks each one has a screen file. */
  href: string;
}

export interface AskQuestion {
  id: string;
  q: string;
  /** 2-4 short sentences, plain words, 60 words at most. */
  a: string;
  action: AskAction;
  termIds?: readonly TermId[];
}

export const ASK_COPY = Object.freeze({
  title: "Ask Plunko",
  lead: "Tap a question. Plunko answers in plain words.",
  learnTitle: "Learn step by step",
  learnLead: "One small idea at a time, starting with saving for a goal.",
});

/**
 * The cost answer with its fee as {earn} (earnings, taken at withdrawal, PLUNKO_EARNINGS_FEE_PCT),
 * so every language writes the number Plunko charges today.
 */
export const COST_ANSWER =
  "Saving is free; when you take money out, Plunko keeps {earn}% of what it earned. Plunko pays the transfer fee on Solana. To add money you send USDC; the wallet or exchange you send from may charge its own fee.";

function fillFee(text: string): string {
  return text.replace(/\{earn\}/g, String(PLUNKO_EARNINGS_FEE_PCT));
}

export const ASK_QUESTIONS: readonly AskQuestion[] = Object.freeze([
  {
    id: "what-usdc",
    q: "What is USDC?",
    a: "USDC is a digital dollar issued by Circle, a US company. It aims to stay worth US$1. Its price in reais moves with the dollar.",
    action: { label: "Read: What is a stablecoin?", href: "/lesson/what-stablecoin" },
    termIds: ["usdc", "circle"],
  },
  {
    id: "bank",
    q: "Is Plunko a bank?",
    a: "No. Plunko is an app that suggests a plan and shows you every number before you sign. Partners run each regulated piece. The FGC, which covers bank savings, does not cover your digital dollars.",
    action: { label: "See who does what", href: "/who" },
  },
  {
    id: "who-holds",
    q: "Who holds my money?",
    a: "You do. Your money sits in your own wallet, and your wallet signs every move. Plunko never holds your money and can't move it without your approval.",
    action: { label: "See who does what", href: "/who" },
    termIds: ["wallet", "coinbase"],
  },
  {
    id: "lose",
    q: "Can I lose money?",
    a: "Yes. The savings funds lend your dollars, and if borrowers don't pay back, a fund can lose money. The rate shown is the past 90 days; past rates are not a promise. The dollar's price in reais also goes up and down.",
    action: { label: "Try it with pretend money", href: "/simulate" },
    termIds: ["lending", "rate"],
  },
  {
    id: "early",
    q: "What if I need the money early?",
    a: `If you take it out before your date, it stops earning. ${NO_PENALTY_LINE} Money in Higher return can wait in line to come out; Plunko can't say for how long.`,
    action: { label: "See your plan", href: "/plan" },
    termIds: ["queue", "higher"],
  },
  {
    id: "freeze",
    q: "Who can block my money?",
    a: `${FREEZE_EXPLAINER_TITLE} ${FREEZE_EXPLAINER_BODY}`,
    action: { label: "Who can block it?", href: "/freeze" },
    termIds: ["freeze", "circle"],
  },
  {
    id: "cost",
    q: "What does it cost?",
    a: fillFee(COST_ANSWER),
    action: { label: "Add money", href: "/money/add" },
    termIds: ["network-fee"],
  },
  {
    id: "add-money",
    q: "How do I add money?",
    a: "Open Add money and tap Show my wallet address. Send USDC on Solana to that address from another wallet or an exchange. It arrives in your own wallet within seconds.",
    action: { label: "Add money", href: "/money/add" },
    termIds: ["usdc", "address"],
  },
  {
    id: "take-out",
    q: "How do I take money out?",
    a: `Take it out of your savings fund, and it comes back to your wallet, as USDC. ${NO_PENALTY_LINE} Then keep it as dollars or send it to another Solana wallet.`,
    action: { label: "Take it out", href: "/take-out" },
    termIds: ["vault"],
  },
  {
    id: "cdb",
    q: "Why dollars and not a CDB?",
    a: "Over the last 5 years, a CDB earned more in reais than dollars did. If your goal is in reais, on a set date, a CDB can fit better. Dollars help when the real falls, because your savings keep their value in dollars. The dollar's price in reais goes up and down.",
    action: { label: "See your plan", href: "/plan" },
  },
  {
    id: "closes",
    q: "What happens if Plunko closes?",
    a: "Your money stays in your own wallet on Solana, not with Plunko. If you signed in with Phantom, Solflare or the Seeker wallet, it stays in that app. Coinbase, not Plunko, keeps the sign-in wallet. Under Me, Export my account copies its key, so you can open it in Phantom or Solflare without Plunko.",
    action: { label: "Export my account", href: EXPORT_ROUTE },
    termIds: ["wallet", "solana"],
  },
]);

/** The words of one question: what the English catalog gathers and every language fills. */
export interface AskText {
  q: string;
  /** May hold {earn}, Plunko's fee on earnings at withdrawal. */
  a: string;
  action: string;
}

/** Every question's words, keyed by id. The cost answer keeps its {earn}. */
export function askTexts(): Record<string, AskText> {
  const out: Record<string, AskText> = {};
  for (const item of ASK_QUESTIONS) out[item.id] = { q: item.q, a: item.id === "cost" ? COST_ANSWER : item.a, action: item.action.label };
  return out;
}

/** The questions in the screen's language; English (and no `tr`) is ASK_QUESTIONS itself. */
export function askQuestions(tr?: Tr): readonly AskQuestion[] {
  if (!tr || tr.locale === "en") return ASK_QUESTIONS;
  return ASK_QUESTIONS.map((item) => {
    const text = tr.copy.ask.questions[item.id];
    if (!text) return item;
    return { ...item, q: text.q, a: fillFee(text.a), action: { ...item.action, label: text.action } };
  });
}
