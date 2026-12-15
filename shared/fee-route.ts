// Who pays the network fee for one step (founder, 11 Dec 2026: Plunko pays it for wallet apps
// too, not only for the wallet made at a Google, Apple or email sign-in). Pure, so the screens,
// the wallet providers and the tests read one rule.
//
//   sign-in wallet ("plunko")  -> always the relay; when the relay is off, the relay path refuses
//                                 plainly (that wallet holds no SOL to pay with);
//   wallet app ("wallet-app")  -> the relay when the server says it is on for wallet apps and the
//                                 step allows it, else the wallet pays its own fee in SOL, as before.

export type FeeRoute = "relay" | "self-paid";

/** What kobby.relayConfig returns; `walletApps` is absent on an older server. */
export type RelayConfigView = { enabled: boolean; feePayer: string | null; walletApps?: boolean } | null | undefined;

export function feeRoute(input: { source: string | null; relay: RelayConfigView; canSignOnly?: boolean }): FeeRoute {
  if (input.source === "plunko") return "relay";
  if (input.source !== "wallet-app") return "self-paid";
  const relay = input.relay;
  if (!relay?.enabled || relay.walletApps !== true || !relay.feePayer) return "self-paid";
  // The relay needs a wallet that can sign without sending (MWA signTransactions, Wallet
  // Standard solana:signTransaction): Kora signs first, then the saver.
  return input.canSignOnly === false ? "self-paid" : "relay";
}

/** Whether a vault prepare should ask for the relay (`relay: true`): the same rule. */
export function relayAsk(source: string | null, relay: RelayConfigView): boolean {
  return feeRoute({ source, relay }) === "relay";
}
