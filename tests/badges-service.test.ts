import { getCreateV2InstructionDataSerializer } from "@metaplex-foundation/mpl-core";
import { VersionedTransaction } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BADGE_COST_SOL, badgeAssetSeed, badgeSeedSecret } from "../server/services/badge-config";
import { BadgeSendError, CORE_PROGRAM, GENESIS_HASH, badgeAssetAddress, badgeStatus, mintBadge, mintsToday } from "../server/services/badges";
import { ONCHAIN_BADGE_COPY } from "../shared/onchain-badges";
import { COLLECTION, NOW, SEED_HEX, coreAccount, fakeDeps, signedCommitment, signedRequest, testWallet } from "./helpers/badge-fakes";

const wallet = testWallet(3);
const other = testWallet(4);
const SECRET = badgeSeedSecret({ KOBBY_BADGE_SEED_SECRET: SEED_HEX }) as Uint8Array;
const ASSET = badgeAssetAddress(SECRET, "goal-signed", wallet.address);

const mintInput = (overrides: Partial<Parameters<typeof mintBadge>[0]> = {}) => ({
  wallet: wallet.address,
  kind: "goal-signed" as const,
  request: signedRequest(wallet, "goal-signed", NOW),
  commitment: signedCommitment(wallet),
  ...overrides,
});

afterEach(() => vi.restoreAllMocks());

describe("the badge address", () => {
  it("is the same every time, and differs by wallet and by secret", () => {
    expect(badgeAssetAddress(SECRET, "goal-signed", wallet.address)).toBe(ASSET);
    expect(badgeAssetAddress(SECRET, "goal-signed", other.address)).not.toBe(ASSET);
    expect(badgeAssetAddress(new Uint8Array(32).fill(9), "goal-signed", wallet.address)).not.toBe(ASSET);
  });

  it("differs by kind: the kind is part of the signed seed text", () => {
    // Only one kind exists today, so the seed is checked directly with a second name.
    const a = badgeAssetSeed(SECRET, "goal-signed", wallet.address);
    const b = badgeAssetSeed(SECRET, "vault-saver" as "goal-signed", wallet.address);
    expect(a).not.toEqual(b);
  });
});

describe("the switch and the settings", () => {
  it("off or unreadable: status says off and reads nothing; mint is paused and builds nothing", async () => {
    for (const value of ["off", "maybe", undefined]) {
      const { deps, chain } = fakeDeps({ env: { KOBBY_BADGES_ENABLED: value } });
      expect(await badgeStatus(wallet.address, deps)).toEqual({ enabled: false, cluster: "devnet", badges: [] });
      expect(await mintBadge(mintInput(), deps)).toEqual({ state: "paused", reason: ONCHAIN_BADGE_COPY.paused });
      expect(chain.calls).toEqual([]);
      expect(chain.sent).toEqual([]);
    }
  });

  it("the cluster defaults to devnet", async () => {
    const { deps } = fakeDeps();
    expect((await badgeStatus(wallet.address, deps)).cluster).toBe("devnet");
    const mainnet = fakeDeps({ env: { KOBBY_BADGE_CLUSTER: "mainnet" } });
    expect((await badgeStatus(wallet.address, mainnet.deps)).cluster).toBe("mainnet");
  });

  it("a node on another chain than the setting pauses the mint before anything is built", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { deps, chain } = fakeDeps();
    chain.genesis = GENESIS_HASH.mainnet;
    expect((await mintBadge(mintInput(), deps)).state).toBe("paused");
    const reverse = fakeDeps({ env: { KOBBY_BADGE_CLUSTER: "mainnet" } });
    expect((await mintBadge(mintInput(), reverse.deps)).state).toBe("paused");
    expect(chain.sent).toEqual([]);
    expect(reverse.chain.sent).toEqual([]);
  });

  it("a missing collection, minter key or seed secret pauses badges", async () => {
    for (const name of ["KOBBY_BADGE_COLLECTION", "KOBBY_BADGE_MINTER_KEY", "KOBBY_BADGE_SEED_SECRET"]) {
      const { deps, chain } = fakeDeps({ env: { [name]: undefined } });
      expect((await badgeStatus(wallet.address, deps)).badges).toEqual([{ kind: "goal-signed", state: "paused" }]);
      expect((await mintBadge(mintInput(), deps)).state).toBe("paused");
      expect(chain.sent).toEqual([]);
    }
  });
});

