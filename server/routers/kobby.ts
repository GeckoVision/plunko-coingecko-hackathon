import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { POOLS, poolLiquidity, type PoolGuide } from "../../shared/kobby";
import { LIQUIDITY_SHAPES, LIQUIDITY_SIDES, MAX_POSITION_WIDTH } from "../../shared/trade";
import { publicProcedure, router } from "../_core/trpc";
import { coinGeckoConfigured } from "../services/coingecko";
import { getSavingRates } from "../services/rates";
import { getPtaxRate, getUsdcPrice } from "../services/usdc-price";
import { getWeekNews } from "../services/elfa";
import { marketBriefSource } from "../services/market-brief";
import { getNews } from "../services/news";
import { getConnection } from "../services/solana";
import { safeInspectToken } from "../services/tokens";
import { solanaAddress, solanaSignature } from "./validation";
// Static imports: Vercel's Node bundle does not follow dynamic import() of relative TS paths
// ("Cannot find module /var/task/server/services/portfolio" in production).
import { prepareClaim } from "../services/claims";
import { preparePositionClose, preparePositionOpen } from "../services/liquidity";
import { backtestDeps, backtestInputSchema, runBacktest } from "../services/backtest";
import { explainDeps, explainInputSchema, explainPlan } from "../services/explain";
import { getPortfolio } from "../services/portfolio";
import { getWeather, weatherDeps } from "../services/weather";
import { prepareSwap } from "../services/swap";
import { tradeEnabled, tradeMaxUsd, vaultPartEnabled, vaultTotalMaxUsd } from "../services/trade-config";
import { vaultDepositPrepare, vaultWithdrawPrepare } from "../services/vault";
import { defaultLiquidityDeps, vaultInstant, vaultPosition, vaultRates } from "../services/vault-liquidity";
import { defaultVaultPnlDeps, vaultPnl } from "../services/vault-pnl";
import { VAULT_PARTS } from "../../shared/vault";
import { ONCHAIN_BADGE_KINDS } from "../../shared/onchain-badges";
import { badgeDeps } from "../services/badge-deps";
import { badgeStatus, mintBadge, seekerSaverBadge } from "../services/badges";
import { UserFacingError, publicErrorMessage } from "../_core/errors";
import { defaultRelayDeps, relayFeePayer, relayReady, relaySign, walletAppsRelayOn } from "../services/relay";
import { eventInputSchema, recordEvent } from "../services/events";
import { createPot, joinPot, leavePot, potsReady, readPot } from "../services/pots";
import { potsDeps } from "../services/pot-deps";
import { fxDeps, readFxHistory } from "../services/fx-history";
import { readStrongHistory, strongDeps } from "../services/strong-history";
import { FX_CURRENCIES } from "../../shared/fx";
import { RATE_CURRENCIES } from "../../shared/country";
import { readUsdcRate, usdcRateDeps } from "../services/usdc-rate";
import { POT_ID, PotError } from "../../shared/pots";
import { ProfileError, ProfileSessionError, deleteProfile, getProfile, openProfileSession, profileDeps, putProfile } from "../services/profile";

const address = solanaAddress;
const protocol = z.enum(["DLMM", "DAMM v2"]);
const binId = z.number().int().min(-500_000).max(500_000);
// Dollar and token amounts arrive as numbers; the services check the $ cap before anything else.
const amount = z.number().positive().max(1_000_000);
const vaultPart = z.enum(VAULT_PARTS);

// Shared pots: every write carries the wallet's signature over a text the server rebuilds.
const potId = z.string().trim().regex(POT_ID);
const signedAt = z.string().max(40);
const potNonce = z.string().regex(/^[A-Za-z0-9]{8,32}$/);
const walletSignature = z.string().trim().max(100);
const signedJoin = z
  .object({
    pot: z.object({ id: potId, name: z.string().max(80), targetUsd: z.number().finite(), byMonth: z.string().max(8) }).strict(),
    memberName: z.string().max(60),
    address,
    date: signedAt,
    nonce: potNonce,
    signature: walletSignature,
  })
  .strict();

/** The cause a wrapped TRPCError carries: only an error Plunko wrote, so upstream text never rides along. */
function userFacingCause(error: unknown): UserFacingError | undefined {
  return error instanceof UserFacingError ? error : undefined;
}

// The saver's plan on the server (server/services/profile.ts): the token is checked on every call.
const profileToken = z.string().min(20).max(200);

async function profileCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // UNAUTHORIZED tells the phone its token is gone (expired or erased): sign again, never retry.
    if (error instanceof ProfileSessionError) throw new TRPCError({ code: "UNAUTHORIZED", message: error.message, cause: error });
    if (error instanceof ProfileError) throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: publicErrorMessage(error, "Plunko couldn't reach your saved plan right now.", "profile") });
  }
}

