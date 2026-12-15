import { describe, expect, it } from "vitest";

import {
  DEFAULT_BADGE_DAILY_SOL,
  DEFAULT_BADGE_MIN_BALANCE_SOL,
  badgeAssetSeed,
  badgeCluster,
  badgeCollection,
  badgeDailySol,
  badgeMinBalanceSol,
  badgeMinterSecret,
  badgeRpcUrl,
  badgeSeedSecret,
  badgesEnabled,
} from "../server/services/badge-config";
import { COLLECTION, SEED_HEX, minterKey } from "./helpers/badge-fakes";

describe("the badge switch", () => {
  it("is off unless it says on", () => {
    expect(badgesEnabled({})).toBe(false);
    expect(badgesEnabled({ KOBBY_BADGES_ENABLED: "on" })).toBe(true);
    expect(badgesEnabled({ KOBBY_BADGES_ENABLED: " ON " })).toBe(true);
    for (const value of ["off", "0", "false", "maybe", "enabled?", "  "]) {
      expect(badgesEnabled({ KOBBY_BADGES_ENABLED: value }), value).toBe(false);
    }
  });

  it("an unreadable value is off even in the test runner; unset is on there", () => {
    expect(badgesEnabled({ NODE_ENV: "test" })).toBe(true);
    expect(badgesEnabled({ NODE_ENV: "test", KOBBY_BADGES_ENABLED: "maybe" })).toBe(false);
    expect(badgesEnabled({ NODE_ENV: "production" })).toBe(false);
  });
});

describe("the cluster", () => {
  it("is devnet unless it says exactly mainnet", () => {
    expect(badgeCluster({})).toBe("devnet");
    for (const value of ["devnet", "Mainnet", "mainnet-beta", " mainnet", "main", ""]) {
      expect(badgeCluster({ KOBBY_BADGE_CLUSTER: value }), value).toBe("devnet");
    }
    expect(badgeCluster({ KOBBY_BADGE_CLUSTER: "mainnet" })).toBe("mainnet");
  });

  it("picks the node for the cluster, and never the mainnet RPC for devnet", () => {
    expect(badgeRpcUrl({ SOLANA_RPC_URL: "https://keyed.example/abc" })).toBe("https://api.devnet.solana.com");
    expect(badgeRpcUrl({ KOBBY_BADGE_CLUSTER: "mainnet", SOLANA_RPC_URL: "https://keyed.example/abc" })).toBe("https://keyed.example/abc");
    expect(badgeRpcUrl({ KOBBY_BADGE_CLUSTER: "mainnet" })).toBe("https://api.mainnet-beta.solana.com");
    expect(badgeRpcUrl({ KOBBY_BADGE_RPC_URL: "https://own.example" })).toBe("https://own.example");
  });
});

describe("the money limits", () => {
  it("the daily cap defaults to 0.1 SOL and never goes above it", () => {
    expect(badgeDailySol({})).toBe(DEFAULT_BADGE_DAILY_SOL);
    expect(badgeDailySol({ KOBBY_BADGE_DAILY_SOL: "0.02" })).toBe(0.02);
    for (const value of ["5", "-1", "0", "lots", "NaN"]) expect(badgeDailySol({ KOBBY_BADGE_DAILY_SOL: value }), value).toBe(0.1);
  });

  it("the minimum payer balance defaults to 0.01 SOL and never goes below it", () => {
    expect(badgeMinBalanceSol({})).toBe(DEFAULT_BADGE_MIN_BALANCE_SOL);
    expect(badgeMinBalanceSol({ KOBBY_BADGE_MIN_BALANCE_SOL: "0.05" })).toBe(0.05);
    for (const value of ["0.001", "-1", "0", "none"]) expect(badgeMinBalanceSol({ KOBBY_BADGE_MIN_BALANCE_SOL: value }), value).toBe(0.01);
  });
});

