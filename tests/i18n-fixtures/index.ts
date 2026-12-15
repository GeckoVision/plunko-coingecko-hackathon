// The part 2b sections' fixtures (and later areas'), merged, so each area keeps its own file.
import * as account from "./account";
import * as addMoney from "./addMoney";
import * as home from "./home";
import * as moneyMove from "./moneyMove";
import * as parts from "./parts";
import * as review from "./review";

const AREAS = [addMoney, moneyMove, home, review, account, parts];

export const PART2B_FIXTURES: Record<string, unknown[]> = Object.assign({}, ...AREAS.map((a) => a.FIXTURES));

export const PART2B_SAME_AS_ENGLISH: Record<"pt-BR" | "es", readonly string[]> = {
  "pt-BR": AREAS.flatMap((a) => a.SAME_AS_ENGLISH["pt-BR"]),
  es: AREAS.flatMap((a) => a.SAME_AS_ENGLISH.es),
};
