import { CP_AMM_PROGRAM_ID, CpAmmIdl } from "@meteora-ag/cp-amm-sdk";
import { getBase58Decoder } from "@solana/kit";
import { Keypair, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { depositFromOpeningTx } from "../server/services/damm-basis";

const pool = Keypair.generate().publicKey;
const vaultX = Keypair.generate().publicKey;
const vaultY = Keypair.generate().publicKey;
const mintX = Keypair.generate().publicKey.toBase58();
const mintY = Keypair.generate().publicKey.toBase58();
const poolInfo = {
  address: pool.toBase58(),
  vault_x: vaultX.toBase58(),
  vault_y: vaultY.toBase58(),
  token_x: { address: mintX },
  token_y: { address: mintY },
};

function balance(accountIndex: number, mint: string, uiAmount: number) {
  return { accountIndex, mint, uiTokenAmount: { uiAmount, amount: "0", decimals: 6, uiAmountString: String(uiAmount) } };
}

function fakeTx(options: {
  pre: ReturnType<typeof balance>[];
  post: ReturnType<typeof balance>[];
  inner?: { programId: string; data: number[]; accounts: string[] }[];
}): ParsedTransactionWithMeta {
  const keys = [pool, vaultX, vaultY].map((pubkey) => ({ pubkey, signer: false, writable: true }));
  const encode = getBase58Decoder();
  return {
    slot: 1,
    blockTime: 1_700_000_000,
    transaction: {
      signatures: ["sig"],
      message: { accountKeys: keys, instructions: [], recentBlockhash: "x" },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [0, 0, 0],
      postBalances: [0, 0, 0],
      preTokenBalances: options.pre,
      postTokenBalances: options.post,
      innerInstructions: [
        {
          index: 0,
          instructions: (options.inner ?? []).map((ix) => ({
            programId: new PublicKey(ix.programId),
            accounts: ix.accounts.map((a) => new PublicKey(a)),
            data: encode.decode(new Uint8Array(ix.data)),
          })),
        },
      ],
    },
  } as unknown as ParsedTransactionWithMeta;
}

describe("depositFromOpeningTx", () => {
  it("reads a clean two-sided deposit", () => {
    const tx = fakeTx({
      pre: [balance(1, mintX, 10), balance(2, mintY, 100)],
      post: [balance(1, mintX, 12), balance(2, mintY, 380)],
    });
    expect(depositFromOpeningTx(tx, poolInfo, "sig")).toMatchObject({
      basis: { tokenAAmount: 2, tokenBAmount: 280 },
      reason: null,
    });
  });

  it("returns no basis when a vault's pre balance is missing instead of treating it as zero", () => {
    const tx = fakeTx({
      pre: [balance(2, mintY, 100)],
      post: [balance(1, mintX, 12), balance(2, mintY, 380)],
    });
    const result = depositFromOpeningTx(tx, poolInfo, "sig");
    expect(result.basis).toBeNull();
    expect(result.reason).toBeTruthy();
  });

  it("refuses when the opening transaction also swaps through the same pool (zap-in)", () => {
    const swap = CpAmmIdl.instructions.find((ix) => ix.name === "swap2")!;
    const tx = fakeTx({
      pre: [balance(1, mintX, 10), balance(2, mintY, 100)],
      post: [balance(1, mintX, 12), balance(2, mintY, 380)],
      inner: [
        {
          programId: CP_AMM_PROGRAM_ID.toBase58(),
          data: [...swap.discriminator, 1, 2, 3],
          accounts: [Keypair.generate().publicKey.toBase58(), pool.toBase58()],
        },
      ],
    });
    const result = depositFromOpeningTx(tx, poolInfo, "sig");
    expect(result.basis).toBeNull();
    expect(result.reason).toMatch(/swap/i);
  });
});
