// Part 2b of the i18n plan (12 Dec 2026): Add money, Receive, Send, Pot, Track, Take out, the
// Earnings tab, the Home cards and the review screens. One section per area, so each area's
// words sit in their own file; en.ts spreads this object as its last entry.
import { addMoneyEn } from "./addMoney.en";
import { homeEn } from "./home.en";
import { moneyMoveEn } from "./moneyMove.en";
import { reviewEn } from "./review.en";

export const PART2B_EN = { addMoney: addMoneyEn, moneyMove: moneyMoveEn, home: homeEn, review: reviewEn };
