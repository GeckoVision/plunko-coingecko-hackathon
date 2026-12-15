import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BADGE_METADATA_BASE,
  BadgeRequestError,
  ONCHAIN_BADGES,
  ONCHAIN_BADGE_COPY,
  ONCHAIN_BADGE_KINDS,
  badgeExplorerUrl,
  badgeMetadata,
  badgeRowLine,
  badgeRowState,
  badgeUri,
  buildBadgeRequestMessage,
  collectionMetadata,
  verifyBadgeRequest,
} from "../shared/onchain-badges";
import { NOW, signedRequest, testWallet } from "./helpers/badge-fakes";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const wallet = testWallet(5);

/** Comments say why the rules exist and may name them; only code and copy are checked. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

// Founder rule for badge copy (spec 14, 9 Dec 2026). "layer" is the house rule from 1 Dec.
const BANNED = [/\btokens?\b/i, /\brewards?\b/i, /\binvest/i, /\blayers?\b/i, /\bsafe/i, /\bguarantee/i, /\bKobby\b/];
const BASE58_ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

describe("badge copy", () => {
  const files = ["shared/onchain-badges.ts", "components/kobby/onchain-badges.tsx", ...["collection", ...ONCHAIN_BADGE_KINDS].map((name) => `public/badges/${name}.json`)];
  for (const file of files) {
    it(`${file} uses none of the banned words`, () => {
      const code = withoutComments(read(file));
      for (const pattern of BANNED) expect(code, `${file} matches ${pattern}`).not.toMatch(pattern);
    });
  }

  it("every state of every kind has a line, and the app is called Plunko", () => {
    for (const kind of ONCHAIN_BADGE_KINDS) {
      for (const state of ["locked", "eligible", "signing", "minting", "minted", "pending", "failed", "paused"] as const) {
        expect(badgeRowLine(kind, state).length).toBeGreaterThan(5);
      }
      expect(ONCHAIN_BADGES[kind].kind).toBe(kind);
    }
    expect(ONCHAIN_BADGE_COPY.intro).toMatch(/^Plunko /);
    // "Nothing was sent" is only said where nothing can arrive.
    expect(ONCHAIN_BADGE_COPY.pending).not.toMatch(/Nothing was sent/);
    expect(ONCHAIN_BADGE_COPY.failed).toMatch(/Nothing was sent/);
    expect(ONCHAIN_BADGE_COPY.paused).toMatch(/Nothing was sent/);
  });

  it("the phone turns the server's locked into eligible only when it holds the proof", () => {
    expect(badgeRowState("locked", false)).toBe("locked");
    expect(badgeRowState("locked", true)).toBe("eligible");
    expect(badgeRowState("minted", false)).toBe("minted");
    expect(badgeRowState("paused", true)).toBe("paused");
    expect(badgeRowState("eligible", false)).toBe("eligible");
  });

  it("links to Solscan, with the cluster on devnet", () => {
    expect(badgeExplorerUrl({ asset: "Asset", signature: "Sig", cluster: "mainnet" })).toBe("https://solscan.io/tx/Sig");
    expect(badgeExplorerUrl({ asset: "Asset", signature: "Sig", cluster: "devnet" })).toBe("https://solscan.io/tx/Sig?cluster=devnet");
    expect(badgeExplorerUrl({ asset: "Asset", cluster: "devnet" })).toBe("https://solscan.io/account/Asset?cluster=devnet");
  });
});

describe("the badge request text", () => {
  it("is five plain lines and names the badge, the wallet, the time and a nonce", () => {
    const message = buildBadgeRequestMessage({ kind: "goal-signed", wallet: wallet.address, date: NOW, nonce: "abcdef12-3456" });
    expect(message.split("\n")).toEqual([
      "Plunko AI badge request",
      "Badge: goal-signed",
      `Wallet: ${wallet.address}`,
      "Date: 2026-12-09T12:00:00.000Z",
      "Nonce: abcdef123456",
    ]);
  });

  it("verifies a fresh request and refuses every changed part", () => {
    const request = signedRequest(wallet, "goal-signed", NOW);
    const check = (overrides: Partial<Parameters<typeof verifyBadgeRequest>[0]>) => () =>
      verifyBadgeRequest({ ...request, wallet: wallet.address, kind: "goal-signed", now: NOW, ...overrides });
    expect(check({})).not.toThrow();
    expect(check({ now: new Date(NOW.getTime() + 5 * 60_000 + 1) })).toThrow(BadgeRequestError);
    expect(check({ now: new Date(NOW.getTime() - 5 * 60_000 - 1) })).toThrow(/too old/);
    expect(check({ wallet: testWallet(6).address })).toThrow(/different wallet/);
    expect(check({ kind: "vault-saver" as "goal-signed" })).toThrow(/different badge/);
    expect(check({ message: request.message.replace("Plunko AI badge request", "Plunko AI goal commitment") })).toThrow(/not a badge request/);
    expect(check({ message: request.message.replace("12:00:00", "12:00:01") })).toThrow(/does not match/);
    expect(check({ signature: testWallet(6).sign(request.message) })).toThrow(/does not match/);
    expect(check({ signature: "not base58 !" })).toThrow(BadgeRequestError);
  });
});

describe("badge metadata served from the web build", () => {
  it("the committed JSON is exactly what the builder writes", () => {
    for (const kind of ONCHAIN_BADGE_KINDS) expect(JSON.parse(read(`public/badges/${kind}.json`))).toEqual(badgeMetadata(kind));
    expect(JSON.parse(read("public/badges/collection.json"))).toEqual(collectionMetadata());
  });

  it("follows the Core JSON shape and points at files that ship", () => {
    for (const kind of ONCHAIN_BADGE_KINDS) {
      const json = badgeMetadata(kind);
      expect(badgeUri(kind)).toBe(`${BADGE_METADATA_BASE}/${kind}.json`);
      expect(json.image).toBe(`${BADGE_METADATA_BASE}/${kind}.png`);
      expect(json.attributes).toEqual([
        { trait_type: "badge", value: kind },
        { trait_type: "series", value: "v1" },
      ]);
      expect(json.properties).toEqual({ files: [{ uri: json.image, type: "image/png" }], category: "image" });
      expect(existsSync(join(root, `public/badges/${kind}.png`))).toBe(true);
    }
    expect(existsSync(join(root, "public/badges/collection.png"))).toBe(true);
  });

  it("holds no personal data: no wallet address, no goal, no amount", () => {
    for (const name of ["collection", ...ONCHAIN_BADGE_KINDS]) {
      const text = read(`public/badges/${name}.json`);
      expect(text, name).not.toMatch(BASE58_ADDRESS);
      expect(text, name).not.toMatch(/\d{3,}/);
      expect(text, name).not.toMatch(/Wallet:|I commit/);
    }
  });

  it("the images are 1024 px square PNGs", () => {
    for (const name of ["collection", ...ONCHAIN_BADGE_KINDS]) {
      const png = readFileSync(join(root, `public/badges/${name}.png`));
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024]);
    }
  });

  it("Vercel serves the files before its catch-all: rewrites only, and no rule claims /badges", () => {
    const config = JSON.parse(read("vercel.json")) as { rewrites: { source: string; destination: string }[]; routes?: unknown };
    // `rewrites` run after the filesystem check, so an exported file wins over "/(.*)". The
    // legacy `routes` key would not give that order.
    expect(config.routes).toBeUndefined();
    const claiming = config.rewrites.filter((rule) => rule.source !== "/(.*)" && new RegExp(`^${rule.source}$`).test("/badges/goal-signed.json"));
    expect(claiming).toEqual([]);
    expect(config.rewrites.at(-1)).toEqual({ source: "/(.*)", destination: "/index.html" });
  });
});
