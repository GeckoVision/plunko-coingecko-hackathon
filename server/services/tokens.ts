import { LOOKALIKES, POOLS, parseNumber, type LookalikeToken, type SourceEntry } from "../../shared/kobby";
import type { SourceRef } from "../../shared/kobby";
import type { TokenCheckView } from "../../shared/portfolio";
import { cached } from "./cache";
import { assertPublicKey, getConnection, sourceNow } from "./solana";
import { publicErrorMessage, UserFacingError } from "../_core/errors";

type ParsedMint = {
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  decimals?: number;
  supply?: string;
  extensions?: Array<{ extension?: string; state?: unknown }>;
};

function snapshotSources(sources: Record<string, SourceEntry>): SourceRef[] {
  const unique = new Map<string, SourceRef>();
  for (const entry of Object.values(sources)) {
    if (!entry?.source) continue;
    unique.set(entry.source, {
      label: entry.source,
      fetchedAt: entry.fetched_at,
      status: entry.status,
    });
  }
  return Array.from(unique.values());
}

function findSnapshotToken(mint: string): {
  token: LookalikeToken | null;
  symbol: string | null;
  sources: SourceRef[];
} {
  const lookalike = LOOKALIKES.find((token) => token.mint === mint);
  if (lookalike) {
    return {
      token: lookalike,
      symbol: lookalike.symbol,
      sources: snapshotSources(lookalike.sources),
    };
  }
  for (const pool of POOLS) {
    for (const token of [pool.tokenA, pool.tokenB]) {
      if (token.mint === mint) {
        return {
          token: {
            symbol: token.symbol,
            searchedSymbol: token.symbol,
            mint: token.mint,
            name: token.symbol,
            rank: null,
            coingeckoCoinId: null,
            topPoolLiquidityUsd: null,
            mintAuthority: token.mintAuthority,
            freezeAuthority: token.freezeAuthority,
            tokenProgram: token.tokenProgram,
            extensions: token.extensions,
            listed: token.listed,
            trustScore: token.trustScore,
            top10Pct: token.top10Pct,
            sameSymbolCount: token.lookalikeCount,
            sources: pool.sources,
          },
          symbol: token.symbol,
          sources: snapshotSources(pool.sources),
        };
      }
    }
  }
  return { token: null, symbol: null, sources: [] };
}

/**
 * An authority read from a parsed mint account. Solana returns null for a
 * revoked authority, so on a mint that parsed, absent means switched off.
 * Only a failed read (handled by the caller) may stay unknown.
 */
export function liveAuthority(value: string | null | undefined): string {
  return value ? value : "none";
}

function normalizeExtensions(parsed: ParsedMint | undefined): string | null {
  if (!parsed?.extensions || parsed.extensions.length === 0) return null;
  return parsed.extensions
    .map((extension) => extension.extension ?? "unknown extension")
    .filter((extension) => Boolean(extension) && extension.toLowerCase() !== "none")
    .join(", ");
}

export async function inspectToken(mint: string): Promise<TokenCheckView> {
  const publicKey = assertPublicKey(mint, "token mint");
  const snapshot = findSnapshotToken(mint);

  const live = await cached(`token:${mint}`, 45_000, async () => {
    const account = await getConnection().getParsedAccountInfo(publicKey, "confirmed");
    if (!account.value) {
      throw new UserFacingError("tokenMintNotFound");
    }
    const data = account.value.data;
    if (!data || typeof data === "string" || !("parsed" in data)) {
      throw new UserFacingError("tokenMintUnreadable");
    }
    const parsed = data.parsed as { type?: string; info?: ParsedMint };
    if (parsed.type !== "mint" || !parsed.info) {
      throw new UserFacingError("tokenNotMint");
    }
    const program = data.program;
    const tokenProgram =
      program === "spl-token"
        ? "classic-spl-token"
        : program === "spl-token-2022"
          ? "token-2022"
          : program;
    return {
      info: parsed.info,
      tokenProgram,
      readAt: new Date().toISOString(),
    };
  });

  const info = live.info;
  const decimals = typeof info.decimals === "number" ? info.decimals : null;
  const rawSupply = parseNumber(info.supply ?? null);
  const supply =
    rawSupply !== null && decimals !== null ? rawSupply / Math.pow(10, decimals) : rawSupply;
  const token = snapshot.token;
  const symbol = token?.symbol ?? snapshot.symbol ?? "Unknown token";

  return {
    mint,
    symbol,
    name: token?.name ?? null,
    decimals,
    supply,
    mintAuthority: liveAuthority(info.mintAuthority),
    freezeAuthority: liveAuthority(info.freezeAuthority),
    tokenProgram: live.tokenProgram,
    extensions: normalizeExtensions(info),
    snapshot: {
      found: Boolean(token || snapshot.symbol),
      listed: token?.listed ?? null,
      trustScore: token?.trustScore ?? null,
      top10Pct: token?.top10Pct ?? null,
      lookalikeCount:
        token?.sameSymbolCount ??
        (LOOKALIKES.filter((candidate) => candidate.symbol === symbol).length || null),
      coingeckoCoinId: token?.coingeckoCoinId ?? null,
      sources: snapshot.sources,
    },
    sources: [
      sourceNow("Solana mainnet RPC getParsedAccountInfo", "https://solana.com", live.readAt),
      ...snapshot.sources,
    ],
    readAt: live.readAt,
  };
}

export async function safeInspectToken(mint: string): Promise<{
  data: TokenCheckView | null;
  error: string | null;
}> {
  try {
    return { data: await inspectToken(mint), error: null };
  } catch (error) {
    return {
      data: null,
      error: publicErrorMessage(error, "Plunko couldn't read this token from Solana right now.", "token check"),
    };
  }
}