describe("the money limits", () => {
  it("a payer below the minimum balance pauses before any build", async () => {
    const { deps, chain } = fakeDeps();
    chain.balance = 9_999_999;
    expect(await mintBadge(mintInput(), deps)).toEqual({ state: "paused", reason: ONCHAIN_BADGE_COPY.paused });
    expect((await badgeStatus(wallet.address, deps)).badges[0].state).toBe("paused");
    expect(chain.calls).not.toContain("getLatestBlockhash");
    expect(chain.sent).toEqual([]);
  });

  it("the daily cap counts the minter's successful transactions since 00:00 UTC", async () => {
    const today = Date.UTC(2026, 11, 9, 0, 0, 5) / 1000;
    const yesterday = Date.UTC(2026, 11, 8, 23, 59, 0) / 1000;
    const row = (blockTime: number | null, failed = false) => ({ signature: "s", blockTime, failed });
    expect(mintsToday([row(today), row(today, true), row(yesterday), row(null)], NOW)).toBe(2);

    // 0.1 SOL / 0.003288 = 30.4: thirty mints leave room, thirty-one do not.
    const under = fakeDeps();
    under.chain.signatures.set(under.minter.address, Array.from({ length: 30 }, () => row(today)));
    expect((await mintBadge(mintInput(), under.deps)).state).toBe("minted");
    const over = fakeDeps();
    over.chain.signatures.set(over.minter.address, Array.from({ length: 31 }, () => row(today)));
    expect(31 * BADGE_COST_SOL).toBeGreaterThanOrEqual(0.1);
    expect(await mintBadge(mintInput(), over.deps)).toEqual({ state: "paused", reason: ONCHAIN_BADGE_COPY.paused });
    expect(over.chain.sent).toEqual([]);
    // Yesterday's mints do not count.
    const old = fakeDeps();
    old.chain.signatures.set(old.minter.address, Array.from({ length: 200 }, () => row(yesterday)));
    expect((await mintBadge(mintInput(), old.deps)).state).toBe("minted");
  });

  it("a lower cap from the environment is honoured", async () => {
    const { deps, chain, minter } = fakeDeps({ env: { KOBBY_BADGE_DAILY_SOL: "0.005" } });
    chain.signatures.set(minter.address, [
      { signature: "a", blockTime: NOW.getTime() / 1000, failed: false },
      { signature: "b", blockTime: NOW.getTime() / 1000, failed: false },
    ]);
    expect((await mintBadge(mintInput(), deps)).state).toBe("paused");
  });
});

describe("the signed request", () => {
  it("refuses a request that is stale, from the future, for another wallet, or not signed by the wallet", async () => {
    const cases = [
      signedRequest(wallet, "goal-signed", new Date(NOW.getTime() - 5 * 60_000 - 1)),
      signedRequest(wallet, "goal-signed", new Date(NOW.getTime() + 5 * 60_000 + 1)),
      signedRequest(other, "goal-signed", NOW),
      { message: signedRequest(wallet, "goal-signed", NOW).message, signature: other.sign("something else") },
      { message: `${signedRequest(wallet, "goal-signed", NOW).message}\nExtra: line`, signature: signedRequest(wallet, "goal-signed", NOW).signature },
      { message: signedCommitment(wallet).message, signature: signedCommitment(wallet).signature },
    ];
    for (const request of cases) {
      const { deps, chain } = fakeDeps();
      const result = await mintBadge(mintInput({ request }), deps);
      expect(result.state).toBe("failed");
      expect(result).toHaveProperty("reason", expect.stringContaining("Nothing was sent to your wallet."));
      expect(chain.sent).toEqual([]);
      expect(chain.calls).not.toContain("getLatestBlockhash");
    }
  });

  it("accepts a request up to five minutes old", async () => {
    const { deps } = fakeDeps();
    const request = signedRequest(wallet, "goal-signed", new Date(NOW.getTime() - 5 * 60_000));
    expect((await mintBadge(mintInput({ request }), deps)).state).toBe("minted");
  });

  it("someone else cannot make Plunko mint into a wallet that never asked", async () => {
    // The attacker holds the victim's public signed goal text, but cannot sign the request as the victim.
    const { deps, chain } = fakeDeps();
    const result = await mintBadge(mintInput({ request: { message: signedRequest(wallet, "goal-signed", NOW).message, signature: other.sign(signedRequest(wallet, "goal-signed", NOW).message) } }), deps);
    expect(result.state).toBe("failed");
    expect(chain.sent).toEqual([]);
  });
});