describe("the collection, the minter key and the seed secret", () => {
  it("reads a collection address, and null for anything else", () => {
    expect(badgeCollection({ KOBBY_BADGE_COLLECTION: COLLECTION })).toBe(COLLECTION);
    expect(badgeCollection({})).toBeNull();
    expect(badgeCollection({ KOBBY_BADGE_COLLECTION: "not-an-address" })).toBeNull();
  });

  it("reads the minter key as base58 or as a keygen JSON array, and null for anything else", () => {
    const minter = minterKey();
    const fromBase58 = badgeMinterSecret({ KOBBY_BADGE_MINTER_KEY: minter.secretBase58 });
    expect(fromBase58).toHaveLength(64);
    const fromJson = badgeMinterSecret({ KOBBY_BADGE_MINTER_KEY: JSON.stringify(Array.from(fromBase58 as Uint8Array)) });
    expect(fromJson).toEqual(fromBase58);
    expect(badgeMinterSecret({})).toBeNull();
    expect(badgeMinterSecret({ KOBBY_BADGE_MINTER_KEY: "hello" })).toBeNull();
    expect(badgeMinterSecret({ KOBBY_BADGE_MINTER_KEY: "[1,2,3]" })).toBeNull();
    expect(badgeMinterSecret({ KOBBY_BADGE_MINTER_KEY: "[" })).toBeNull();
  });

  it("reads the seed secret only as 64 hex characters", () => {
    expect(badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: SEED_HEX })).toHaveLength(32);
    expect(badgeSeedSecret({})).toBeNull();
    expect(badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: "abcd" })).toBeNull();
    expect(badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: "z".repeat(64) })).toBeNull();
  });

  it("derives a 32-byte seed that depends on the secret, the kind and the wallet", () => {
    const secret = badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: SEED_HEX }) as Uint8Array;
    const other = badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: "22".repeat(32) }) as Uint8Array;
    const a = badgeAssetSeed(secret, "goal-signed", COLLECTION);
    expect(a).toHaveLength(32);
    expect(badgeAssetSeed(secret, "goal-signed", COLLECTION)).toEqual(a);
    expect(badgeAssetSeed(other, "goal-signed", COLLECTION)).not.toEqual(a);
    expect(badgeAssetSeed(secret, "goal-signed", "11111111111111111111111111111111")).not.toEqual(a);
  });
});

describe("the badge scripts' arguments", () => {
  it("default to devnet and simulate only", async () => {
    const { parseBadgeArgs } = await import("../scripts/badges-common");
    const args = parseBadgeArgs(["--keypair", "/tmp/k.json"]);
    expect(args.cluster).toBe("devnet");
    expect(args.broadcast).toBe(false);
    expect(args.rpcUrl).toBe("https://api.devnet.solana.com");
  });

  it("refuse mainnet unless --mainnet is passed too, and refuse a mixed request", async () => {
    const { parseBadgeArgs } = await import("../scripts/badges-common");
    expect(() => parseBadgeArgs(["--keypair", "/tmp/k.json", "--cluster", "mainnet"])).toThrow(/Refusing mainnet/);
    expect(() => parseBadgeArgs(["--keypair", "/tmp/k.json", "--cluster", "mainnet", "--broadcast"])).toThrow(/Refusing mainnet/);
    expect(() => parseBadgeArgs(["--keypair", "/tmp/k.json", "--mainnet"])).toThrow(/Choose one/);
    expect(() => parseBadgeArgs(["--keypair", "/tmp/k.json", "--cluster", "testnet"])).toThrow(/devnet or mainnet/);
    expect(() => parseBadgeArgs(["--cluster", "devnet"])).toThrow(/--keypair/);
    const mainnet = parseBadgeArgs(["--keypair", "/tmp/k.json", "--cluster", "mainnet", "--mainnet"]);
    expect(mainnet.cluster).toBe("mainnet");
    expect(mainnet.broadcast).toBe(false);
  });
});
