import { initTRPC } from "@trpc/server";
import superjson from "superjson";

import { CodedError, type ServerErrorCode, type ServerErrorParams } from "../../shared/server-errors";
import type { TrpcContext } from "./context";

export interface UserErrorData {
  /** The code of an error Plunko wrote for the user; the app writes its sentence in the screen's language. */
  userCode?: ServerErrorCode;
  userParams?: ServerErrorParams;
}

/** The coded error behind a tRPC error: thrown directly, or wrapped as a TRPCError's cause. */
function codedCause(error: unknown): CodedError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth += 1) {
    if (current instanceof CodedError) return current;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** Adds data.userCode and data.userParams when the failure is one Plunko wrote; the message stays English. */
export function formatUserError<Shape extends { data: object }>({ shape, error }: { shape: Shape; error: unknown }): Shape & { data: UserErrorData } {
  const coded = codedCause(error);
  if (!coded) return shape;
  return { ...shape, data: { ...shape.data, userCode: coded.code, userParams: coded.params } };
}

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter: formatUserError,
});

export const router = t.router;
export const publicProcedure = t.procedure;
