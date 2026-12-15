// The Seeker saver badge: Seeker Genesis Token detection, replayed from RPC answers recorded on
// mainnet on 13 Dec 2026 (tests/fixtures/sgt): a wallet holding SGT #122052, and the SGT group's
// own authority, which holds two other Token-2022 tokens and no SGT.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearCache } from "../server/services/cache";
import { SGT_GROUP, isSeekerGenesisMint, seekerGenesisMints, seekerSaver, SeekerGenesisReadError } from "../server/services/seeker-genesis";
import { SEEKER_SAVER_KIND, seekerSaverBadge } from "../server/services/badges";

const fixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/sgt/${name}.json`, "utf8")) as { result: unknown };
const HOLDER = "HiKXCW7QcJrsEis4eQPeS1aNkqi2NbPAywHMoFoXf8CJ";
const HOLDER_SGT = "98qXQTbS5PFBw685nHVvMfVE9qAAbWQZnpbfajta8ixA";
const NON_HOLDER = "GT2zuHVaZQYZSyQMgJPLzvkmyztfyXg2NJunqFp4p3A4";

/** A fake RPC that answers each method from a recorded file and logs what it was asked. */
function replay(answers: Record<string, { result: unknown } | Error>) {
  const asked: { method: string; params: unknown[] }[] = [];
  const fetch = vi.fn(async (_url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body) as { method: string; params: unknown[] };
    asked.push({ method, params });
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    if (!answer) return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "no" } }) };
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, ...answer }) };
  });
  return { deps: { fetch: fetch as never, rpcUrl: "https://rpc.example" }, asked };
}

beforeEach(() => clearCache("sgt:"));

describe("Seeker Genesis Token detection (Solana Mobile docs: group membership)", () => {
  it("finds the SGT in a recorded holder wallet, reading only Token-2022 accounts and their mints", async () => {
    const { deps, asked } = replay({ getTokenAccountsByOwner: fixture("holder-token-accounts"), getMultipleAccounts: fixture("holder-mints") });
    expect(await seekerGenesisMints(HOLDER, deps)).toEqual([HOLDER_SGT]);
    expect(asked.map((a) => a.method)).toEqual(["getTokenAccountsByOwner", "getMultipleAccounts"]);
    expect(asked[0].params[1]).toEqual({ programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" });
  });

  it("finds none in a recorded wallet whose Token-2022 tokens are not SGTs", async () => {
    const { deps } = replay({ getTokenAccountsByOwner: fixture("nonholder-token-accounts"), getMultipleAccounts: fixture("nonholder-mints") });
    expect(await seekerGenesisMints(NON_HOLDER, deps)).toEqual([]);
  });

  it("refuses a lookalike: another group, a member record for another mint, or a mint not owned by Token-2022", () => {
    const real = (fixture("holder-mints").result as { value: unknown[] }).value[0] as Record<string, unknown>;
    expect(isSeekerGenesisMint(HOLDER_SGT, real)).toBe(true);
    const swap = (from: string, to: string) => JSON.parse(JSON.stringify(real).replaceAll(from, to));
    expect(isSeekerGenesisMint(HOLDER_SGT, swap(SGT_GROUP, "11111111111111111111111111111111"))).toBe(false);
    expect(isSeekerGenesisMint("So11111111111111111111111111111111111111112", real)).toBe(false);
    expect(isSeekerGenesisMint(HOLDER_SGT, { ...real, owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" })).toBe(false);
  });

  it("skips a token account with a zero balance (an SGT that was sent away)", async () => {
    const emptied = JSON.parse(JSON.stringify(fixture("holder-token-accounts")).replace('"amount":"1"', '"amount":"0"'));
    const { deps, asked } = replay({ getTokenAccountsByOwner: emptied, getMultipleAccounts: fixture("holder-mints") });
    expect(await seekerGenesisMints(HOLDER, deps)).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("throws a read error on an RPC error, so the caller can stay quiet", async () => {
    const { deps } = replay({ getTokenAccountsByOwner: new TypeError("offline") });
    await expect(seekerGenesisMints(HOLDER, deps)).rejects.toThrow(SeekerGenesisReadError);
  });
});

describe("the Seeker saver badge", () => {
  it("is held for the recorded holder and cached, and is a read-only badge kind", async () => {
    const { deps, asked } = replay({ getTokenAccountsByOwner: fixture("holder-token-accounts"), getMultipleAccounts: fixture("holder-mints") });
    expect(await seekerSaverBadge(HOLDER, deps)).toEqual({ kind: SEEKER_SAVER_KIND, held: true });
    expect(await seekerSaver(HOLDER, deps)).toEqual({ held: true });
    expect(asked).toHaveLength(2);
  });

  it("fails quietly: a failed read is no badge, and is not cached", async () => {
    const down = replay({ getTokenAccountsByOwner: new TypeError("offline") });
    expect(await seekerSaver(HOLDER, down.deps)).toEqual({ held: false });
    const up = replay({ getTokenAccountsByOwner: fixture("holder-token-accounts"), getMultipleAccounts: fixture("holder-mints") });
    expect(await seekerSaver(HOLDER, up.deps)).toEqual({ held: true });
  });

  it("carries no fee or money perk", () => {
    const code = readFileSync("server/services/seeker-genesis.ts", "utf8") + readFileSync("components/kobby/seeker-badge.tsx", "utf8");
    expect(code).not.toMatch(/fee_?bps|discount|feeBps|PLUNKO_FEE|reward|cashback/i);
  });
});
