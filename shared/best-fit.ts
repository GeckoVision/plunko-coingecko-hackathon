// Plunko's best fit for a goal (founder ruling, 8 Dec 2026: Plunko advises the best fit; the user
// still chooses, and the user's own wallet signs). Pure: the same goal always gets the same pick.
//
// The rule, from the measured comparison in research note 23 (BCB data, Jan 2006 to Nov 2026):
// in reais over 1 to 3 years, a CDB at 100% of CDI and dollars earning 4% came out ahead about
// half the time each, but the CDB result is known in advance while the dollar one swings up to
// 30 points a year. So a goal spent in reais within 3 years gets the CDB; a long goal from someone
// calm about drops gets dollars, which protect against the real falling. CDB and FII exist only in
// Brazil, so they appear only for goals in reais. Pools are never the pick: they are for learning.
import type { Currency, OptionSource, SavingOptionId } from "./goals";

export type RiskFeeling = "calm" | "curious" | "nervous";
export type ComparisonId = "cdb" | "fii";
export type FitId = SavingOptionId | ComparisonId;

export interface FitInput {
  currency: Currency;
  /** Whole months to the goal; null when the user has no date yet. */
  months: number | null;
  /**
   * How a drop would feel. The question left the path on 9 Dec 2026 (the profile replaced it), so
   * the app never passes it; the rule below still reads it for a caller that does.
   */
  feeling?: RiskFeeling | null;
}

export interface BestFit {
  pick: FitId;
  /** Short reasons, in order, each tied to something the user told Plunko. */
  why: string[];
  /** Other options worth a look for this goal, never including the pick. */
  alsoLook: FitId[];
}

/** Brazil's CDI over the last 12 months, read from the central bank's own series. */
export const CDI_LAST_12M = {
  /** Compounded from SGS 4391 monthly values, Dec 2025 to Nov 2026. */
  grossPct: 14.14,
  window: "Dec 2025 to Nov 2026",
  source: {
    label: "Data provided by Banco Central do Brasil (CDI, SGS 4391)",
    url: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.4391/dados/ultimos/12?formato=json",
    at: "2026-12-08T22:00:00Z",
  } satisfies OptionSource,
} as const;

/** The income-tax table for CDBs: the rate falls the longer the money stays. */
export const CDB_IR_TABLE: readonly { upToMonths: number | null; ratePct: number; label: string }[] = Object.freeze([
  { upToMonths: 6, ratePct: 22.5, label: "up to 6 months" },
  { upToMonths: 12, ratePct: 20, label: "6 to 12 months" },
  { upToMonths: 24, ratePct: 17.5, label: "1 to 2 years" },
  { upToMonths: null, ratePct: 15, label: "over 2 years" },
]);

export function cdbTaxRate(months: number): number {
  const row = CDB_IR_TABLE.find((r) => r.upToMonths !== null && months <= r.upToMonths);
  return (row ?? CDB_IR_TABLE[CDB_IR_TABLE.length - 1]).ratePct;
}

/** CDI gross after the income tax for a hold of `months`, as a yearly percent. */
export function cdbNetPct(months: number, grossPct: number = CDI_LAST_12M.grossPct): number {
  return Math.round(grossPct * (1 - cdbTaxRate(months) / 100) * 10) / 10;
}

export interface Comparison {
  id: ComparisonId;
  title: string;
  where: string;
  riskWords: string;
  rate: string;
  whoPays: string;
  howLose: string;
  takeOut: string;
  tax: string;
  sources: OptionSource[];
}

function pct(v: number): string {
  return `${v.toFixed(1)}%`;
}

