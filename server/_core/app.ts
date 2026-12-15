import express, { type Express, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { createExpressMiddleware } from "@trpc/server/adapters/express";

import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { SOLANA_RPC_PROXY_PATH, proxySolanaRpc, type ProxyFetch } from "../services/solana-rpc-proxy";
import { SIGN_PRICE_PATH, readSignPrices, signPriceDeps } from "../services/sign-price";

export type AppOptions = {
  /** Requests per minute per IP across the API. */
  generalPerMinute?: number;
  /** Claim preparations per minute per IP: each one runs SDK builds and RPC simulations. */
  claimPerMinute?: number;
  /** Anonymous events per minute per IP. The address is the limiter's key in memory only; it is never written. */
  eventPerMinute?: number;
};

// Every procedure that builds and simulates a transaction shares the strict limit.
const PREPARE_PROCEDURES = [
  "kobby.claimPrepare",
  "kobby.swapPrepare",
  "kobby.positionOpenPrepare",
  "kobby.positionClosePrepare",
  // Each mint spends Plunko's own SOL. This limit is per instance; the daily cap and the payer's
  // balance are the real limits.
  "kobby.badgeMint",
  // Each signature spends Kora's SOL; Kora's own per-wallet limit and its balance are the real caps.
  "kobby.relaySign",
  // Each one checks a wallet signature and spends a nonce; a device opens a session once a month.
  "kobby.profileSession",
];

/** The anonymous event counter has its own limit, so nobody can flood the count lines. */
const EVENT_PROCEDURE = "kobby.event";

function limiter(perMinute: number, skip?: (path: string) => boolean): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: skip ? (req) => skip(req.path) : undefined,
    message: { error: "rate_limited", message: "Too many requests. Wait a minute and try again." },
  });
}

/**
 * The whole API as an Express app, with no listener: `index.ts` listens for local dev and
 * `api/index.ts` hands it to Vercel as one function.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  // Vercel is one proxy hop in front of the function; trusting exactly one hop makes req.ip the
  // client address (the right key for the rate limit) without letting a client spoof it with
  // its own X-Forwarded-For. Locally there is no proxy and req.ip is the socket address.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(createCorsMiddleware());
  app.use("/api", limiter(options.generalPerMinute ?? 60));

  app.use(express.json({ limit: "16kb" }));
  app.use(
    "/api/trpc",
    limiter(options.claimPerMinute ?? 10, (path) => !PREPARE_PROCEDURES.some((name) => path.includes(name))),
  );

  app.use(
    "/api/trpc",
    limiter(options.eventPerMinute ?? 30, (path) => !path.includes(EVENT_PROCEDURE)),
  );

  // The web preview's wallet reads (the public RPC refuses browsers). One call per request.
  app.post(SOLANA_RPC_PROXY_PATH, async (req, res) => {
    const answer = await proxySolanaRpc(req.body, { env: { SOLANA_RPC_URL: process.env.SOLANA_RPC_URL }, fetch: fetch as unknown as ProxyFetch });
    res.set("Cache-Control", "no-store").status(answer.status).json(answer.body);
  });

  // The phone's pre-sign market price (CoinGecko, read with Plunko's key, cached 45 s). Plain GET,
  // no input, so the CDN may hold it for a few seconds too.
  app.get(SIGN_PRICE_PATH, async (_req, res) => {
    const answer = await readSignPrices(signPriceDeps());
    res.set("Cache-Control", answer.status === 200 ? "public, max-age=15, s-maxage=30" : "no-store").status(answer.status).json(answer.body);
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      // Queries may arrive as POST so inputs such as a wallet address stay out of the URL and
      // out of request logs. GET still works, for APKs already installed.
      allowMethodOverride: true,
    }),
  );

  return app;
}
