import { CP_AMM_PROGRAM_ID, CpAmmIdl } from "@meteora-ag/cp-amm-sdk";
import { getBase58Encoder } from "@solana/kit";
import type { ParsedTransactionWithMeta, PublicKey } from "@solana/web3.js";

export type CostBasis = {
  tokenAAmount: number;
  tokenBAmount: number;
  blockTime: number | null;
  signature: string;
};

export type BasisPool = {
  address: string;
  vault_x: string;
  vault_y: string;
  token_x: { address: string };
  token_y: { address: string };
};

const NATIVE_MINT = "So11111111111111111111111111111111111111112";

const SWAP_DISCRIMINATORS: number[][] = CpAmmIdl.instructions
  .filter((instruction) => instruction.name.startsWith("swap"))
  .map((instruction) => [...instruction.discriminator]);

function vaultDelta(tx: ParsedTransactionWithMeta, vaultAddress: string, mint: string): number | null {
  if (!tx.meta) return null;
  const accountKeys = tx.transaction.message.accountKeys.map((key) => key.pubkey.toBase58());
  const index = accountKeys.indexOf(vaultAddress);
  if (index < 0) return null;

  if (mint === NATIVE_MINT) {
    const pre = tx.meta.preBalances[index];
    const post = tx.meta.postBalances[index];
    if (typeof pre !== "number" || typeof post !== "number") return null;
    return (post - pre) / 1_000_000_000;
  }

  // A missing side is unknown, not zero: treating it as zero invents a deposit.
  const pre = tx.meta.preTokenBalances?.find((balance) => balance.accountIndex === index);
  const post = tx.meta.postTokenBalances?.find((balance) => balance.accountIndex === index);
  const preAmount = pre?.uiTokenAmount.uiAmount;
  const postAmount = post?.uiTokenAmount.uiAmount;
  if (typeof preAmount !== "number" || typeof postAmount !== "number") return null;
  return postAmount - preAmount;
}

type AnyInstruction = { programId: PublicKey; accounts?: PublicKey[]; data?: string };

function allInstructions(tx: ParsedTransactionWithMeta): AnyInstruction[] {
  const outer = tx.transaction.message.instructions as AnyInstruction[];
  const inner = (tx.meta?.innerInstructions ?? []).flatMap(
    (group) => group.instructions as AnyInstruction[],
  );
  return [...outer, ...inner];
}

/** True when the transaction runs a cp-amm swap that names this pool (a zap-in). */
export function swapsThroughPool(tx: ParsedTransactionWithMeta, poolAddress: string): boolean {
  const program = CP_AMM_PROGRAM_ID.toBase58();
  const base58 = getBase58Encoder();
  return allInstructions(tx).some((instruction) => {
    if (instruction.programId.toBase58() !== program || !instruction.data || !instruction.accounts) {
      return false;
    }
    if (!instruction.accounts.some((account) => account.toBase58() === poolAddress)) return false;
    let data: Uint8Array;
    try {
      data = new Uint8Array(base58.encode(instruction.data));
    } catch {
      return false;
    }
    return SWAP_DISCRIMINATORS.some((prefix) => prefix.every((byte, index) => data[index] === byte));
  });
}

export function depositFromOpeningTx(
  tx: ParsedTransactionWithMeta,
  pool: BasisPool,
  signature: string,
  fallbackBlockTime: number | null = null,
): { basis: CostBasis | null; reason: string | null } {
  if (swapsThroughPool(tx, pool.address)) {
    return {
      basis: null,
      reason:
        "The opening transaction also swapped through this pool, so the vault change mixes the deposit with the swap. Plunko won't guess the deposit.",
    };
  }
  const tokenAAmount = vaultDelta(tx, pool.vault_x, pool.token_x.address);
  const tokenBAmount = vaultDelta(tx, pool.vault_y, pool.token_y.address);
  if (tokenAAmount === null || tokenBAmount === null || (tokenAAmount <= 0 && tokenBAmount <= 0)) {
    return {
      basis: null,
      reason: "The opening transaction didn't show a clear token deposit, so Plunko won't invent one.",
    };
  }
  return {
    basis: {
      tokenAAmount: Math.max(0, tokenAAmount),
      tokenBAmount: Math.max(0, tokenBAmount),
      blockTime: tx.blockTime ?? fallbackBlockTime,
      signature,
    },
    reason: null,
  };
}
