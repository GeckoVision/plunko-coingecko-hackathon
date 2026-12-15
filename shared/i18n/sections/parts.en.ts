// The plan parts in English (13 Dec 2026): each part's prose, rate line, verdict, answers and
// "instant now" lines, the profile's reasons and the higher part's wait line. The words live in
// shared/plan.ts and shared/mix.ts next to the helpers that speak them; this file only gathers them.
import { MIX_WAIT_WORDS } from "../../mix";
import { PART_WORDS } from "../../plan";

export const PARTS_EN = {
  parts: { ...PART_WORDS, wait: MIX_WAIT_WORDS },
};
