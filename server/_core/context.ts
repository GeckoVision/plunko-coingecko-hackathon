import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";

// Plunko has no accounts: every procedure is public and reads a wallet address the user typed
// or connected. The context still carries req/res so a procedure can read the client IP.
export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  return { req: opts.req, res: opts.res, user: null };
}
