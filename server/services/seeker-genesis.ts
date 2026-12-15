// Does this wallet hold a Seeker Genesis Token (SGT)? Read-only, for the "Seeker saver" badge.
//
// Source: Solana Mobile, "Seeker Genesis Token" (https://docs.solanamobile.com/solana-mobile-stack/seeker-genesis-token)
// and "Detecting Seeker users" (https://docs.solanamobile.com/recipes/general/detecting-seeker-users),
// read 13 Dec 2026. The SGT is a Token Extensions (Token-2022) NFT; its key addresses are the
// metadata and group address GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te, and the docs verify a
// token "by its onchain group membership" (their package @solana-mobile/skr-genesis-token,
// getSeekerGenesisTokens, which also skips token accounts with a zero balance). This file does the
// same check with two plain RPC reads, so no new dependency ships:
//   1. getTokenAccountsByOwner(wallet, Token-2022), jsonParsed: accounts with a balance above 0.
//   2. getMultipleAccounts(those mints), jsonParsed: a mint owned by Token-2022 whose
//      tokenGroupMember extension names the SGT group and itself as the member mint.
// Only the group's update authority (GT2zuHVaZQYZSyQMgJPLzvkmyztfyXg2NJunqFp4p3A4, checked on
// mainnet 13 Dec 2026) can add a member to the group, so a lookalike mint cannot claim it.
//
// The badge carries no fee or money perk. Any read failure means no badge, quietly.
import { cached } from "./cache";
import { MAINNET_RPC } from "./solana";

export const SGT_GROUP = "GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te";
export const SGT_GROUP_AUTHORITY = "GT2zuHVaZQYZSyQMgJPLzvkmyztfyXg2NJunqFp4p3A4";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
/** Answers about a wallet are kept this long, as the Privacy page says of every wallet answer. */
export const SGT_CACHE_MS = 20_000;
/** getMultipleAccounts takes at most 100 addresses. */
const MAX_MINTS = 100;

export type RpcFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type SeekerGenesisDeps = { fetch: RpcFetch; rpcUrl: string };

export class SeekerGenesisReadError extends Error {}

type Parsed = { parsed?: { info?: Record<string, unknown> } } | undefined;

async function rpc(deps: SeekerGenesisDeps, method: string, params: unknown[]): Promise<unknown> {
  let response: Awaited<ReturnType<RpcFetch>>;
  try {
    response = await deps.fetch(deps.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new SeekerGenesisReadError("The Solana RPC could not be reached.");
  }
  if (!response.ok) throw new SeekerGenesisReadError(`The Solana RPC answered ${response.status}.`);
  const body = (await response.json().catch(() => null)) as { result?: unknown; error?: unknown } | null;
  if (!body || body.error || body.result === undefined) throw new SeekerGenesisReadError("The Solana RPC returned an error.");
  return body.result;
}

/** Mints of Token-2022 accounts the wallet holds with a balance above zero. */
function heldMints(result: unknown): string[] {
  const value = (result as { value?: unknown })?.value;
  if (!Array.isArray(value)) throw new SeekerGenesisReadError("Unexpected token account list.");
  const mints = new Set<string>();
  for (const entry of value as { account?: { data?: Parsed } }[]) {
    const info = entry?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const amount = (info?.tokenAmount as { amount?: unknown } | undefined)?.amount;
    if (typeof mint === "string" && typeof amount === "string" && /^\d+$/.test(amount) && BigInt(amount) > 0n) mints.add(mint);
  }
  return [...mints];
}

/** True when the parsed mint account is an SGT: Token-2022, and a member of the SGT group as itself. */
export function isSeekerGenesisMint(mint: string, account: unknown): boolean {
  const value = account as { owner?: unknown; data?: Parsed } | null;
  if (!value || value.owner !== TOKEN_2022_PROGRAM) return false;
  const extensions = value.data?.parsed?.info?.extensions;
  if (!Array.isArray(extensions)) return false;
  return extensions.some((entry: { extension?: unknown; state?: { group?: unknown; mint?: unknown } }) => {
    return entry?.extension === "tokenGroupMember" && entry.state?.group === SGT_GROUP && entry.state?.mint === mint;
  });
}

/** Every SGT mint the wallet holds, or []. Throws SeekerGenesisReadError when a read fails. */
export async function seekerGenesisMints(wallet: string, deps: SeekerGenesisDeps): Promise<string[]> {
  const accounts = await rpc(deps, "getTokenAccountsByOwner", [wallet, { programId: TOKEN_2022_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const mints = heldMints(accounts).slice(0, MAX_MINTS);
  if (mints.length === 0) return [];
  const result = await rpc(deps, "getMultipleAccounts", [mints, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const values = (result as { value?: unknown })?.value;
  if (!Array.isArray(values) || values.length !== mints.length) throw new SeekerGenesisReadError("Unexpected mint list.");
  return mints.filter((mint, index) => isSeekerGenesisMint(mint, values[index]));
}

export type SeekerSaver = { held: boolean };

/**
 * The badge's answer for one wallet. An answer is kept 20 seconds (the Privacy page's rule for answers about a wallet); a failed read is not
 * cached and reads as no badge, so a flaky RPC never shows a false badge nor an error.
 */
export async function seekerSaver(wallet: string, deps: SeekerGenesisDeps = seekerGenesisDeps()): Promise<SeekerSaver> {
  try {
    return await cached(`sgt:${wallet}`, SGT_CACHE_MS, async () => ({ held: (await seekerGenesisMints(wallet, deps)).length > 0 }));
  } catch {
    return { held: false };
  }
}

export function seekerGenesisDeps(): SeekerGenesisDeps {
  return { fetch: globalThis.fetch as unknown as RpcFetch, rpcUrl: MAINNET_RPC };
}
