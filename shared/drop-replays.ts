// Practice replays for the "When the price drops" lessons. Every input is a real, dated
// series bundled in shared/data/drop-replays.json; the maths here is pure and deterministic,
// so a lesson shows the same numbers on every device and tests can check them by hand.
import data from "./data/drop-replays.json";

export interface DropData {
  dataset: "kobby-drop-replays";
  fetchedAt: string;
  sources: { label: string; url: string }[];
  /** SOL daily closes, oldest first. t is a UTC day (YYYY-MM-DD). */
  solDaily: { t: string[]; usd: number[]; brl: number[] };
  pool: {
    address: string;
    binStep: number;
    baseFeePct: number;
    /** Median pool value per bin within 34 bins of the price, read once at fetchedAt. */
    perBinUsd: number;
    /** Hourly rows: [unix seconds, high, low, close, fees to LPs in USD]. */
    hours: [number, number, number, number, number][];
  };
  kamino: { solSupplyPct: number; solBorrowPct: number; usdcBorrowPct: number };
  jitoApyPct: number;
}

export const DROP: DropData = data as DropData;

// ---------- 1. All at once vs a little every week ----------

export interface WeeklyRow {
  start: string;
  allAtOnce: number;
  weekly: number;
}

/** amount bought on day `start` vs split in `weeks` equal buys, 7 days apart; valued on the last day. */
export function weeklyVsLump(
  prices: number[],
  days: string[],
  start: number,
  amount: number,
  weeks: number,
): WeeklyRow {
  if (start + 7 * (weeks - 1) >= prices.length)
    throw new RangeError("not enough days after start");
  const last = prices[prices.length - 1];
  const slice = amount / weeks;
  let coins = 0;
  for (let k = 0; k < weeks; k++) coins += slice / prices[start + 7 * k];
  return {
    start: days[start],
    allAtOnce: (amount / prices[start]) * last,
    weekly: coins * last,
  };
}

export function weeklyTable(amount = 1000, weeks = 8, every = 60): WeeklyRow[] {
  const { brl, t } = DROP.solDaily;
  const rows: WeeklyRow[] = [];
  for (let s = 0; s + 7 * (weeks - 1) < brl.length - 1; s += every)
    rows.push(weeklyVsLump(brl, t, s, amount, weeks));
  return rows;
}

// ---------- 2. Borrowing dollars to buy more SOL ----------

export interface LeverageResult {
  start: string;
  /** Day the loan first reached the liquidation line, or null. */
  liquidatedOn: string | null;
  /** Value on the last day in reais (0 once liquidated). */
  endBrl: number;
  solOnlyBrl: number;
}

export const LEVERAGE_ASSUMPTIONS = { interestPct: 5, liquidationLtv: 0.75 };

/**
 * Starts with `amountBrl` of your own money, borrows dollars so the position holds `lev` times
 * that in SOL, and checks the loan against the SOL every daily close. The dollar loan grows at
 * the interest rate; reais convert at each day's SOL/BRL over SOL/USD.
 */
export function leverageReplay(
  start: number,
  lev = 1.5,
  amountBrl = 1000,
  a = LEVERAGE_ASSUMPTIONS,
): LeverageResult {
  const { usd, brl, t } = DROP.solDaily;
  const fx = (i: number) => brl[i] / usd[i];
  const equityUsd = amountBrl / fx(start);
  const sol = (lev * equityUsd) / usd[start];
  let debt = (lev - 1) * equityUsd;
  const last = usd.length - 1;
  const solOnlyBrl = (amountBrl / brl[start]) * brl[last];
  for (let i = start; i <= last; i++) {
    if (i > start) debt *= 1 + a.interestPct / 100 / 365;
    if (debt / (sol * usd[i]) >= a.liquidationLtv)
      return { start: t[start], liquidatedOn: t[i], endBrl: 0, solOnlyBrl };
  }
  return {
    start: t[start],
    liquidatedOn: null,
    endBrl: (sol * usd[last] - debt) * fx(last),
    solOnlyBrl,
  };
}

/** The fall from the starting price that puts the loan on the liquidation line (interest ignored). */
export function fallToLiquidation(
  lev: number,
  ltv = LEVERAGE_ASSUMPTIONS.liquidationLtv,
): number {
  return 1 - (lev - 1) / lev / ltv;
}

export function leverageTable(lev = 1.5, every = 60): LeverageResult[] {
  const out: LeverageResult[] = [];
  for (let s = 0; s < DROP.solDaily.usd.length - 30; s += every)
    out.push(leverageReplay(s, lev));
  return out;
}

// ---------- 3. A SOL/USDC pool in a falling month ----------

export interface PoolResult {
  value: number;
  tips: number;
  hoursInRange: number;
  moves: number;
}

export const POOL_BINS = 69;
/** Swap cost when moving a range: the pool fee on the half that is swapped. */
export const MOVE_COST_SHARE = 0.5;

/**
 * Spreads `amount` evenly over 69 bins centred on the first hour's price. A bin above the price
 * holds SOL bought at its own price; a bin below holds dollars. Tips are the pool's real hourly
 * LP fees times the share of the hour spent inside the range times our bin value over the pool's
 * bin value. `moveAfterHours` re-centres once the close has sat outside for that many hours.
 */
