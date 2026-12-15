import snapshot from "./data/saving-rates.json";
import type { SavingRates } from "./saving-rates-parse";

export * from "./saving-rates-parse";

/** The bundled, dated snapshot (6 Dec 2026). Always available, even with no network. */
export const SAVING_RATES = snapshot as unknown as SavingRates;
