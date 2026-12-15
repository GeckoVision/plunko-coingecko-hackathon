// Creates the indexes of Plunko's user data store once, by hand, never on a cold start.
//   PLUNKO_MONGODB_URI='mongodb+srv://…' node scripts/plunko-db-indexes.mjs
// Safe to run again: createIndex with the same spec is a no-op. The URI is read from the
// environment and never printed.
//
// profiles: only _id (the wallet), which Mongo indexes and keeps unique on its own.
// profile_sessions: { wallet: 1 } for "erase signs every device out", and a TTL index on expireAt
// so a session row disappears when its 30-day token expires.
import { MongoClient } from "mongodb";

const uri = process.env.PLUNKO_MONGODB_URI?.trim();
if (!uri || !/^mongodb(\+srv)?:\/\//.test(uri)) {
  console.error("Set PLUNKO_MONGODB_URI (mongodb:// or mongodb+srv://) first.");
  process.exit(1);
}

const client = new MongoClient(uri, { appName: "plunko-indexes", serverSelectionTimeoutMS: 10_000 });
try {
  await client.connect();
  const db = client.db("plunko");
  const sessions = db.collection("profile_sessions");
  console.log("profile_sessions:", await sessions.createIndex({ wallet: 1 }, { name: "wallet_1" }));
  console.log("profile_sessions:", await sessions.createIndex({ expireAt: 1 }, { name: "expireAt_ttl", expireAfterSeconds: 0 }));
  console.log("Done.");
} catch (error) {
  // The name only: a driver message can carry the host.
  console.error(`Failed: ${error instanceof Error ? error.name : "unknown error"}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