/** The two Brazil-only places a saver in reais already has, with the same three answers. */
export function comparisons(): Comparison[] {
  const gross = CDI_LAST_12M.grossPct;
  return [
    {
      id: "cdb",
      title: "CDB at 100% of CDI",
      where: "At your bank (Nubank, Inter, Mercado Pago, PicPay and others). Not in Plunko.",
      riskWords: "Lower risk, result known in reais",
      rate: `${pct(gross)} a year before tax (CDI, ${CDI_LAST_12M.window}). After tax: ${pct(cdbNetPct(6))} if you take it out within 6 months, up to ${pct(cdbNetPct(25))} after 2 years.`,
      whoPays: "The bank borrows your money and pays you the CDI rate.",
      howLose:
        "Hard to lose in reais: the FGC covers up to R$250,000 per bank. Income tax comes out when you withdraw, and a withdrawal within 30 days also pays IOF. Boosted rates above 100% often stop above R$5,000.",
      takeOut: "Daily-liquidity CDBs: usually yes, but some only pay out on business days. Check the box says daily liquidity.",
      tax: CDB_IR_TABLE.map((r) => `${r.ratePct}% ${r.label}`).join(", "),
      sources: [CDI_LAST_12M.source],
    },
    {
      id: "fii",
      title: "Real estate funds (FIIs)",
      where: "At your broker, on the B3 exchange. Not in Plunko.",
      riskWords: "Medium risk, price can fall",
      rate: "Monthly payouts that vary by fund. Check each fund's payout over the last 12 months at your broker.",
      whoPays: "Tenants pay rent, or borrowers pay interest, to the fund, which passes most of it to holders each month.",
      howLose:
        "The fund's price on the exchange can fall, as many did when interest rates rose. Empty buildings or tenants who stop paying cut the payout. No FGC.",
      takeOut: "You sell on the exchange during trading hours, at that day's price; the money arrives two business days later.",
      tax: "Monthly payouts are free of income tax for individuals, under the fund's conditions. A profit when you sell is taxed 20%.",
      sources: [],
    },
  ];
}

function withoutPick(ids: FitId[], pick: FitId): FitId[] {
  return ids.filter((id) => id !== pick);
}

export function bestFit({ currency, months, feeling }: FitInput): BestFit {
  const calm = feeling === "calm";
  const nervous = feeling === "nervous";

  if (currency === "BRL") {
    const long = months !== null && months > 36;
    if (long && calm) {
      return {
        pick: "lend",
        why: [
          "Your goal is more than 3 years away and you said you can wait through drops.",
          "Keeping it in dollars protects you if the real loses value. Since 2006, over 5-year spans, dollars earning 4% came out ahead of a CDB at 100% of CDI about 2 times in 3.",
          "Lending earns interest on those dollars instead of leaving them idle.",
        ],
        alsoLook: withoutPick(["cdb", "fii", "sol"], "lend"),
      };
    }
    return {
      pick: "cdb",
      why: [
        months === null
          ? "Your goal is in reais and has no date yet, so you may need the money any time."
          : `Your goal is in reais and ${months <= 36 ? "comes within 3 years" : "is far off"}.`,
        `A CDB at 100% of CDI tells you in advance what you will have: about ${pct(cdbNetPct(months ?? 6))} a year after tax.`,
        nervous
          ? "You said drops make you nervous. A CDB does not drop in reais; dollars can move 30% in a year."
          : "Dollars came out ahead only about half the time over 1 to 3 years since 2006, with swings of up to 30% a year.",
      ],
      alsoLook: calm ? ["fii", "lend"] : ["lend", "fii"],
    };
  }

  if (months !== null && months < 1) {
    return {
      pick: "keep",
      why: ["Your goal is this month, so keeping the money ready matters more than a little interest."],
      alsoLook: ["lend"],
    };
  }

  const euro =
    currency === "EUR" ? ["USDC follows the dollar, so in euros it also moves with the euro-dollar rate."] : [];
  if (months !== null && months >= 24 && calm) {
    return {
      pick: "sol",
      why: [
        "Your goal is at least 2 years away and you said you can wait through drops.",
        "Staked SOL has earned more than lending, but its dollar value can fall a lot along the way.",
        ...euro,
      ],
      alsoLook: ["lend", "keep"],
    };
  }
  return {
    pick: "lend",
    why: [
      `Your goal is in ${currency === "USD" ? "dollars" : "euros"}${months === null ? "" : ` and ${months} ${months === 1 ? "month" : "months"} away`}.`,
      "Lending USDC earns interest and keeps it in dollars, and you can usually take it out the same day.",
      ...(nervous ? ["You said drops make you nervous: lent USDC does not move with crypto prices."] : []),
      ...euro,
    ],
    alsoLook: ["keep", "sol"],
  };
}

