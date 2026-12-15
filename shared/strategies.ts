import { HISTORY_DAYS, HISTORY_DISCLAIMER, HISTORY_WINDOWS, historyRatio, windowMove, windowRange } from "./sol-history";

export type StrategyId = "spot" | "curve" | "bidask" | "damm-full" | "damm-range";
export type ScenarioId = "calm" | "slide" | "rally" | "whipsaw";
export type DecisionId = "stay" | "recenter" | "withdraw";

export const SIM_DAYS = HISTORY_DAYS;
export const DECISION_DAY = 15;
export const BIN_COUNT = 21;
export const SIM_AMOUNTS = [100, 500, 1000] as const;
export type SimAmount = (typeof SIM_AMOUNTS)[number];
/** Prices replay a real month of SOL (CoinGecko daily closes); only the tips are modelled. */
export const SIM_DISCLAIMER = HISTORY_DISCLAIMER;

export interface Strategy {
  id: StrategyId;
  family: "DLMM" | "DAMM v2";
  name: string;
  short: string;
  idea: string;
  shapeNote: string;
  effort: "Hands-on" | "Check weekly" | "Set and forget";
  risk: "Higher" | "Medium" | "Lower";
  /** Half-width of the range as a share of today's price. null means full range. */
  halfWidth: number | null;
  icon: "analytics-outline" | "pulse-outline" | "swap-vertical-outline" | "infinite-outline" | "resize-outline";
}

export const STRATEGIES: Strategy[] = [
  {
    id: "spot",
    family: "DLMM",
    name: "Spot",
    short: "Even across every price step",
    idea: "Your coins are spread evenly over every price step (bin) in your range. It stays balanced around today's price.",
    shapeNote: "Flat. Every bin holds the same amount.",
    effort: "Check weekly",
    risk: "Medium",
    halfWidth: 0.15,
    icon: "analytics-outline",
  },
  {
    id: "curve",
    family: "DLMM",
    name: "Curve",
    short: "Most coins right at today's price",
    idea: "Most of your coins sit around the current price and taper off toward the edges. It earns the most tips when prices stay put, and slips out of range fastest when they do not.",
    shapeNote: "A hill. Tall in the middle, thin at the edges.",
    effort: "Hands-on",
    risk: "Higher",
    halfWidth: 0.12,
    icon: "pulse-outline",
  },
  {
    id: "bidask",
    family: "DLMM",
    name: "Bid-Ask",
    short: "Most coins at the edges, like a shopper",
    idea: "The most coins wait at the far edges and the fewest in the middle. It buys more as the price drops and sells more as it rises, a bit like automatic dollar-cost averaging.",
    shapeNote: "A bowl. Thin in the middle, tall at the edges.",
    effort: "Hands-on",
    risk: "Medium",
    halfWidth: 0.25,
    icon: "swap-vertical-outline",
  },
  {
    id: "damm-full",
    family: "DAMM v2",
    name: "Full range",
    short: "Every price, forever",
    idea: "Your coins cover every possible price, from zero to infinity. You never fall out of range, so there is nothing to manage.",
    shapeNote: "No bins. One smooth curve across all prices.",
    effort: "Set and forget",
    risk: "Lower",
    halfWidth: null,
    icon: "infinite-outline",
  },
  {
    id: "damm-range",
    family: "DAMM v2",
    name: "Min / Max range",
    short: "Pick a low and high price",
    idea: "You choose a minimum and maximum price and nothing else. No bins and no shapes. Tighter than full range, so more tips, but you can step out of range.",
    shapeNote: "No bins. One even band between your min and max.",
    effort: "Check weekly",
    risk: "Medium",
    halfWidth: 0.3,
    icon: "resize-outline",
  },
];

export const STRATEGY_BY_ID: Record<StrategyId, Strategy> = Object.fromEntries(
  STRATEGIES.map((s) => [s.id, s]),
) as Record<StrategyId, Strategy>;

export interface Scenario {
  id: ScenarioId;
  label: string;
  icon: "sunny-outline" | "trending-down-outline" | "trending-up-outline" | "pulse-outline";
  headline: string;
  market: string;
  volume: number;
}

