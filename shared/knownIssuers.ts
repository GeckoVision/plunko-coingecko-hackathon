/**
 * Mints whose issuer is a named, accountable party, checked on mainnet on
 * 5 Dec 2026. For these, a mint or freeze authority the issuer is expected to
 * hold is a fact to explain, not a warning: a regulated stablecoin that could
 * not freeze would be the surprise. An authority the issuer is NOT expected to
 * hold (say a freeze key on a stake-pool token) still raises a watch flag.
 *
 * This list explains who holds a key. It never says a token is safe.
 */

export type IssuerKind =
  | "regulated-stablecoin"
  | "custodial"
  | "bridged"
  | "stake-pool"
  | "native";

export type KnownIssuer = {
  mint: string;
  symbol: string;
  /** Who holds the authority, written as the subject of a sentence. */
  issuer: string;
  kind: IssuerKind;
  expectsMintAuthority: boolean;
  expectsFreezeAuthority: boolean;
  /** Replaces the top-10 holder warning when the share says little about control. */
  concentrationNote?: string;
};

export const KNOWN_ISSUERS: readonly KnownIssuer[] = [
  {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    issuer: "Circle",
    kind: "regulated-stablecoin",
    expectsMintAuthority: true,
    expectsFreezeAuthority: true,
  },
  {
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    symbol: "USDT",
    issuer: "Tether",
    kind: "regulated-stablecoin",
    expectsMintAuthority: true,
    expectsFreezeAuthority: true,
  },
  {
    mint: "So11111111111111111111111111111111111111112",
    symbol: "SOL",
    issuer: "The Solana token program",
    kind: "native",
    expectsMintAuthority: false,
    expectsFreezeAuthority: false,
    concentrationNote:
      "Most wrapped SOL sits in program vaults (pools, lending and staking), so the top-10 share says little about who controls SOL.",
  },
  {
    mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
    symbol: "cbBTC",
    issuer: "Coinbase",
    kind: "custodial",
    expectsMintAuthority: true,
    expectsFreezeAuthority: true,
  },
  {
    mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
    symbol: "WBTC",
    issuer: "The Wormhole bridge",
    kind: "bridged",
    expectsMintAuthority: true,
    expectsFreezeAuthority: false,
  },
  {
    mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    symbol: "JitoSOL",
    issuer: "The stake pool program",
    kind: "stake-pool",
    expectsMintAuthority: true,
    expectsFreezeAuthority: false,
  },
  {
    mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
    symbol: "mSOL",
    issuer: "The Marinade program",
    kind: "stake-pool",
    expectsMintAuthority: true,
    expectsFreezeAuthority: false,
  },
  {
    mint: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",
    symbol: "JupSOL",
    issuer: "The stake pool program",
    kind: "stake-pool",
    expectsMintAuthority: true,
    expectsFreezeAuthority: false,
  },
  {
    mint: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",
    symbol: "bSOL",
    issuer: "The BlazeStake stake pool program",
    kind: "stake-pool",
    expectsMintAuthority: true,
    expectsFreezeAuthority: false,
  },
  {
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    symbol: "PYUSD",
    issuer: "Paxos",
    kind: "regulated-stablecoin",
    expectsMintAuthority: true,
    expectsFreezeAuthority: true,
  },
];

const BY_MINT = new Map(KNOWN_ISSUERS.map((entry) => [entry.mint, entry]));

export function knownIssuerForMint(mint: string | null | undefined): KnownIssuer | undefined {
  return mint ? BY_MINT.get(mint) : undefined;
}

/**
 * One plain sentence about the authorities the issuer actually holds right now.
 * Returns null when none of the set authorities is one the issuer is expected
 * to hold, so the caller falls back to its normal watch flag.
 */
export function issuerAuthoritySentence(
  entry: KnownIssuer,
  mintSet: boolean,
  freezeSet: boolean,
): string | null {
  const canMint = mintSet && entry.expectsMintAuthority;
  const canFreeze = freezeSet && entry.expectsFreezeAuthority;
  if (!canMint && !canFreeze) return null;
  const { issuer, symbol } = entry;
  const verbs = canMint && canFreeze ? "mint and freeze" : canMint ? "mint" : "freeze";
  switch (entry.kind) {
    case "regulated-stablecoin":
      return `${issuer} can ${verbs} ${symbol}. That is normal for a regulated stablecoin.`;
    case "custodial":
      return `${issuer} can ${verbs} ${symbol}. That is normal for a token backed by coins ${issuer} holds in custody.`;
    case "bridged":
      return canMint
        ? `${issuer} mints ${symbol} when BTC is bridged to Solana.`
        : `${issuer} can freeze ${symbol}.`;
    case "stake-pool":
      return canMint
        ? `${issuer} mints ${symbol} when SOL is staked.`
        : `${issuer} can freeze ${symbol}.`;
    case "native":
      return null;
  }
}