describe("eligibility: the signed goal", () => {
  it("refuses with no commitment, one from another wallet, or one that was edited", async () => {
    const mine = signedCommitment(wallet);
    const cases = [
      undefined,
      signedCommitment(other),
      { ...signedCommitment(other), address: wallet.address },
      { ...mine, message: mine.message.replace("1,500", "9,500") },
      { ...mine, message: "Hello\nWallet: " + wallet.address, signature: wallet.sign("Hello\nWallet: " + wallet.address) },
    ];
    for (const commitment of cases) {
      const { deps, chain } = fakeDeps();
      const result = await mintBadge(mintInput({ commitment }), deps);
      expect(result.state, JSON.stringify(commitment?.address)).toBe("failed");
      expect(chain.sent).toEqual([]);
    }
  });

  it("status says locked until the badge exists: the proof lives on the phone", async () => {
    const { deps } = fakeDeps();
    expect(await badgeStatus(wallet.address, deps)).toEqual({ enabled: true, cluster: "devnet", badges: [{ kind: "goal-signed", state: "locked" }] });
  });
});

describe("minting", () => {
  it("builds one Core create: the wallet owns it and does not sign; the signers are the minter and the badge key", async () => {
    const { deps, chain, minter } = fakeDeps();
    const result = await mintBadge(mintInput(), deps);
    expect(result).toEqual({ state: "minted", asset: ASSET, signature: "sent-signature" });
    expect(chain.sent).toHaveLength(1);

    const tx = VersionedTransaction.deserialize(chain.sent[0]);
    const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
    expect(tx.message.header.numRequiredSignatures).toBe(2);
    expect(keys.slice(0, 2)).toEqual([minter.address, ASSET]);
    expect(tx.signatures).toHaveLength(2);
    expect(tx.signatures.every((signature) => signature.some((byte) => byte !== 0))).toBe(true);
    const walletIndex = keys.indexOf(wallet.address);
    expect(walletIndex).toBeGreaterThanOrEqual(2);
    expect(tx.message.isAccountSigner(walletIndex)).toBe(false);
    expect(tx.message.isAccountWritable(walletIndex)).toBe(false);
    expect(keys).toContain(COLLECTION);

    expect(tx.message.compiledInstructions).toHaveLength(1);
    const instruction = tx.message.compiledInstructions[0];
    expect(keys[instruction.programIdIndex]).toBe(CORE_PROGRAM);
    // Core createV2 account order: asset, collection, authority, payer, owner.
    const accounts = instruction.accountKeyIndexes.map((index) => keys[index]);
    expect(accounts.slice(0, 5)).toEqual([ASSET, COLLECTION, minter.address, minter.address, wallet.address]);

    const [data] = getCreateV2InstructionDataSerializer().deserialize(instruction.data);
    expect(data.name).toBe("Goal signed");
    expect(data.uri).toBe("https://plunkoai.vercel.app/badges/goal-signed.json");
    const plugins = data.plugins.__option === "Some" ? data.plugins.value : [];
    expect(plugins.map((pair) => pair.plugin.__kind)).toEqual(["Attributes"]);
    expect(JSON.stringify(plugins)).not.toMatch(/Royalties/);
    expect(JSON.stringify(plugins[0].plugin)).toContain('{"key":"earned","value":"2026-12-09"}');
    // Nothing personal goes on-chain: no goal text, no amount.
    const wire = Buffer.from(chain.sent[0]).toString("latin1");
    expect(wire).not.toContain("A trip");
    expect(wire).not.toContain("1,500");
  });

  it("the badge already exists: says minted and sends nothing", async () => {
    const { deps, chain } = fakeDeps();
    chain.accounts.set(ASSET, coreAccount());
    chain.signatures.set(ASSET, [{ signature: "create-signature", blockTime: 1, failed: false }]);
    expect(await mintBadge(mintInput(), deps)).toEqual({ state: "minted", asset: ASSET, signature: "create-signature" });
    expect(chain.sent).toEqual([]);
    expect(await badgeStatus(wallet.address, deps)).toEqual({
      enabled: true,
      cluster: "devnet",
      badges: [{ kind: "goal-signed", state: "minted", asset: ASSET, signature: "create-signature" }],
    });
  });

  it("a second mint is refused by the chain and reads as minted, never as a second badge", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // Two instances race: the other one's create lands first, so this send is rejected.
    const { deps, chain } = fakeDeps({
      onSend: (state) => {
        state.accounts.set(ASSET, coreAccount());
        throw new BadgeSendError("rejected", "account already in use");
      },
    });
    const result = await mintBadge(mintInput(), deps);
    expect(result.state).toBe("minted");
    expect(result).toHaveProperty("asset", ASSET);
    // And the next request does not send at all.
    expect((await mintBadge(mintInput(), deps)).state).toBe("minted");
    expect(chain.sent).toHaveLength(1);
  });

  it("lamports parked on the address by someone else do not read as a badge", async () => {
    const { deps, chain } = fakeDeps();
    chain.accounts.set(ASSET, { owner: "11111111111111111111111111111111", lamports: 5_000 });
    expect((await badgeStatus(wallet.address, deps)).badges[0].state).toBe("locked");
    await mintBadge(mintInput(), deps);
    expect(chain.sent).toHaveLength(1);
  });
});