/** Each market is a real 30-day SOL window; `market` names its dates and move from the data. */
export const SCENARIOS: Scenario[] = [
  {
    id: "calm",
    label: "Calm",
    icon: "sunny-outline",
    headline: `A quiet month, ${windowRange(HISTORY_WINDOWS.calm)}`,
    market: `${windowMove(HISTORY_WINDOWS.calm)} It never moved more than about 5% from where it started.`,
    volume: 0.6,
  },
  {
    id: "slide",
    label: "Slide",
    icon: "trending-down-outline",
    headline: `A steep fall, ${windowRange(HISTORY_WINDOWS.slide)}`,
    market: `${windowMove(HISTORY_WINDOWS.slide)} Lots of people sold, so there was plenty of trading.`,
    volume: 1.3,
  },
  {
    id: "rally",
    label: "Rally",
    icon: "trending-up-outline",
    headline: `A fast climb, ${windowRange(HISTORY_WINDOWS.rally)}`,
    market: `${windowMove(HISTORY_WINDOWS.rally)} Excited buyers pushed trading up.`,
    volume: 1.4,
  },
  {
    id: "whipsaw",
    label: "Choppy",
    icon: "pulse-outline",
    headline: `Big swings, ${windowRange(HISTORY_WINDOWS.whipsaw)}`,
    market: `${windowMove(HISTORY_WINDOWS.whipsaw)} On the way it dipped about 16% and climbed back. Heavy trading the whole way.`,
    volume: 1.8,
  },
];

export const SCENARIO_BY_ID: Record<ScenarioId, Scenario> = Object.fromEntries(
  SCENARIOS.map((s) => [s.id, s]),
) as Record<ScenarioId, Scenario>;

const clampDay = (d: number) => Math.max(1, Math.min(SIM_DAYS, Math.round(d)));

/** Price of the volatile coin relative to day 1, from the real SOL window for this market. */
export function priceAt(scenario: ScenarioId, dayInput: number): number {
  return historyRatio(scenario, clampDay(dayInput));
}

