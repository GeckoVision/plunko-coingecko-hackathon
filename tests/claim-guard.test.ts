import { createRequire } from "node:module";

import { CP_AMM_PROGRAM_ID as SDK_CP_AMM_PROGRAM_ID, CpAmmIdl } from "@meteora-ag/cp-amm-sdk";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID as SPL_ATA,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID as SPL_TOKEN_2022,
  TOKEN_PROGRAM_ID as SPL_TOKEN,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  CP_AMM_CLAIM_POSITION_FEE_DISCRIMINATOR,
  CP_AMM_PROGRAM_ID,
  DLMM_CLAIM_FEE2_DISCRIMINATOR,
  DLMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  guardClaim,
} from "../lib/wallet/claim-guard";
import type { SerializedInstruction } from "../shared/portfolio";

// The DLMM ESM build trips over a directory import in anchor; its CJS build loads fine.
const require = createRequire(import.meta.url);
const { IDL: DlmmIdl, LBCLMM_PROGRAM_IDS } = require("@meteora-ag/dlmm") as {
  IDL: { instructions: { name: string; discriminator: number[]; accounts: { name: string }[] }[] };
  LBCLMM_PROGRAM_IDS: Record<string, string>;
};

function serialize(instruction: TransactionInstruction): SerializedInstruction {
  return {
    programId: instruction.programId.toBase58(),
    keys: instruction.keys.map((key) => ({
      pubkey: key.pubkey.toBase58(),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    data: Buffer.from(instruction.data).toString("base64"),
  };
}

const owner = Keypair.generate().publicKey;
const pool = Keypair.generate().publicKey;
const position = Keypair.generate().publicKey;
const usdc = Keypair.generate().publicKey;
const ataSol = getAssociatedTokenAddressSync(NATIVE_MINT, owner, false, SPL_TOKEN);
const ataUsdc = getAssociatedTokenAddressSync(usdc, owner, false, SPL_TOKEN);

function dlmmClaim(overrides: { userTokenX?: PublicKey; extraSigner?: PublicKey } = {}) {
  const meta = (pubkey: PublicKey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });
  const keys = [
    meta(pool, false, true),
    meta(position, false, true),
    meta(owner, true),
    meta(Keypair.generate().publicKey, false, true),
    meta(Keypair.generate().publicKey, false, true),
    meta(overrides.userTokenX ?? ataSol, false, true),
    meta(ataUsdc, false, true),
    meta(NATIVE_MINT),
    meta(usdc),
    meta(SPL_TOKEN),
    meta(SPL_TOKEN),
    meta(Keypair.generate().publicKey),
    meta(Keypair.generate().publicKey),
    meta(new PublicKey(DLMM_PROGRAM_ID)),
  ];
  if (overrides.extraSigner) keys.push(meta(overrides.extraSigner, true));
  return new TransactionInstruction({
    programId: new PublicKey(DLMM_PROGRAM_ID),
    keys,
    data: Buffer.from([...DLMM_CLAIM_FEE2_DISCRIMINATOR, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  });
}

function goodGroup(claim = dlmmClaim()): SerializedInstruction[] {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createAssociatedTokenAccountIdempotentInstruction(owner, ataSol, owner, NATIVE_MINT, SPL_TOKEN),
    createAssociatedTokenAccountIdempotentInstruction(owner, ataUsdc, owner, usdc, SPL_TOKEN),
    claim,
    createCloseAccountInstruction(ataSol, owner, owner, [], SPL_TOKEN),
  ].map(serialize);
}

const base = {
  protocol: "DLMM" as const,
  owner: owner.toBase58(),
  pool: pool.toBase58(),
  position: position.toBase58(),
};

describe("claim guard constants match the installed SDKs", () => {
  it("program ids", () => {
    expect(DLMM_PROGRAM_ID).toBe(LBCLMM_PROGRAM_IDS["mainnet-beta"]);
    expect(CP_AMM_PROGRAM_ID).toBe(SDK_CP_AMM_PROGRAM_ID.toBase58());
    expect(TOKEN_PROGRAM_ID).toBe(SPL_TOKEN.toBase58());
    expect(TOKEN_2022_PROGRAM_ID).toBe(SPL_TOKEN_2022.toBase58());
    expect(ASSOCIATED_TOKEN_PROGRAM_ID).toBe(SPL_ATA.toBase58());
    expect(COMPUTE_BUDGET_PROGRAM_ID).toBe(ComputeBudgetProgram.programId.toBase58());
    expect(SYSTEM_PROGRAM_ID).toBe(SystemProgram.programId.toBase58());
  });

  it("discriminators and account positions", () => {
    const dlmm = DlmmIdl.instructions.find((ix) => ix.name === "claim_fee2");
    const cp = CpAmmIdl.instructions.find((ix) => ix.name === "claim_position_fee");
    expect(dlmm?.discriminator).toEqual([...DLMM_CLAIM_FEE2_DISCRIMINATOR]);
    expect(cp?.discriminator).toEqual([...CP_AMM_CLAIM_POSITION_FEE_DISCRIMINATOR]);
    expect(dlmm?.accounts.map((a) => a.name).slice(0, 11)).toEqual([
      "lb_pair", "position", "sender", "reserve_x", "reserve_y", "user_token_x", "user_token_y",
      "token_x_mint", "token_y_mint", "token_program_x", "token_program_y",
    ]);
    expect(cp?.accounts.map((a) => a.name).slice(0, 13)).toEqual([
      "pool_authority", "pool", "position", "token_a_account", "token_b_account", "token_a_vault",
      "token_b_vault", "token_a_mint", "token_b_mint", "position_nft_account", "signer",
      "token_a_program", "token_b_program",
    ]);
  });
});

describe("guardClaim", () => {
  it("accepts a normal DLMM claim and lists the programs it touches", async () => {
    const result = await guardClaim({ ...base, groups: [goodGroup()] });
    expect(result).toMatchObject({ ok: true });
    expect(result.programs.map((p) => p.name).sort()).toEqual(
      ["Associated Token Account", "Compute Budget", "Meteora DLMM", "SPL Token"],
    );
  });

  it("refuses an injected SPL transfer", async () => {
    const thief = Keypair.generate().publicKey;
    const group = [...goodGroup(), serialize(createTransferInstruction(ataUsdc, thief, owner, 1_000_000))];
    const result = await guardClaim({ ...base, groups: [group] });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/transfer/) });
  });

  it("refuses a foreign program", async () => {
    const foreign = new TransactionInstruction({
      programId: Keypair.generate().publicKey,
      keys: [{ pubkey: owner, isSigner: true, isWritable: true }],
      data: Buffer.from([1]),
    });
    const result = await guardClaim({ ...base, groups: [[...goodGroup(), serialize(foreign)]] });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/program Plunko doesn't expect/) });
    expect(result.programs.some((p) => p.name === "Unknown program")).toBe(true);
  });

  it("refuses a System transfer", async () => {
    const transfer = SystemProgram.transfer({ fromPubkey: owner, toPubkey: pool, lamports: 1 });
    const result = await guardClaim({ ...base, groups: [[...goodGroup(), serialize(transfer)]] });
    expect(result.ok).toBe(false);
  });

  it("refuses a second signer", async () => {
    const claim = dlmmClaim({ extraSigner: Keypair.generate().publicKey });
    const result = await guardClaim({ ...base, groups: [goodGroup(claim)] });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/key that isn't your wallet/) });
  });

  it("refuses fees paid into an account that isn't the owner's ATA", async () => {
    const claim = dlmmClaim({ userTokenX: Keypair.generate().publicKey });
    expect((await guardClaim({ ...base, groups: [goodGroup(claim)] })).ok).toBe(false);
  });

  it("refuses a close that pays someone else", async () => {
    const group = goodGroup();
    group[4] = serialize(createCloseAccountInstruction(ataSol, pool, owner, [], SPL_TOKEN));
    expect((await guardClaim({ ...base, groups: [group] })).ok).toBe(false);
  });

  it("refuses a claim on a different position", async () => {
    const result = await guardClaim({ ...base, position: pool.toBase58(), groups: [goodGroup()] });
    expect(result.ok).toBe(false);
  });

  it("refuses the wrong Meteora program for the protocol", async () => {
    const result = await guardClaim({ ...base, protocol: "DAMM v2", groups: [goodGroup()] });
    expect(result.ok).toBe(false);
  });

  it("caps groups and instructions per group", async () => {
    const tooMany = Array.from({ length: 9 }, () => goodGroup());
    expect((await guardClaim({ ...base, groups: tooMany })).ok).toBe(false);
    const longGroup = [...goodGroup(), ...goodGroup(), ...goodGroup()];
    expect((await guardClaim({ ...base, groups: [longGroup] })).ok).toBe(false);
    expect((await guardClaim({ ...base, groups: [] })).ok).toBe(false);
  });
});
