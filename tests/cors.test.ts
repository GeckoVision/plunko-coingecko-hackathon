import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";

import { allowedOriginsFromEnv, createCorsMiddleware, isLoopbackApiHost } from "../server/_core/cors";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

async function testServer(
  options: Parameters<typeof createCorsMiddleware>[0] = {
    allowedOrigins: new Set(["https://kobby.example.test"]),
    allowLoopbackDev: false,
  },
): Promise<string> {
  const app = express();
  app.use(createCorsMiddleware(options));
  app.get("/read", (_req, res) => res.json({ ok: true }));
  app.post("/write", (_req, res) => res.json({ ok: true }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

describe("API CORS", () => {
  it("allows a same-origin POST, which browsers send with an Origin header", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: { Origin: base },
    });
    expect(response.status).toBe(200);
  });

  it("treats the forwarded host as the public origin behind Vercel", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: { Origin: "https://kobby.vercel.app", "X-Forwarded-Host": "kobby.vercel.app" },
    });
    expect(response.status).toBe(200);
  });

  it.each(["GET", "POST", "OPTIONS"])("rejects %s from an unknown origin", async (method) => {
    const base = await testServer();
    const response = await fetch(`${base}/${method === "GET" ? "read" : "write"}`, {
      method,
      headers: { Origin: "https://evil.example.test" },
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("allows an origin from the explicit allow-list with an exact origin, no credentials", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/read`, {
      headers: { Origin: "https://kobby.example.test" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://kobby.example.test");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(response.headers.get("vary")).toContain("Origin");
  });

  it("parses KOBBY_ALLOWED_ORIGINS and never accepts a wildcard", () => {
    expect([...allowedOriginsFromEnv(" https://a.test/ ,*, ftp://x.test, http://b.test:8080")]).toEqual(
      ["https://a.test", "http://b.test:8080"],
    );
    expect(allowedOriginsFromEnv(undefined).size).toBe(0);
  });

  it("allows a loopback origin to a loopback API only in local dev", async () => {
    const dev = await testServer({ allowedOrigins: new Set(), allowLoopbackDev: true });
    const ok = await fetch(`${dev}/read`, { headers: { Origin: "http://localhost:8081" } });
    expect(ok.status).toBe(200);
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = null;

    const prod = await testServer({ allowedOrigins: new Set(), allowLoopbackDev: false });
    const denied = await fetch(`${prod}/read`, { headers: { Origin: "http://localhost:8081" } });
    expect(denied.status).toBe(403);
  });

  it("keeps native no-Origin requests working", async () => {
    const base = await testServer();
    const native = await fetch(`${base}/write`, { method: "POST" });
    expect(native.status).toBe(200);
    expect(native.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("recognises loopback hosts", () => {
    expect(isLoopbackApiHost("127.0.0.42")).toBe(true);
    expect(isLoopbackApiHost("[::1]")).toBe(true);
    expect(isLoopbackApiHost("app.localhost.")).toBe(true);
    expect(isLoopbackApiHost("kobby.vercel.app")).toBe(false);
  });
});