/** Bin weights for the bar chart, summing to 1. Index 0 is the lowest price. */
export function binWeights(id: StrategyId): number[] {
  const mid = (BIN_COUNT - 1) / 2;
  const raw = Array.from({ length: BIN_COUNT }, (_, i) => {
    const d = Math.abs(i - mid) / mid;
    if (id === "curve") return 0.12 + Math.exp(-Math.pow(d / 0.45, 2));
    if (id === "bidask") return 0.15 + Math.pow(d, 2) * 1.2;
    return 1;
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

/**
 * Bin edges for a ranged shape. Bins are geometric, like real DLMM bins, and the range is
 * [1/(1+w), 1+w], symmetric in log price. That makes every shape start exactly 50/50, so
 * the 50/50 hold line is the hold of the same deposit.
 */
function binEdges(id: StrategyId): number[] | null {
  const w = STRATEGY_BY_ID[id].halfWidth;
  if (w === null) return null;
  const lo = 1 / (1 + w);
  const step = Math.pow((1 + w) / lo, 1 / BIN_COUNT);
  return Array.from({ length: BIN_COUNT + 1 }, (_, k) => lo * Math.pow(step, k));
}

/** Which bin a price falls in, or -1 when it is outside the range. */
export function binIndexFor(id: StrategyId, x: number): number {
  const edges = binEdges(id);
  if (!edges) return -1;
  if (x < edges[0] || x > edges[BIN_COUNT]) return -1;
  const i = Math.floor(Math.log(x / edges[0]) / Math.log(edges[1] / edges[0]));
  return Math.min(BIN_COUNT - 1, Math.max(0, i));
}

interface Parts {
  /** Value held in the volatile coin, in steady-coin terms. */
  base: number;
  /** Value held in the steady coin. */
  quote: number;
}

/** One constant-liquidity band [a, b], scaled so it is worth 1 at x = 1. */
function bandParts(x: number, a: number, b: number): Parts {
  const invSqB = Number.isFinite(b) ? 1 / Math.sqrt(b) : 0;
  const sqA = Math.sqrt(a);
  // Raw base/quote for liquidity 1, then normalise by the value at x = 1 (always > 0 for a < b).
  const raw = (p: number): Parts => {
    if (p <= a) return { base: p * (1 / sqA - invSqB), quote: 0 };
    if (p >= b) return { base: 0, quote: Math.sqrt(b) - sqA };
    return { base: Math.sqrt(p) - p * invSqB, quote: Math.sqrt(p) - sqA };
  };
  const one = raw(1);
  const norm = one.base + one.quote;
  const r = raw(x);
  return { base: r.base / norm, quote: r.quote / norm };
}

/**
 * The shape's value split at relative price x, per unit of starting value. A sum over bins,
 * each weighted by binWeights, so Curve and Bid-Ask move differently from an even band.
 * Min/Max range is one even band (DAMM v2 has no bins); full range is the 50/50 sqrt curve.
 */
export function positionParts(id: StrategyId, x: number): Parts {
  const edges = binEdges(id);
  if (!edges) return { base: Math.sqrt(x) / 2, quote: Math.sqrt(x) / 2 };
  if (id === "damm-range") return bandParts(x, edges[0], edges[BIN_COUNT]);
  const weights = binWeights(id);
  let base = 0;
  let quote = 0;
  for (let i = 0; i < BIN_COUNT; i++) {
    const p = bandParts(x, edges[i], edges[i + 1]);
    base += weights[i] * p.base;
    quote += weights[i] * p.quote;
  }
  return { base, quote };
}

function baseShare(id: StrategyId, x: number): number {
  const p = positionParts(id, x);
  const total = p.base + p.quote;
  return total > 0 ? p.base / total : 0;
}

/** Share of the starting value held in the volatile coin. 0.5 for every shape. */
export function startBaseShare(id: StrategyId): number {
  return baseShare(id, 1);
}

/** Tip multiplier for the active bin, from the same weights the chart draws. Averages 1. */
export function feeBoost(id: StrategyId, bin: number): number {
  if (STRATEGY_BY_ID[id].halfWidth === null || id === "damm-range" || bin < 0) return 1;
  return BIN_COUNT * binWeights(id)[bin];
}

/** Full-range daily tips per unit of volume. Shared with the jar so both screens agree. */
export const FULL_RANGE_DAILY_FEE = 0.0004;
/**
 * Most LPs in a real DLMM pool are concentrated too, so a narrow range earns only a few
 * times what full range does, not the 7 to 17x the liquidity ratio suggests.
 */
const CONCENTRATION_CAP = 3;
/** Cap on any day's tips: about 36% a year in simple terms. Rough, for teaching. */
const MAX_DAILY_FEE = 0.001;
/** Swap fee plus price impact paid when a re-center or withdraw swaps coins. */
export const SWAP_COST = 0.005;

function dailyFeeRate(id: StrategyId, volume: number, x: number): number {
  const ranged = STRATEGY_BY_ID[id].halfWidth !== null;
  const concentration = ranged ? CONCENTRATION_CAP : 1;
  const rate = FULL_RANGE_DAILY_FEE * volume * concentration * feeBoost(id, binIndexFor(id, x));
  return Math.min(MAX_DAILY_FEE, rate);
}

export interface SimDay {
  day: number;
  price: number;
  inRange: boolean;
  fees: number;
  value: number;
  hold: number;
}

export interface SimResult {
  strategy: StrategyId;
  scenario: ScenarioId;
  decision: DecisionId;
  amount: number;
  days: SimDay[];
  finalValue: number;
  fees: number;
  priceEffect: number;
  hold: number;
  vsHold: number;
  inRangeDays: number;
  profit: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function simulate(
  strategy: StrategyId,
  scenario: ScenarioId,
  amount: number,
  decision: DecisionId = "stay",
): SimResult {
  const info = SCENARIO_BY_ID[scenario];
  const edges = binEdges(strategy);
  const canRecenter = edges !== null;
  const lo = edges ? edges[0] : 0;
  const hi = edges ? edges[BIN_COUNT] : Number.POSITIVE_INFINITY;
  const startShare = startBaseShare(strategy);

  let segStartPrice = 1;
  let segStartValue = amount;
  let fees = 0;
  let frozen: number | null = null;
  let inRangeDays = 0;
  const days: SimDay[] = [];

  const valueAt = (price: number) => {
    const p = positionParts(strategy, price / segStartPrice);
    return segStartValue * (p.base + p.quote);
  };

  for (let d = 1; d <= SIM_DAYS; d++) {
    const price = priceAt(scenario, d);
    const hold = amount * (startShare * price + 1 - startShare);

    if (decision === "recenter" && canRecenter && d === DECISION_DAY + 1) {
      const prev = priceAt(scenario, DECISION_DAY);
      const shareNow = baseShare(strategy, prev / segStartPrice);
      // Moving to a fresh 50/50 range swaps the difference, and the swap costs SWAP_COST.
      segStartValue = valueAt(prev) * (1 - SWAP_COST * Math.abs(shareNow - startShare));
      segStartPrice = prev;
    }

    let value: number;
    let inRange = true;
    if (frozen !== null) {
      value = frozen;
      inRange = false;
    } else {
      const x = price / segStartPrice;
      value = valueAt(price);
      inRange = x >= lo && x <= hi;
      if (inRange) {
        inRangeDays += 1;
        // Day 1 is the deposit day: no time has passed, so no tips yet.
        if (d > 1) fees += value * dailyFeeRate(strategy, info.volume, x);
      }
      if (decision === "withdraw" && d === DECISION_DAY) {
        // Selling the volatile part for the steady coin pays SWAP_COST on that part.
        frozen = value * (1 - SWAP_COST * baseShare(strategy, x));
      }
    }
    days.push({
      day: d,
      price,
      inRange,
      fees: round2(fees),
      value: round2(value + fees),
      hold: round2(hold),
    });
  }

  const last = days[days.length - 1];
  const hold = last.hold;
  return {
    strategy,
    scenario,
    decision,
    amount,
    days,
    finalValue: last.value,
    fees: last.fees,
    priceEffect: round2(last.value - last.fees - amount),
    hold,
    vsHold: round2(last.value - hold),
    inRangeDays,
    profit: round2(last.value - amount),
  };
}

export function decisionsFor(strategy: StrategyId): DecisionId[] {
  return STRATEGY_BY_ID[strategy].halfWidth === null ? ["stay", "withdraw"] : ["stay", "recenter", "withdraw"];
}

export interface DecisionInfo {
  id: DecisionId;
  title: string;
  what: string;
}

export function decisionInfo(strategy: StrategyId, id: DecisionId): DecisionInfo {
  const dlmm = STRATEGY_BY_ID[strategy].family === "DLMM";
  if (id === "stay")
    return {
      id,
      title: "Stay put",
      what:
        STRATEGY_BY_ID[strategy].halfWidth === null
          ? "Do nothing. Your coins keep covering every price and keep earning tips."
          : "Do nothing. While the price stays inside your range you earn tips. If it leaves, the earning stops until it comes back.",
    };
  if (id === "recenter")
    return {
      id,
      title: dlmm ? "Re-center the bins" : "Move my min and max",
      what: dlmm
        ? "Pull your coins out and place them again around the new price. You lock in any loss so far, but you are earning again."
        : "Close the position and reopen it with a new min and max around today's price. You lock in any loss so far, but you are earning again.",
    };
  return {
    id,
    title: "Withdraw to the steady coin",
    what: "Take everything out and keep it in the steady coin. Tips stop and your value stops moving, up or down.",
  };
}

/**
 * What each shape did in each real month when left alone. Past tense and mechanism only;
 * tests/strategies.test.ts checks each line against the replay so the words match the data.
 */
export const WHAT_HAPPENED: Record<ScenarioId, Record<StrategyId, string>> = {
  calm: {
    spot: "The price stayed near the middle of the bins, so tips built up steadily.",
    curve: "The price stayed on the tall middle of the hill, so Curve kept collecting tips there.",
    bidask: "Little happened at the edges while the price sat still, so tips stayed small.",
    "damm-full": "It covered every price, so it never left range, and it earned a small share of tips.",
    "damm-range": "The price stayed inside the band, so it earned tips all month.",
  },
  slide: {
    spot: "The price dropped below the bins; tips stopped while it stayed there.",
    curve: "The narrow hill fell out of range in the first week; tips stopped.",
    bidask: "It kept buying as the price fell, so it ended up holding more of this coin.",
    "damm-full": "It never left range, so tips kept coming while the price fell.",
    "damm-range": "The price dropped below the range; tips stopped while it stayed there.",
  },
  rally: {
    spot: "The price climbed past the top bin, leaving only the steady coin; tips stopped.",
    curve: "The price climbed past the top of the hill; the coin was sold on the way up and tips stopped.",
    bidask: "It sold more as the price rose. Tips faded once the price passed the top edge.",
    "damm-full": "Full range kept earning the whole way up.",
    "damm-range": "The price passed the max; above it the position held only the steady coin and tips stopped.",
  },
  whipsaw: {
    spot: "An early dip carried the price below the bins for a few days; tips paused, then came back.",
    curve: "The early dip pulled the price off the hill for a few days; tips paused, then came back.",
    bidask: "Its wide edges held the dip and the recovery, so it stayed in range all month.",
    "damm-full": "Steady and simple. Lower tips, and nothing to manage.",
    "damm-range": "The band was wide enough to hold every swing in this run, so tips kept coming.",
  },
};

/** A measured fact from the run, in place of a grade: how many days it stayed in range. */
export function rangeFact(result: SimResult, upTo: number = SIM_DAYS): string {
  const days = result.days.slice(0, clampDay(upTo));
  const inRange = days.filter((d) => d.inRange).length;
  const firstOut = days.find((d) => !d.inRange);
  const base = `In range ${inRange} of ${days.length} days`;
  return firstOut && inRange > 0 ? `${base}. Left range on day ${firstOut.day}` : base;
}

export interface Moment {
  title: string;
  body: string;
}

const CHOICES_LINE = "A person in this spot could stay, move the range, or withdraw. Below is what each led to in this run.";

/** What Plunko says at the start, at the decision point, and at the end. */
export function momentFor(scenario: ScenarioId, strategy: StrategyId, day: number, result: SimResult): Moment {
  const info = SCENARIO_BY_ID[scenario];
  const d = result.days[clampDay(day) - 1];
  if (day <= 1)
    return {
      title: "Day 1. " + info.headline,
      body: `${info.market} Watch what this shape does.`,
    };
  if (day < DECISION_DAY)
    return {
      title: `Day ${day}. Watching`,
      body: d.inRange
        ? `The price is ${pct(d.price)} from the start and still inside your range, so tips are coming in.`
        : `The price is ${pct(d.price)} from the start and outside your range. Tips have paused.`,
    };
  if (day === DECISION_DAY)
    return {
      title: `Day ${DECISION_DAY}. A choice`,
      body: d.inRange
        ? `Halfway. Price is ${pct(d.price)} from the start and you are still in range. ${CHOICES_LINE}`
        : `Halfway. Price is ${pct(d.price)} from the start and you have stepped out of range. ${CHOICES_LINE}`,
    };
  if (day < SIM_DAYS)
    return {
      title: `Day ${day}. After your choice`,
      body: d.inRange
        ? "You are earning tips on your current choice."
        : "Nothing is earning right now. This is the cost of that choice.",
    };
  return {
    title: "Day 30. How it went",
    body: summary(result),
  };
}

export function summary(r: SimResult): string {
  const diff = r.vsHold;
  const base = `You put in $${r.amount}, ended with $${r.finalValue.toFixed(2)}, and collected $${r.fees.toFixed(2)} in tips.`;
  if (Math.abs(diff) < 0.5) return `${base} That is about the same as holding the two coins.`;
  return diff > 0
    ? `${base} That beat just holding by $${diff.toFixed(2)}.`
    : `${base} Holding would have been ahead by $${Math.abs(diff).toFixed(2)}.`;
}

function pct(price: number) {
  const p = (price - 1) * 100;
  return `${p >= 0 ? "+" : "-"}${Math.abs(p).toFixed(0)}%`;
}

export interface ComparisonRow {
  strategy: Strategy;
  result: SimResult;
  whatHappened: string;
}

/** Every strategy in menu order. Never ranked by result: a ranking reads as a pick. */
export function compareAll(scenario: ScenarioId, amount: number, decision: DecisionId = "stay"): ComparisonRow[] {
  return STRATEGIES.map((strategy) => {
    const allowed = decisionsFor(strategy.id).includes(decision) ? decision : "stay";
    return {
      strategy,
      result: simulate(strategy.id, scenario, amount, allowed),
      whatHappened: WHAT_HAPPENED[scenario][strategy.id],
    };
  });
}

export const FEATURE_TABLE: { feature: string; dlmm: string; damm: string }[] = [
  { feature: "Liquidity shapes", dlmm: "Spot, Curve, Bid-Ask", damm: "None. One even curve." },
  { feature: "Price boundaries", dlmm: "Discrete price bins", damm: "Full range, or a simple min and max" },
  { feature: "Management", dlmm: "Active re-centering", damm: "Passive, low maintenance" },
  { feature: "Position token", dlmm: "Non-transferable program account", damm: "Transferable Token-2022 NFT" },
];

export const DAMM_FEE_MODES = ["Base + Quote", "Quote only", "Quote + Compounding"];