describe("telling the truth after a send error", () => {
  const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

  it("timeout, and the badge is there on the re-read: minted", async () => {
    quiet();
    const { deps } = fakeDeps({
      onSend: (state) => {
        state.accounts.set(ASSET, coreAccount());
        throw new BadgeSendError("timeout", "not confirmed yet");
      },
    });
    const result = await mintBadge(mintInput(), deps);
    expect(result.state).toBe("minted");
    expect(result).toHaveProperty("signature", expect.stringMatching(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/));
  });

  it("timeout, the badge is missing and the blockhash has expired: failed, nothing was sent", async () => {
    quiet();
    const { deps } = fakeDeps({
      onSend: (state) => {
        state.blockHeight += 151;
        throw new BadgeSendError("timeout", "not confirmed yet");
      },
    });
    expect(await mintBadge(mintInput(), deps)).toEqual({ state: "failed", reason: "That didn't work. Nothing was sent to your wallet." });
  });

  it("timeout, the badge is missing and the blockhash is still live: pending, never 'nothing was sent'", async () => {
    quiet();
    const { deps } = fakeDeps({
      onSend: () => {
        throw new Error("socket hang up");
      },
    });
    const result = await mintBadge(mintInput(), deps);
    expect(result).toEqual({ state: "pending", reason: ONCHAIN_BADGE_COPY.pending });
    expect(JSON.stringify(result)).not.toMatch(/Nothing was sent/);
  });

  it("the node refused it, or it landed and the program refused it: failed", async () => {
    quiet();
    for (const kind of ["rejected", "landed-failed"] as const) {
      const { deps } = fakeDeps({
        onSend: () => {
          throw new BadgeSendError(kind, "custom program error");
        },
      });
      expect((await mintBadge(mintInput(), deps)).state).toBe("failed");
    }
  });

  it("the re-read itself fails: pending, because Plunko does not know", async () => {
    quiet();
    const { deps } = fakeDeps({
      onSend: () => {
        throw new BadgeSendError("rejected", "x");
      },
    });
    let reads = 0;
    const inner = deps.rpc.getAccountInfo;
    deps.rpc.getAccountInfo = async (address) => {
      reads += 1;
      if (reads > 1) throw new Error("fetch failed");
      return inner(address);
    };
    expect((await mintBadge(mintInput(), deps)).state).toBe("pending");
  });

  it("a node that cannot be reached before the build: failed, nothing was sent, nothing built", async () => {
    quiet();
    const { deps, chain } = fakeDeps();
    deps.rpc.getBalance = async () => {
      throw new Error("fetch failed https://keyed.example/abc?api-key=SECRET");
    };
    const result = await mintBadge(mintInput(), deps);
    expect(result).toEqual({ state: "failed", reason: "Plunko couldn't reach Solana right now. Nothing was sent to your wallet." });
    expect(chain.sent).toEqual([]);
  });
});

describe("secrets stay on the server", () => {
  it("no result, status or log line carries the minter key, the seed secret or a signed text", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...args) => void logged.push(args.join(" ")));
    const { deps, minter } = fakeDeps({
      onSend: () => {
        throw new BadgeSendError("timeout", "boom");
      },
    });
    const input = mintInput();
    const outputs = JSON.stringify([await mintBadge(input, deps), await badgeStatus(wallet.address, deps), logged]);
    expect(logged.length).toBeGreaterThan(0);
    for (const secret of [minter.secretBase58, SEED_HEX, input.commitment.message, input.commitment.signature, input.request.signature, "A trip"]) {
      expect(outputs).not.toContain(secret);
    }
  });
});