async function relayCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new TRPCError({ code: "BAD_REQUEST", message: publicErrorMessage(error, "Plunko couldn't pay the network fee right now.", "relay"), cause: userFacingCause(error) });
  }
}

async function potCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PotError) throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: publicErrorMessage(error, "Plunko couldn't reach the shared pot right now.", "pots") });
  }
}

// The snapshot's listed liquidity can be implausible; the client gets the checked value and a
// note instead of the raw number.
function withCheckedLiquidity(pool: PoolGuide) {
  const liquidity = poolLiquidity(pool);
  return { ...pool, liquidityUsd: liquidity.value, liquidityNote: liquidity.note };
}

// The Meteora SDKs are heavy; the services that load them are imported on first use so a cold
// start that only serves the catalog or a token check does not pay for them.
export const kobbyRouter = router({
  portfolio: publicProcedure
    .input(z.object({ wallet: address }))
    .query(async ({ input }) => {
      return getPortfolio(input.wallet);
    }),

  token: publicProcedure.input(z.object({ mint: address })).query(async ({ input }) => {
    return safeInspectToken(input.mint);
  }),

  claimStatus: publicProcedure
    .input(z.object({ signature: solanaSignature }))
    .query(async ({ input }) => {
      const result = await getConnection().getSignatureStatuses([input.signature], {
        searchTransactionHistory: true,
      });
      const status = result.value[0];
      if (!status) return { state: "pending" as const, error: null, slot: null };
      if (status.err) {
        return { state: "failed" as const, error: JSON.stringify(status.err), slot: status.slot };
      }
      const confirmed =
        status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized";
      return {
        state: confirmed ? ("confirmed" as const) : ("pending" as const),
        error: null,
        slot: status.slot,
      };
    }),

  claimPrepare: publicProcedure
    .input(
      z.object({
        protocol,
        owner: address,
        pool: address,
        position: address,
      }),
    )
    .mutation(async ({ input }) => {
      return prepareClaim(input.protocol, input.owner, input.pool, input.position);
    }),

  // Swap, open and close: unsigned instructions + simulation only. The phone's wallet signs.
  tradeStatus: publicProcedure.query(async () => {
    return {
      swap: tradeEnabled("swap"),
      open: tradeEnabled("open"),
      close: tradeEnabled("close"),
      // Per transaction, swaps and positions only (the Advanced tools).
      maxUsd: tradeMaxUsd(),
      // The total one saver may hold across both vaults (added 14 Dec 2026; older servers omit it).
      vaultTotalMaxUsd: vaultTotalMaxUsd(),
    };
  }),

  // The fee relay (server/services/relay.ts): the phone asks who pays, builds with that payer, and
  // sends the bytes here, with its CDP access token (sign-in wallet) or as a wallet app.
  relayConfig: publicProcedure.query(async () => {
    if (!relayReady(process.env)) return { enabled: false as const, feePayer: null, walletApps: false };
    return relayCall(async () => ({ enabled: true as const, feePayer: await relayFeePayer(defaultRelayDeps()), walletApps: walletAppsRelayOn(process.env) }));
  }),
  relaySign: publicProcedure
    .input(
      z.union([
        z.object({ transaction: z.string().min(80).max(2000), accessToken: z.string().min(20).max(4096) }).strict(),
        z.object({ transaction: z.string().min(80).max(2000), walletApp: z.literal(true) }).strict(),
      ]),
    )
    .mutation(({ input }) => relayCall(() => relaySign(input, defaultRelayDeps()))),

  swapPrepare: publicProcedure
    .input(
      z.object({
        owner: address,
        from: z.enum(["USDC", "SOL"]),
        to: z.enum(["SOL", "JitoSOL", "USDC"]),
        amountUi: amount,
      }),
    )
    .mutation(async ({ input }) => {
      return prepareSwap(input);
    }),

  positionOpenPrepare: publicProcedure
    .input(
      z.object({
        owner: address,
        pool: address,
        shape: z.enum(LIQUIDITY_SHAPES),
        side: z.enum(LIQUIDITY_SIDES),
        amountUsd: amount,
        width: z.number().int().min(1).max(MAX_POSITION_WIDTH).optional(),
        minBinId: binId.optional(),
        maxBinId: binId.optional(),
        // No position key: the position is always a PDA of the wallet, so the wallet is the only signer.
      }).strict(),
    )
    .mutation(async ({ input }) => {
      return preparePositionOpen(input);
    }),

  positionClosePrepare: publicProcedure
    .input(z.object({ owner: address, pool: address, position: address }))
    .mutation(async ({ input }) => {
      return preparePositionClose(input);
    }),

  // Kamino vaults (Steakhouse USDC = steady, RWA USDC = higher): unsigned instructions + simulation.
  // Never an arbitrary vault address. A higher-yield deposit needs the user's tick on the queue warning.
  vaultDepositPrepare: publicProcedure
    .input(z.object({ owner: address, part: vaultPart.default("steady"), amountUsdc: amount, queueAcknowledged: z.literal(true).optional(), relay: z.literal(true).optional() }).strict())
    .mutation(async ({ input }) => {
      return vaultDepositPrepare(input);
    }),

  vaultWithdrawPrepare: publicProcedure
    .input(
      z.union([
        z.object({ owner: address, part: vaultPart.default("steady"), amountUsdc: amount, all: z.literal(false).optional(), relay: z.literal(true).optional() }).strict(),
        z.object({ owner: address, part: vaultPart.default("steady"), all: z.literal(true), relay: z.literal(true).optional() }).strict(),
      ]),
    )
    .mutation(async ({ input }) => {
      return vaultWithdrawPrepare(input);
    }),

  // How much could leave the vault right now. Cached 60 s; the last good figure up to 15 min, marked stale.
  vaultInstant: publicProcedure.input(z.object({ part: vaultPart })).query(async ({ input }) => {
    const result = await vaultInstant(input.part);
    return { enabled: vaultPartEnabled(input.part), ...result };
  }),

  // Each vault's rate today and over the last 90 days, from Kamino's own metrics. Cached 10 min.
  vaultRates: publicProcedure.query(() => vaultRates()),

  // The Earnings tab: what the saver put in and earned in one vault, from Kamino's per-user record.
  vaultPnl: publicProcedure
    .input(z.object({ owner: address, part: vaultPart }))
    .query(({ input }) => vaultPnl(input.owner, input.part, defaultVaultPnlDeps())),

  vaultPosition: publicProcedure
    .input(z.object({ owner: address, part: vaultPart.default("steady") }))
    .query(async ({ input }) => {
      return vaultPosition(input.owner, input.part, { ...defaultLiquidityDeps(), connection: getConnection() });
    }),

  // On-chain badges (Metaplex Core). Status only reads. Mint checks the switch, the payer, the
  // daily cap, the wallet's signed request and the signed goal, then Plunko's own key signs and
  // pays. The signed texts are checked and dropped: never stored, never logged.
  badgeStatus: publicProcedure.input(z.object({ wallet: address.optional() }).strict()).query(async ({ input }) => {
    try {
      return await badgeStatus(input.wallet ?? null, badgeDeps());
    } catch (error) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: publicErrorMessage(error, "Plunko couldn't read your badges right now.", "badgeStatus"),
      });
    }
  }),

  // "Seeker saver": does the wallet hold a Seeker Genesis Token? Read-only, kept 20 s, no badge on a failed read.
  seekerSaver: publicProcedure.input(z.object({ wallet: address }).strict()).query(({ input }) => seekerSaverBadge(input.wallet)),

  badgeMint: publicProcedure
    .input(
      z
        .object({
          wallet: address,
          kind: z.enum(ONCHAIN_BADGE_KINDS),
          request: z.object({ message: z.string().min(1).max(400), signature: solanaSignature }).strict(),
          commitment: z
            .object({ message: z.string().min(1).max(2000), signature: solanaSignature, address, at: z.string().max(40) })
            .strict()
            .optional(),
        })
        .strict(),
    )
    .mutation(async ({ input }) => {
      return mintBadge(input, badgeDeps());
    }),

  // One of six anonymous events: a name, "app" or "web", and one detail from a fixed list. The
  // input is strict, so an address, an amount, an id or any extra field is rejected. The handler
  // never reads the request (no IP, no user agent, no cookie) and writes one count line.
  // "Your dollars vs your currency": a year of CoinGecko's USDC price in reais or pesos. Cached 6 h.
  fxHistory: publicProcedure.input(z.object({ vs: z.enum(FX_CURRENCIES) }).strict()).query(({ input }) => readFxHistory(input.vs, fxDeps())),
  // Simulate's "Dollars next to other strong money": CoinGecko's USDC price in euros, pounds, Singapore dollars and gold. No input. Cached 6 h.
  strongHistory: publicProcedure.query(() => readStrongHistory(strongDeps())),
  /** USDC now in reais, pesos or euros, with the time it was read (the onboarding's amount screen). */
  usdcRate: publicProcedure.input(z.object({ vs: z.enum(RATE_CURRENCIES) }).strict()).query(({ input }) => readUsdcRate(input.vs, usdcRateDeps())),

  potsConfig: publicProcedure.query(() => ({ enabled: potsReady(potsDeps().env) })),
  potCreate: publicProcedure.input(signedJoin).mutation(({ input }) => potCall(() => createPot(input, potsDeps()))),
  potJoin: publicProcedure.input(signedJoin).mutation(({ input }) => potCall(() => joinPot(input, potsDeps()))),
  potLeave: publicProcedure
    .input(z.object({ potId, address, date: signedAt, nonce: potNonce, signature: walletSignature }).strict())
    .mutation(({ input }) => potCall(() => leavePot(input, potsDeps()))),
  potStatus: publicProcedure
    .input(z.object({ id: potId, viewer: address.optional() }).strict())
    .query(({ input }) => potCall(() => readPot(input, potsDeps()))),

  // The saver's plan follows the wallet. All mutations, so the token never sits in a URL.
  profileSession: publicProcedure
    .input(z.object({ address, date: signedAt, nonce: potNonce, signature: walletSignature }).strict())
    .mutation(({ input }) => profileCall(() => openProfileSession(input, profileDeps()))),
  profileGet: publicProcedure
    .input(z.object({ token: profileToken }).strict())
    .mutation(({ input }) => profileCall(() => getProfile(input, profileDeps()))),
  // The state is checked field by field in the service (profileStateSchema).
  profilePut: publicProcedure
    .input(z.object({ token: profileToken, state: z.unknown(), updatedAt: z.number().int().nonnegative() }).strict())
    .mutation(({ input }) => profileCall(() => putProfile(input, profileDeps()))),
  profileDelete: publicProcedure
    .input(z.object({ token: profileToken }).strict())
    .mutation(({ input }) => profileCall(() => deleteProfile(input, profileDeps()))),

  event: publicProcedure.input(eventInputSchema).mutation(({ input }) => recordEvent(input)),

  catalog: publicProcedure.query(() => ({
    pools: POOLS.map(withCheckedLiquidity),
    count: POOLS.length,
  })),

  pool: publicProcedure.input(z.object({ address })).query(({ input }) => {
    const pool = POOLS.find((candidate) => candidate.address === input.address);
    return pool ? withCheckedLiquidity(pool) : null;
  }),

  // Saving rates: a live read of keyless public endpoints (cached 10 min) or the dated snapshot.
  savingRates: publicProcedure.query(() => getSavingRates()),

  // Buy-and-hold backtest of a split on real daily series (Kamino, CoinGecko, BCB). Read only.
  backtest: publicProcedure.input(backtestInputSchema()).query(async ({ input }) => {
    try {
      return await runBacktest(input, backtestDeps());
    } catch (error) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: publicErrorMessage(error, "Plunko couldn't run that backtest right now.", "backtest"),
        cause: userFacingCause(error),
      });
    }
  }),

  // "Why this mix fits you" from the numbers Plunko computed: Claude Haiku when ANTHROPIC_API_KEY
  // is set (output checked), else a rule-based text. A query, sent as POST by the app's client.
  explainPlan: publicProcedure.input(explainInputSchema()).query(({ input }) => explainPlan(input, explainDeps())),

  // SOL's last 30 days as sunny / breezy / stormy, from CoinGecko daily closes (or the snapshot).
  weather: publicProcedure.query(() => getWeather(weatherDeps())),

  // "USDC today: $0.9998" and, for a saver in Brazil, USDC in reais: CoinGecko's simple price for
  // usd-coin, read on the server (the key never leaves it), cached 60 s. ok: false hides the line.
  usdcPrice: publicProcedure.query(() => getUsdcPrice()),

  // The official rate next to it: Banco Central's PTAX (SGS 1), keyless, cached 1 h.
  ptaxRate: publicProcedure.query(() => getPtaxRate()),

  // "This week": SOL and USDC over 7 days (CoinGecko) and up to 3 market events (Elfa, behind
  // KOBBY_ELFA_ENABLED=on). Keys stay on the server. A part that fails is left out.
  weekNews: publicProcedure.query(() => getWeekNews()),
  news: publicProcedure.query(() => getNews(undefined, [marketBriefSource()])),

  coingeckoStatus: publicProcedure.query(() => ({
    configured: coinGeckoConfigured(),
    mode: coinGeckoConfigured() ? "server-live" : "dated-snapshot",
    note: coinGeckoConfigured()
      ? "Live CoinGecko requests run only on the server. The API key is not included in the app bundle."
      : "No CoinGecko key is configured on the server. Plunko is using the dated CoinGecko snapshot supplied for this build.",
  })),
});
