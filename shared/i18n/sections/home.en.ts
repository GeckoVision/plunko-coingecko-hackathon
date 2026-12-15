// Part 2b, the "home" section in English: the Goal tab's cards, the money header, the Earnings tab,
// Me's plan card, the trust badge and credits. The English words live in their own modules; this
// file gathers them into the shape pt-BR and es must fill (Catalog["home"]).
import { CREDIT_COPY } from "../../attribution";
import { CHART_RANGE_COPY } from "../../chart";
import { EARNINGS_COPY, EARNINGS_LINES } from "../../earnings";
import { FREEZE_CARD_COPY } from "../../freeze";
import { FX_COPY, FX_LINES } from "../../fx";
import { GOAL_HOME_COPY, GOAL_UI_COPY } from "../../goal-home";
import { MEMORY_COPY, MEMORY_LINES } from "../../memory";
import { MONEY_HEADER_COPY } from "../../money";
import { ONCHAIN_BADGE_SCREEN_COPY } from "../../onchain-badges";
import { PROFILE_CHART_COPY } from "../../profile-chart";
import { QUICKSTART_COPY, QUICKSTART_STEPS, quickStartProgressLine } from "../../quickstart";
import { SAVINGS_PLAN_COPY } from "../../savings-plan";
import { PART_CAN_LOSE_SHORT } from "../../summary";
import { THIS_WEEK_LINES } from "../../this-week";
import { TRUST_WORDS } from "../../trust-copy";
import { USDC_TODAY_LINES } from "../../usdc-today";

export const homeEn = {
  earnings: { ...EARNINGS_COPY, ...EARNINGS_LINES },
  header: MONEY_HEADER_COPY,
  quickstart: { ...QUICKSTART_COPY, steps: QUICKSTART_STEPS, progress: quickStartProgressLine },
  savingsPlan: SAVINGS_PLAN_COPY,
  goal: GOAL_HOME_COPY,
  goalUi: GOAL_UI_COPY,
  freezeCard: FREEZE_CARD_COPY,
  usdcToday: USDC_TODAY_LINES,
  thisWeek: THIS_WEEK_LINES,
  credits: CREDIT_COPY,
  trust: TRUST_WORDS,
  memory: { ...MEMORY_COPY, ...MEMORY_LINES },
  profileChart: PROFILE_CHART_COPY,
  canLoseShort: PART_CAN_LOSE_SHORT,
  badges: ONCHAIN_BADGE_SCREEN_COPY,
  fx: { ...FX_COPY, ...FX_LINES },
  chartRange: CHART_RANGE_COPY,
};
