// Plunko's user data store: MongoDB Atlas, database `plunko` (founder, 12 Dec 2026). Its own
// database and its own user, never shared with Gecko's data. Upstash stays for short-lived keys
// (nonces). One MongoClient per warm Vercel instance: the promise is cached on globalThis, so a
// second invocation reuses the pool instead of opening a new connection each time.
//
// The URI holds a password: it is read from the environment and never returned, logged or thrown.
import { MongoClient, type Collection } from "mongodb";

export type DbEnv = { PLUNKO_MONGODB_URI?: string };

export const DB_NAME = "plunko";
export const PROFILES_COLLECTION = "profiles";
export const PROFILE_SESSIONS_COLLECTION = "profile_sessions";

/** One saver's plan. `_id` is the wallet address, so there is one document per wallet. */
export type ProfileDoc = {
  _id: string;
  state: Record<string, unknown>;
  /** When the plan last changed on a device, ms since the epoch (the device's clock). */
  updatedAt: number;
  /** When the server last accepted a write, by its own clock (support, and the clock clamp). */
  serverUpdatedAt: Date;
  /** When the server first saved it. */
  createdAt: Date;
};

/**
 * One opened session (one device's 30-day token). Its id is in the token, so deleting the rows
 * of a wallet signs every device out of its saved plan: an erase sticks. A TTL index on
 * `expireAt` removes old rows (scripts/plunko-db-indexes.mjs).
 */
export type ProfileSessionDoc = { _id: string; wallet: string; createdAt: Date; expireAt: Date };

/** The calls the profile service makes, so a test can pass a light fake instead of a database. */
export type ProfilesCollection = Pick<Collection<ProfileDoc>, "findOne" | "updateOne" | "deleteOne">;
export type ProfileSessionsCollection = Pick<Collection<ProfileSessionDoc>, "findOne" | "insertOne" | "deleteMany">;

/** The store is not configured, or could not be reached. Its message is safe to show. */
export class DbError extends Error {
  constructor(readonly reason: "unset" | "unreachable") {
    super(reason === "unset" ? "The user data store is not configured." : "The user data store could not be reached.");
  }
}

type Cache = { uri: string; client: Promise<MongoClient> };
const globalCache = globalThis as typeof globalThis & { __plunkoMongo?: Cache };

function uriOf(env: DbEnv): string {
  const uri = env.PLUNKO_MONGODB_URI?.trim();
  if (!uri || !/^mongodb(\+srv)?:\/\//.test(uri)) throw new DbError("unset");
  return uri;
}

export function dbReady(env: DbEnv): boolean {
  try {
    uriOf(env);
    return true;
  } catch {
    return false;
  }
}

async function clientFor(uri: string): Promise<MongoClient> {
  const cached = globalCache.__plunkoMongo;
  if (cached && cached.uri === uri) return cached.client;
  // Small pool and short timeouts: a serverless instance serves one request at a time, and a
  // saver's phone retries a save later rather than wait.
  const client = new MongoClient(uri, { appName: "plunko", maxPoolSize: 5, serverSelectionTimeoutMS: 5_000, connectTimeoutMS: 5_000 })
    .connect()
    .catch((error: unknown) => {
      // A failed connect is not cached: the next request tries again.
      if (globalCache.__plunkoMongo?.uri === uri) delete globalCache.__plunkoMongo;
      throw error;
    });
  globalCache.__plunkoMongo = { uri, client };
  return client;
}

async function plunkoDb(env: DbEnv) {
  const uri = uriOf(env);
  try {
    return (await clientFor(uri)).db(DB_NAME);
  } catch {
    // The driver's error can name the host; only the kind of failure leaves this module.
    throw new DbError("unreachable");
  }
}

export async function profilesCollection(env: DbEnv): Promise<ProfilesCollection> {
  return (await plunkoDb(env)).collection<ProfileDoc>(PROFILES_COLLECTION);
}

export async function profileSessionsCollection(env: DbEnv): Promise<ProfileSessionsCollection> {
  return (await plunkoDb(env)).collection<ProfileSessionDoc>(PROFILE_SESSIONS_COLLECTION);
}