export function poolReplay(
  amount = 100,
  moveAfterHours: number | null = null,
): PoolResult {
  const { hours, binStep, perBinUsd, baseFeePct } = DROP.pool;
  const step = binStep / 10_000;
  const make = (p: number, cap: number) => ({
    bins: Array.from(
      { length: POOL_BINS },
      (_, k) => p * (1 + step) ** (k - (POOL_BINS - 1) / 2),
    ),
    perBin: cap / POOL_BINS,
  });
  const valueAt = (bins: number[], perBin: number, price: number) =>
    bins.reduce(
      (sum, b) => sum + (b >= price ? (perBin / b) * price : perBin),
      0,
    );

  let { bins, perBin } = make(hours[0][3], amount);
  let tips = 0;
  let inRange = 0;
  let outFor = 0;
  let moves = 0;
  for (const [, high, low, close, lpFees] of hours) {
    const lo = bins[0];
    const hi = bins[bins.length - 1];
    const overlap = Math.max(0, Math.min(high, hi) - Math.max(low, lo));
    const share =
      high > low ? overlap / (high - low) : low >= lo && low <= hi ? 1 : 0;
    if (share > 0) inRange++;
    tips += lpFees * share * (perBin / perBinUsd);
    outFor = close < lo || close > hi ? outFor + 1 : 0;
    if (moveAfterHours !== null && outFor > moveAfterHours) {
      const cap = valueAt(bins, perBin, close);
      ({ bins, perBin } = make(
        close,
        cap * (1 - (MOVE_COST_SHARE * baseFeePct) / 100),
      ));
      moves++;
      outFor = 0;
    }
  }
  const last = hours[hours.length - 1][3];
  return {
    value: valueAt(bins, perBin, last),
    tips,
    hoursInRange: inRange,
    moves,
  };
}

/** What the starting coins would be worth without the pool. */
export function poolHoldValue(amount = 100): number {
  const { hours, binStep } = DROP.pool;
  const p0 = hours[0][3];
  const step = binStep / 10_000;
  let sol = 0;
  let usd = 0;
  for (let k = 0; k < POOL_BINS; k++) {
    const b = p0 * (1 + step) ** (k - (POOL_BINS - 1) / 2);
    if (b >= p0) sol += amount / POOL_BINS / b;
    else usd += amount / POOL_BINS;
  }
  return sol * hours[hours.length - 1][3] + usd;
}

// ---------- 3b. A dollars-only Bid-Ask position below the price ----------

export interface BidAskResult {
  start: string;
  startPrice: number;
  /** Average price paid for the SOL the position bought, or null if it bought none. */
  avgBuy: number | null;
  /** Value on the last hour, tips included. */
  end: number;
  tips: number;
  /** The same dollars spent on SOL at the start hour. */
  solAtStart: number;
}

/**
 * Puts `amount` dollars in the 69 bins just below the start hour's close, more in the lower bins
 * (bin i gets i parts). A bin turns into SOL at its own price once the price is below it, and back
 * into dollars if the price climbs over it again, so the end state depends only on the last price.
 */
export function bidAskReplay(startHour: number, amount = 20): BidAskResult {
  const { hours, binStep, perBinUsd } = DROP.pool;
  if (startHour < 0 || startHour >= hours.length)
    throw new RangeError("start hour outside the data");
  const step = binStep / 10_000;
  const p0 = hours[startHour][3];
  const parts = (POOL_BINS * (POOL_BINS + 1)) / 2;
  const bins = Array.from({ length: POOL_BINS }, (_, i) => ({
    price: p0 * (1 + step) ** -(i + 1),
    dollars: (amount * (i + 1)) / parts,
  }));
  const lo = bins[bins.length - 1].price;
  const hi = bins[0].price;
  let tips = 0;
  let lowest = Infinity;
  for (const [, high, low, , lpFees] of hours.slice(startHour)) {
    const overlap = Math.max(0, Math.min(high, hi) - Math.max(low, lo));
    if (high > low)
      tips +=
        lpFees * (overlap / (high - low)) * (amount / POOL_BINS / perBinUsd);
    lowest = Math.min(lowest, low);
  }
  const last = hours[hours.length - 1][3];
  const end =
    bins.reduce(
      (sum, b) =>
        sum + (b.price >= last ? (b.dollars / b.price) * last : b.dollars),
      0,
    ) + tips;
  const touched = bins.filter((b) => b.price >= lowest);
  const coins = touched.reduce((sum, b) => sum + b.dollars / b.price, 0);
  const spent = touched.reduce((sum, b) => sum + b.dollars, 0);
  return {
    start: new Date(hours[startHour][0] * 1000).toISOString().slice(0, 10),
    startPrice: p0,
    avgBuy: coins > 0 ? spent / coins : null,
    end,
    tips,
    solAtStart: (amount / p0) * last,
  };
}

/** Start hours for the lesson: weekly from the first hour, plus the month's lowest close. */
export function bidAskStarts(): number[] {
  const { hours } = DROP.pool;
  const starts: number[] = [];
  for (let h = 0; h < hours.length - 24; h += 168) starts.push(h);
  let low = 0;
  hours.forEach((r, i) => {
    if (r[3] < hours[low][3]) low = i;
  });
  if (starts.includes(low)) return starts;
  // Weekly starts are already in order; slot the low in place.
  return [...starts.filter((h) => h < low), low, ...starts.filter((h) => h > low)];
}

// ---------- 4. Where bigger rates on SOL come from ----------

/** Looping staked SOL: stake yield on the whole stack minus SOL borrow cost on the borrowed part. */
export function loopPct(
  times: number,
  stakePct = DROP.jitoApyPct,
  borrowPct = DROP.kamino.solBorrowPct,
): number {
  return stakePct + (times - 1) * (stakePct - borrowPct);
}

// ---------- formatting shared by the lessons ----------

export function shortDay(day: string): string {
  const [y, m, d] = day.split("-");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${Number(d)} ${months[Number(m) - 1]} ${y.slice(2)}`;
}

export const brl = (n: number) => `R$${Math.round(n).toLocaleString("en-US")}`;
export const usd = (n: number) => `$${n.toFixed(2)}`;