export const FIT_TITLES: Record<FitId, string> = {
  keep: "Keep it",
  lend: "Lend your dollars",
  sol: "Grow with SOL",
  pools: "Pools",
  cdb: "CDB at 100% of CDI",
  fii: "Real estate funds (FIIs)",
};

export function isComparison(id: FitId): id is ComparisonId {
  return id === "cdb" || id === "fii";
}

// ---- the plan: a split across the four places the hackathon app offers ----------------------
// Founder scope, 9 Dec 2026: few options. Keep (USDC), one on-chain USDC vault, one higher-yield
// USDC vault with its risks spelled out, and JitoSOL. Vaults chosen in research note 24 (Kamino
// API, 9 Dec): Steakhouse USDC passes every rule; RWA USDC is the higher-yield pick.

export type PlanPartId = "keep" | "steady" | "higher" | "jitosol";

export interface PlanPart {
  id: PlanPartId;
  title: string;
  /** The id the backtest service understands (kobby.backtest). */
  backtestId: string;
  rate: string;
  /**
   * Who runs the vault, in one factual line; null for a part nobody runs. The firm's name is the
   * one Kamino's own vault list gives (checked 9 Dec 2026, GET /kvaults/vaults): the steady vault
   * is named "Steakhouse USDC", and the higher-yield vault shares its admin keys with the vaults
   * Kamino names "RockawayX".
   */
  runBy: string | null;
  whoPays: string;
  howLose: string;
  takeOut: string;
  source: OptionSource;
}

export const PLAN_PARTS: readonly PlanPart[] = Object.freeze([
  {
    id: "keep",
    title: "Keep it (USDC)",
    backtestId: "keep",
    rate: "0%",
    runBy: null,
    whoPays: "Nobody. It stays a dollar.",
    howLose: "It does not grow, and USDC could lose its link to the dollar.",
    takeOut: "Yes, any time.",
    source: { label: "USDC", url: "https://www.coingecko.com/en/coins/usdc", at: "2026-12-09T04:00:00Z" },
  },
  {
    id: "steady",
    title: "Steakhouse USDC vault (Kamino)",
    backtestId: "kvault:HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E",
    rate: "about 4.1% a year over the last 12 months; changes every day",
    runBy: "Run by Steakhouse Financial, a firm that chooses which Kamino lending pools the vault uses.",
    whoPays:
      "People who borrow USDC against SOL and BTC pay interest. The vault's manager spreads it across Kamino lending pools and keeps 5% of the earnings.",
    howLose:
      "A hack, or loans left unpaid if SOL or BTC crash too fast. When almost all the USDC is lent out, withdrawals wait.",
    takeOut: "Usually the same day. It has not had a withdrawal queue in 617 days.",
    source: {
      label: "Data provided by Kamino",
      url: "https://api.kamino.finance/kvaults/vaults/HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E/metrics",
      at: "2026-12-09T04:00:00Z",
    },
  },
  {
    id: "higher",
    title: "Real-world loans USDC vault (Kamino)",
    backtestId: "kvault:DWSXb18xZApz29vnQpgR2m6MynCT7PznaXt7Ut7M7KaP",
    rate: "about 6.1% a year over the last 90 days; changes every day",
    runBy: "Run by RockawayX, a firm that chooses which real-world-loan pools the vault uses.",
    whoPays:
      "Companies that borrow against real-world assets pay interest. RockawayX manages the vault, and the vault keeps 5% of the earnings.",
    howLose:
      "Those borrowers, or the assets behind them, can fail outside the blockchain. About 95% is lent out, so withdrawals can wait in a queue until loans are repaid. The vault is under a year old.",
    takeOut:
      "Not always, and not today: almost all of it is lent out, so a withdrawal waits in a queue until borrowers repay or new deposits arrive.",
    source: {
      label: "Data provided by Kamino",
      url: "https://api.kamino.finance/kvaults/vaults/DWSXb18xZApz29vnQpgR2m6MynCT7PznaXt7Ut7M7KaP/metrics",
      at: "2026-12-09T04:00:00Z",
    },
  },
  {
    id: "jitosol",
    title: "JitoSOL (staked SOL)",
    backtestId: "coingecko:jito-staked-sol",
    rate: "about 5% a year in SOL; its dollar value follows SOL's price",
    runBy: null,
    whoPays: "Solana pays new SOL to people who stake it to help run the network, plus fees from traders.",
    howLose: "SOL's price can fall a lot: it fell about 40% between September and December 2026.",
    takeOut: "You can swap it back any time at that day's price, which may be lower.",
    source: { label: "Data provided by CoinGecko", url: "https://www.coingecko.com/en/coins/jito-staked-sol?utm_source=plunko&utm_medium=referral", at: "2026-12-09T04:00:00Z" },
  },
] as PlanPart[]);

