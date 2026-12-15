// Summary first (founder, 9 Dec 2026: "really informative, but too much text. Summary first, and
// a button: Details."). A card on the path shows one headline, one number and one short line;
// everything else sits behind one "Details" disclosure, closed by default. These are the shared
// words and the limits a test holds the summaries to.
//
// Never behind Details: the withdrawal-queue warning and its tick before a higher-yield deposit,
// the amount and destination on a review before signing, the deposit banners, "Nothing was sent"
// refusals, and the wallet the money goes to.

export const DETAILS_TITLE = "Details";

/** The most words a card's visible body may carry, and the most one summary line may. */
export const SUMMARY_MAX_WORDS = 20;
/** About three lines of 13 px text at phone width. */
export const SUMMARY_MAX_CHARS = 130;

/** The one line every plan part keeps in sight, so the risk is never only behind a tap. */
export const PART_CAN_LOSE = "Can lose money. See how in Details.";

/** The same fact on a profile card, where the detail is one tap away on the profile's own page. */
export const PART_CAN_LOSE_SHORT = "Can lose money.";

/**
 * First-level cards on the new screens (founder, 9 Dec 2026 evening): a headline, one number and
 * one line of about 12 words. A test holds each new line to this.
 */
export const FIRST_LEVEL_MAX_WORDS = 14;

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** True when a summary line fits the rule. */
export function fitsSummary(text: string): boolean {
  return wordCount(text) <= SUMMARY_MAX_WORDS && text.length <= SUMMARY_MAX_CHARS;
}
