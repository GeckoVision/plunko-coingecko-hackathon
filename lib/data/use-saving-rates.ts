import { trpc } from "@/lib/trpc";
import { SAVING_RATES, type SavingRates } from "@/shared/saving-rates";

export type RatesMode = "live" | "mixed" | "snapshot";

/**
 * Saving rates for the Goals screens. The bundled snapshot shows at once and stays on screen
 * when the server cannot be reached, so a screen never waits on the network or goes blank.
 * Every venue carries its own read time, and the screens print it next to the number.
 */
export function useSavingRates(): { rates: SavingRates; mode: RatesMode; note: string | null; loading: boolean } {
  const query = trpc.kobby.savingRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  if (query.data) return { rates: query.data.rates, mode: query.data.mode, note: query.data.note, loading: false };
  return {
    rates: SAVING_RATES,
    mode: "snapshot",
    note: query.isError ? `Live rates could not be read. Showing the snapshot from ${SAVING_RATES.fetchedAt.slice(0, 10)}.` : null,
    loading: query.isLoading,
  };
}