export interface Split {
  parts: { id: PlanPartId; pct: number }[];
  why: string;
}

// ---- the higher-yield share ----------------------------------------------------------------
// Founder ruling, 9 Dec 2026 (morning): the higher-yield share was capped at 50%, chosen from
// presets of 0, 30 and 50. Founder ruling, 9 Dec 2026 (evening): the presets became three
// profiles (shared/profiles.ts) and the cap was lifted for Aggressive only, which holds 100% in
// the higher-yield vault. Conservative holds 0% and Balanced 50%; nothing else exists.

/** The most of the vault money the higher-yield vault may hold: 100%, Aggressive only. */
export const MAX_HIGHER_PCT = 100;

/** The share of a split held in the two dollar vaults (steady + higher), in whole percent. */
export function vaultSharePct(split: Split): number {
  return split.parts.filter((p) => p.id === "steady" || p.id === "higher").reduce((sum, p) => sum + p.pct, 0);
}

/** The higher-yield share of a split's vault money, rounded to a whole percent (0 when it has none). */
export function higherPctOf(split: Split): number {
  const vault = vaultSharePct(split);
  const higher = split.parts.find((p) => p.id === "higher")?.pct ?? 0;
  return vault > 0 ? Math.round((higher / vault) * 100) : 0;
}

export const PLAN_PART_IDS = Object.freeze(["keep", "steady", "higher", "jitosol"] as const);

/**
 * How much each part can lose, lowest first: USDC held as is, the Steakhouse vault, the
 * real-world loans vault, then JitoSOL. The plan's riskiest part is the last of its parts in this
 * order, computed here so no screen and no model has to guess it.
 */
export const PART_RISK_ORDER: readonly PlanPartId[] = PLAN_PART_IDS;

/** Each part's risk in words, in the same order. */
export const PART_RISK_LEVEL: Record<PlanPartId, "lowest" | "low" | "medium" | "high"> = {
  keep: "lowest",
  steady: "low",
  higher: "medium",
  jitosol: "high",
};

/** The riskiest of the given parts, by PART_RISK_ORDER. */
export function riskiestPartId(ids: readonly PlanPartId[]): PlanPartId {
  if (ids.length === 0) throw new Error("A plan has at least one part.");
  return ids.reduce((top, id) => (PART_RISK_ORDER.indexOf(id) > PART_RISK_ORDER.indexOf(top) ? id : top));
}

export function planPart(id: PlanPartId): PlanPart {
  const part = PLAN_PARTS.find((p) => p.id === id);
  if (!part) throw new Error(`Unknown plan part: ${id}`);
  return part;
}
