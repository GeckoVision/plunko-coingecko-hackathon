// The Welcome screen's example: one real, dated backtest of Plunko's default dollar plan, built
// by scripts/build-welcome-snapshot.ts through the same backtest the Backtest screen runs. It is
// bundled, so Welcome needs no network and shows the same numbers on every device; the date and
// the sources travel with it, and the screen labels it as an example and a snapshot.
import type { BacktestResult } from "./backtest";
import type { PlanPartId } from "./best-fit";
import data from "./data/welcome-backtest.json";

export interface WelcomeExample {
  dataset: "plunko-welcome-backtest";
  fetchedAt: string;
  goal: { kind: string; target: number; currency: "USD"; months: number; feeling: string };
  split: { id: PlanPartId; pct: number }[];
  result: BacktestResult;
}

export const WELCOME_EXAMPLE = data as unknown as WelcomeExample;
