import { readFileSync, readdirSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp, type AppOptions } from "../server/_core/app";
import { EVENT_LOG_KEYS, eventInputSchema, eventLogLine, eventsEnabled, recordEvent } from "../server/services/events";
import { countryDetail, EVENT_DETAILS, EVENT_NAMES, EVENT_PATH, EVENT_SURFACES, eventRequest, momentDetail, planDetail, returnBucket, signatureDetail, signatureOutcome, type PlunkoEvent } from "../shared/events";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const WALLET = "Eqe1TL2D4Dj6aYJHrVxF4vuHmSMyGwQQSQRurwGP1Rwm";
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
const GOAL_SET: PlunkoEvent = { name: "goal_set", surface: "app", detail: "named" };

let server: Server | null = null;
const savedSwitch = process.env.KOBBY_EVENTS_ENABLED;

afterEach(async () => {
  vi.restoreAllMocks();
  if (savedSwitch === undefined) delete process.env.KOBBY_EVENTS_ENABLED;
  else process.env.KOBBY_EVENTS_ENABLED = savedSwitch;
  if (!server) return;
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = null;
});

async function start(options: AppOptions = {}): Promise<string> {
  server = createApp(options).listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

const post = (base: string, body: unknown) => fetch(`${base}${EVENT_PATH}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ json: body }) });

describe("the eleven anonymous events: what may be sent", () => {
  it("has exactly eleven names, each with a short fixed list of details", () => {
    expect(EVENT_NAMES).toEqual([
      "goal_set",
      "number_seen",
      "plan_changed",
      "signature_result",
      "moment_shown",
      "return_open",
      "sign_in",
      "add_money_open",
      "sign_open",
      "deposit_signed",
      "country_chosen",
    ]);
    expect(EVENT_SURFACES).toEqual(["app", "web"]);
    expect(EVENT_DETAILS.plan_changed).toEqual(["conservative", "balanced", "aggressive"]);
    expect(EVENT_DETAILS.signature_result).toHaveLength(9);
    for (const name of EVENT_NAMES) {
      expect(EVENT_DETAILS[name].length, name).toBeLessThanOrEqual(9);
      // A detail is a short lowercase word from the list: it has no room for an address, a name or an amount.
      for (const detail of EVENT_DETAILS[name]) expect(detail, `${name}.${detail}`).toMatch(/^[a-z0-9_]{1,20}$/);
    }
  });

  it("accepts every listed pair on both surfaces", () => {
    for (const name of EVENT_NAMES) {
      for (const detail of EVENT_DETAILS[name]) {
        for (const surface of EVENT_SURFACES) expect(eventInputSchema.safeParse({ name, surface, detail }).success, `${name}/${detail}/${surface}`).toBe(true);
      }
    }
  });

  it("rejects a payload that carries a wallet address, in any field", () => {
    expect(eventInputSchema.safeParse({ ...GOAL_SET, wallet: WALLET }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...GOAL_SET, owner: WALLET }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...GOAL_SET, detail: WALLET }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...GOAL_SET, surface: WALLET }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...GOAL_SET, name: WALLET }).success).toBe(false);
  });

  it("rejects any extra field: a goal name, an amount, an id, a signature, free text", () => {
    for (const extra of [{ goalName: "Lisbon" }, { amount: 50 }, { usd: 50 }, { id: "a1b2" }, { installId: "a1b2" }, { sessionId: "a1b2" }, { signature: SIGNATURE }, { note: "hello" }, { props: {} }, { userAgent: "x" }, { ip: "1.2.3.4" }]) {
      expect(eventInputSchema.safeParse({ ...GOAL_SET, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
  });

  it("rejects a detail off the list, a detail from another event, a missing field and an unknown name", () => {
    expect(eventInputSchema.safeParse({ ...GOAL_SET, detail: "Lisbon" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ ...GOAL_SET, detail: "deposit_ok" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "plan_changed", surface: "app", detail: "bold" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "plan_changed", surface: "app", detail: "30" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "goal_set", surface: "app" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "goal_set", detail: "named" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "goal_set", surface: "ios", detail: "named" }).success).toBe(false);
    expect(eventInputSchema.safeParse({ name: "page_view", surface: "app", detail: "named" }).success).toBe(false);
    expect(eventInputSchema.safeParse(null).success).toBe(false);
    expect(eventInputSchema.safeParse("goal_set").success).toBe(false);
  });

  it("turns what the app knows into a listed detail, never into the thing itself", () => {
    expect(signatureDetail("deposit", "ok")).toBe("deposit_ok");
    expect(signatureOutcome("You closed the wallet before signing.")).toBe("cancelled");
    expect(signatureOutcome("User rejected the request")).toBe("cancelled");
    expect(signatureOutcome("Plunko stopped this: the amount differs.")).toBe("refused");
    expect(signatureOutcome(null)).toBe("refused");
    expect([planDetail("conservative"), planDetail("balanced"), planDetail("aggressive"), planDetail(50), planDetail("bold"), planDetail(null)]).toEqual(["conservative", "balanced", "aggressive", null, null, null]);
    expect([returnBucket(0), returnBucket(1), returnBucket(2), returnBucket(6), returnBucket(7), returnBucket(29), returnBucket(30), returnBucket(400), returnBucket(Number.NaN)]).toEqual([
      null,
      "day_1",
      "day_2_6",
      "day_2_6",
      "day_7_29",
      "day_7_29",
      "day_30_plus",
      "day_30_plus",
      null,
    ]);
    expect([momentDetail("deposit", false), momentDetail("withdraw", false), momentDetail("deposit", true), momentDetail("withdraw", true)]).toEqual(["deposit", "withdraw", "try_in", "try_out"]);
    for (const name of EVENT_NAMES) for (const detail of EVENT_DETAILS[name]) expect(typeof detail).toBe("string");
  });
});

describe("the log line: one per event, and only the allowed keys", () => {
  const now = new Date("2026-12-09T23:59:59.000Z");

  it("is exactly the four keys, in order, with the UTC day", () => {
    const line = eventLogLine({ name: "signature_result", surface: "web", detail: "deposit_cancelled" }, now);
    expect(line).toBe('{"plunko_event":"signature_result","surface":"web","detail":"deposit_cancelled","day":"2026-12-09"}');
    expect(Object.keys(JSON.parse(line))).toEqual([...EVENT_LOG_KEYS]);
    expect(EVENT_LOG_KEYS).toEqual(["plunko_event", "surface", "detail", "day"]);
  });

  it("holds only the allowed keys and listed values for every event", () => {
    for (const name of EVENT_NAMES) {
      for (const detail of EVENT_DETAILS[name]) {
        const parsed = JSON.parse(eventLogLine({ name, surface: "app", detail } as PlunkoEvent, now)) as Record<string, string>;
        expect(Object.keys(parsed).sort()).toEqual([...EVENT_LOG_KEYS].sort());
        expect(parsed.plunko_event).toBe(name);
        expect(EVENT_DETAILS[name] as readonly string[]).toContain(parsed.detail);
        expect(parsed.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // No time of day, so two events cannot be told apart or lined up with a request log.
        expect(JSON.stringify(parsed)).not.toMatch(/T\d{2}:|\d{2}:\d{2}/);
      }
    }
  });

  it("is on only when the switch is exactly \"on\", and off by default", () => {
    expect(eventsEnabled({})).toBe(false);
    for (const value of ["", "ON", "On", " on", "on ", "true", "1", "yes", "off"]) expect(eventsEnabled({ KOBBY_EVENTS_ENABLED: value }), JSON.stringify(value)).toBe(false);
    expect(eventsEnabled({ KOBBY_EVENTS_ENABLED: "on" })).toBe(true);
    // The test runner does not switch it on by itself.
    expect(eventsEnabled({ NODE_ENV: "test" })).toBe(false);
  });

  it("writes one line when on, and nothing at all when off", () => {
    const lines: string[] = [];
    const deps = (value?: string) => ({ env: value === undefined ? {} : { KOBBY_EVENTS_ENABLED: value }, log: (line: string) => lines.push(line), now: () => now });
    expect(recordEvent(GOAL_SET, deps())).toEqual({ counted: false });
    expect(recordEvent(GOAL_SET, deps("true"))).toEqual({ counted: false });
    expect(lines).toEqual([]);
    expect(recordEvent(GOAL_SET, deps("on"))).toEqual({ counted: true });
    expect(lines).toEqual(['{"plunko_event":"goal_set","surface":"app","detail":"named","day":"2026-12-09"}']);
  });

  it("has no database, no third party and no view of the request", () => {
    const service = read("server/services/events.ts");
    expect(service).not.toMatch(/fetch\(|https?:\/\/|mongodb|postgres|redis|writeFile|appendFile|\bfs\b|cache/i);
    // It is never handed the request: no req, no headers, no forwarded address.
    expect(service).not.toMatch(/\breq\b|headers\b|x-forwarded|\.ip\b|setHeader|ctx\b/);
    const router = read("server/routers/kobby.ts");
    expect(router).toMatch(/event: publicProcedure\.input\(eventInputSchema\)\.mutation\(\(\{ input \}\) => recordEvent\(input\)\),/);
  });
});

describe("kobby.event over HTTP", () => {
  it("answers without counting while the switch is off, and sets no cookie", async () => {
    delete process.env.KOBBY_EVENTS_ENABLED;
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const base = await start();
    const response = await post(base, GOAL_SET);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toMatchObject({ result: { data: { json: { counted: false } } } });
    expect(log).not.toHaveBeenCalled();
  });

  it("counts the client's own request shape with one line of the allowed keys, and logs nothing about the caller", async () => {
    process.env.KOBBY_EVENTS_ENABLED = "on";
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const base = await start();
    const { url, init } = eventRequest(base, "moment_shown", "app", "try_in");
    const response = await fetch(url, { ...init, headers: { ...init.headers, "user-agent": "PlunkoTest/1.0", "x-forwarded-for": "203.0.113.9", cookie: "sid=abc" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(log.mock.calls[0]).toHaveLength(1);
    expect(Object.keys(JSON.parse(line))).toEqual([...EVENT_LOG_KEYS]);
    expect(JSON.parse(line)).toMatchObject({ plunko_event: "moment_shown", surface: "app", detail: "try_in" });
    expect(line).not.toMatch(/PlunkoTest|203\.0\.113\.9|sid=abc|127\.0\.0\.1/);
  });

  it("rejects an address, an extra field and free text with 400, and counts none of them", async () => {
    process.env.KOBBY_EVENTS_ENABLED = "on";
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const base = await start();
    for (const bad of [{ ...GOAL_SET, wallet: WALLET }, { ...GOAL_SET, detail: WALLET }, { ...GOAL_SET, goalName: "Lisbon" }, { ...GOAL_SET, id: "a1b2c3" }, { ...GOAL_SET, detail: "I am saving for Lisbon" }, { name: "page_view", surface: "app", detail: "x" }]) {
      const response = await post(base, bad);
      expect(response.status, JSON.stringify(bad)).toBe(400);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("is rate-limited on its own, per IP", async () => {
    delete process.env.KOBBY_EVENTS_ENABLED;
    const base = await start({ eventPerMinute: 2 });
    expect((await post(base, GOAL_SET)).status).toBe(200);
    expect((await post(base, GOAL_SET)).status).toBe(200);
    const third = await post(base, GOAL_SET);
    expect(third.status).toBe(429);
    // The limit is the event's own: other calls still answer.
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect(read("server/_core/app.ts")).toMatch(/limiter\(options\.eventPerMinute \?\? 30, \(path\) => !path\.includes\(EVENT_PROCEDURE\)\)/);
  });

  it("never renames an existing kobby.* procedure", () => {
    const router = read("server/routers/kobby.ts");
    for (const name of ["portfolio", "token", "claimStatus", "claimPrepare", "tradeStatus", "swapPrepare", "positionOpenPrepare", "positionClosePrepare", "vaultDepositPrepare", "vaultWithdrawPrepare", "vaultInstant", "vaultRates", "vaultPosition", "badgeStatus", "badgeMint", "catalog", "pool", "savingRates", "backtest", "explainPlan", "weather", "coingeckoStatus", "event"]) {
      expect(router, name).toMatch(new RegExp(`\\n  ${name}: publicProcedure`));
    }
  });
});

describe("the client: fire and forget, three fields, no credentials", () => {
  it("sends a POST whose body is the three fields and nothing else", () => {
    const { url, init } = eventRequest("https://example.test/", "plan_changed", "web", "balanced");
    expect(url).toBe("https://example.test/api/trpc/kobby.event");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(Object.keys(init.headers)).toEqual(["content-type"]);
    expect(JSON.parse(init.body)).toEqual({ json: { name: "plan_changed", surface: "web", detail: "balanced" } });
  });

  it("never waits, never throws and never stores an id", () => {
    const client = read("lib/data/events.ts");
    expect(client).toMatch(/void fetch\(url, init\)\.catch\(\(\) => undefined\);/);
    expect(client).toMatch(/\} catch \{/);
    expect(client).not.toMatch(/await |AsyncStorage|SecureStore|localStorage|randomUUID|getRandomBytes|installId|deviceId|Application\.|Constants\.(installationId|sessionId)/);
    expect(client).not.toMatch(/console\.(log|warn|error)/);
  });

  it("keeps the server switch's name out of everything the app bundles", () => {
    for (const file of ["shared/events.ts", "lib/data/events.ts"]) expect(read(file), file).not.toMatch(/KOBBY_[A-Z_]+/);
  });

  it("is called only with a literal or a bucketing helper: no state, no address, no amount", () => {
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []));
    const calls: string[] = [];
    for (const file of [...walk("app"), ...walk("components"), ...walk("lib")]) {
      if (file === "lib/data/events.ts") continue;
      for (const match of read(file).matchAll(/\btrack(?:Once)?\(([^;]*)\);/g)) calls.push(`${file}: ${match[1]}`);
    }
    // goal_set x2, number_seen x2, plan_changed x3 (the profile screen, its detail, and the Higher yield warning), signature_result x4, moment_shown, return_open,
    // and the funnel: sign_in, add_money_open, sign_open, deposit_signed.
    // and country_chosen, once, when onboarding finishes.
    expect(calls).toHaveLength(18);
    const seen = new Set<string>();
    for (const call of calls) {
      const name = /"(goal_set|number_seen|plan_changed|signature_result|moment_shown|return_open|sign_in|add_money_open|sign_open|deposit_signed|country_chosen)"/.exec(call)?.[1];
      expect(name, call).toBeTruthy();
      seen.add(name as string);
      const detail = call.slice(call.indexOf(`"${name}"`) + (name as string).length + 2);
      expect(detail, call).toMatch(/^, ("(named|unnamed|monthly|past_days)"|cleanGoalName\([^)]*\) \? "named" : "unnamed"|detail|openBucket|momentDetail\(kind, trial\)|signatureDetail\(.*\)|method|firstWay|depositDetail\(\{ trial, first \}\)|walletUsdc !== null && walletUsdc >= 1 \? "funded" : "unfunded"|country)\)?$/);
      expect(detail, call).not.toMatch(/address|owner|wallet\.|goalName|state\.|usd|amount|target|signature\b(?!Detail|Outcome)/);
    }
    expect([...seen].sort()).toEqual([...EVENT_NAMES].sort());
  });
});

describe("the privacy page says so", () => {
  it("adds one sentence on anonymous counts, with no wallet or personal data", () => {
    const page = read("site/privacy/index.html");
    // The page states the number of events: a new event needs the page (and its date) updated too.
    expect(EVENT_NAMES.length).toBe(11);
    expect(page).toMatch(/<strong>Anonymous counts\.<\/strong> The app tells our server when one of eleven steps happens \(for example, "a goal was set", or which of the offered countries you picked in the first screens; never your location\), and our server keeps a count per day that holds no wallet address, no goal name, no amount and no other personal data\./);
    // The page no longer says there are no analytics at all: it says none from a third party.
    expect(page).not.toMatch(/no analytics or advertising trackers|No analytics, advertising/i);
    expect(page).toMatch(/no third-party analytics/);
    expect(page).toMatch(/no cookies/);
  });
});

describe("country_chosen", () => {
  it("carries only the offered country the saver picked", () => {
    expect(EVENT_DETAILS.country_chosen).toEqual(["bo", "py", "ar", "br", "other"]);
    expect(countryDetail("BR")).toBe("br");
    expect(countryDetail("other")).toBe("other");
    expect(countryDetail(null)).toBeNull();
    expect(eventInputSchema.safeParse({ name: "country_chosen", surface: "app", detail: "br" }).success).toBe(true);
    expect(eventInputSchema.safeParse({ name: "country_chosen", surface: "app", detail: "us" }).success).toBe(false);
  });

  it("is sent once, when onboarding finishes", () => {
    const onboarding = readFileSync(join(__dirname, "..", "app", "onboarding.tsx"), "utf8");
    expect(onboarding).toMatch(/const country = countryDetail\(state\.country\);\n\s*if \(country\) track\("country_chosen", country\);/);
  });
});
