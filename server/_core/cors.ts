import type { Request, RequestHandler } from "express";
import { BlockList, isIP } from "node:net";

const LOOPBACK_IPS = new BlockList();
LOOPBACK_IPS.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK_IPS.addAddress("::1", "ipv6");
LOOPBACK_IPS.addSubnet("::ffff:127.0.0.0", 104, "ipv6");

export function isLoopbackApiHost(hostname: string): boolean {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (normalized === "localhost" || normalized.endsWith(".localhost")) return true;
  const family = isIP(normalized);
  if (family === 0) return false;
  return LOOPBACK_IPS.check(normalized, family === 4 ? "ipv4" : "ipv6");
}

function parseOrigin(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url;
  } catch {
    return null;
  }
}

/** KOBBY_ALLOWED_ORIGINS: comma-separated exact origins, e.g. "https://example.com". */
export function allowedOriginsFromEnv(raw = process.env.KOBBY_ALLOWED_ORIGINS): Set<string> {
  const origins = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "*") continue;
    const url = parseOrigin(trimmed);
    if (url) origins.add(url.origin);
  }
  return origins;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const first = raw?.split(",")[0]?.trim();
  return first ? first.toLowerCase() : undefined;
}

/**
 * Browsers send Origin on same-origin POSTs too, so the web build calling its own /api must
 * pass. Vercel puts the public host in x-forwarded-host; locally the Host header is it.
 */
function isSameOrigin(req: Request, origin: URL): boolean {
  const host = firstHeader(req.headers["x-forwarded-host"]) ?? firstHeader(req.headers.host);
  return Boolean(host) && origin.host.toLowerCase() === host;
}

export type CorsOptions = {
  allowedOrigins?: Set<string>;
  /** Local dev: Expo web on localhost:8081 calls the API on localhost:3000. */
  allowLoopbackDev?: boolean;
};

export function createCorsMiddleware(options: CorsOptions = {}): RequestHandler {
  const allowedOrigins = options.allowedOrigins ?? allowedOriginsFromEnv();
  const allowLoopbackDev = options.allowLoopbackDev ?? process.env.NODE_ENV !== "production";

  return (req, res, next) => {
    const origin = req.headers.origin;
    res.vary("Origin");

    // Native requests carry no Origin; CORS is a browser control and does not apply.
    if (!origin) {
      next();
      return;
    }
    const url = parseOrigin(origin);
    if (!url) {
      res.status(403).json({ error: "origin_not_allowed" });
      return;
    }
    if (isSameOrigin(req, url)) {
      next();
      return;
    }
    const allowed =
      allowedOrigins.has(url.origin) ||
      (allowLoopbackDev && isLoopbackApiHost(url.hostname) && isLoopbackApiHost(req.hostname));
    if (!allowed) {
      res.status(403).json({ error: "origin_not_allowed" });
      return;
    }

    // An exact origin, never "*". No credentials: Plunko has no cookies or sessions.
    res.header("Access-Control-Allow-Origin", url.origin);
    res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Accept, X-Requested-With");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  };
}
