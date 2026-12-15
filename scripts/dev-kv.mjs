// A local stand-in for Upstash Redis's REST API, for `pnpm dev` only: one POST per command, the
// commands Plunko uses, kept in memory (gone when it stops). The server accepts its http:// URL
// only when NODE_ENV is "development" (server/services/kv.ts). Never deployed.
import { createServer } from "node:http";

const PORT = Number(process.env.DEV_KV_PORT ?? 8079);
const TOKEN = "dev-local";
const strings = new Map();
const hashes = new Map();
const sets = new Map();
const expiry = new Map();

function alive(key) {
  const at = expiry.get(key);
  if (at !== undefined && at <= Date.now()) {
    strings.delete(key);
    expiry.delete(key);
  }
}

function run([op, key, ...rest]) {
  alive(key);
  switch (op) {
    case "SET": {
      if (rest.includes("NX") && strings.has(key)) return null;
      strings.set(key, rest[0]);
      const ex = rest.indexOf("EX");
      if (ex >= 0) expiry.set(key, Date.now() + Number(rest[ex + 1]) * 1000);
      return "OK";
    }
    case "GET":
      return strings.get(key) ?? null;
    case "DEL":
      for (const k of [key, ...rest]) {
        strings.delete(k);
        hashes.delete(k);
        sets.delete(k);
      }
      return 1;
    case "HSET":
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(rest[0], rest[1]);
      return 1;
    case "HEXISTS":
      return hashes.get(key)?.has(rest[0]) ? 1 : 0;
    case "HLEN":
      return hashes.get(key)?.size ?? 0;
    case "HDEL":
      return hashes.get(key)?.delete(rest[0]) ? 1 : 0;
    case "HGETALL":
      return [...(hashes.get(key) ?? new Map()).entries()].flat();
    case "SADD":
      if (!sets.has(key)) sets.set(key, new Set());
      sets.get(key).add(rest[0]);
      return 1;
    case "SREM":
      return sets.get(key)?.delete(rest[0]) ? 1 : 0;
    case "SCARD":
      return sets.get(key)?.size ?? 0;
    default:
      throw new Error(`dev-kv: ${op} is not supported`);
  }
}

createServer((req, res) => {
  if (req.method !== "POST" || req.headers.authorization !== `Bearer ${TOKEN}`) {
    res.writeHead(401).end(JSON.stringify({ error: "unauthorized" }));
    return;
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    try {
      const result = run(JSON.parse(body).map(String));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ result }));
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ error: String(error.message ?? error) }));
    }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`[dev-kv] Redis stand-in on http://127.0.0.1:${PORT} (memory only)`));
