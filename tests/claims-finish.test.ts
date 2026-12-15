import {
  MintLayout,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const owner = Keypair.generate().publicKey;
const mint = Keypair.generate().publicKey;
const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_PROGRAM_ID);

function tokenAccountData(amount: bigint) {
  const data = Buffer.alloc(165);
  data.writeBigUInt64LE(amount, 64);
  return data;
}

const fake = {
  preAmount: 1_000_000n as bigint | null,
  postAmount: 3_500_000n,
  async getMultipleAccountsInfo(keys: PublicKey[]) {
    return keys.map((key) => {
      if (key.equals(mint)) {
        const data = Buffer.alloc(MintLayout.span);
        data[44] = 6;
        return { owner: TOKEN_PROGRAM_ID, data, lamports: 1, executable: false };
      }
      if (key.equals(ata) && fake.preAmount !== null) {
        return { owner: TOKEN_PROGRAM_ID, data: tokenAccountData(fake.preAmount), lamports: 1, executable: false };
      }
      return null;
    });
  },
  async getLatestBlockhash() {
    return { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 };
  },
  async simulateTransaction(_tx: unknown, config: { accounts: { addresses: string[] } }) {
    fake.watched = config.accounts.addresses;
    return {
      value: {
        err: null,
        logs: [],
        unitsConsumed: 1000,
        accounts: config.accounts.addresses.map(() => ({
          data: [tokenAccountData(fake.postAmount).toString("base64"), "base64"],
        })),
      },
    };
  },
  async getFeeForMessage() {
    return { value: 5000 };
  },
  watched: [] as string[],
};

vi.mock("../server/services/solana", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/services/solana")>()),
  getConnection: () => fake,
}));

const { finishClaim } = await import("../server/services/claims");

function claimInstruction(destination: PublicKey) {
  return new TransactionInstruction({
    programId: Keypair.generate().publicKey,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([1]),
  });
}

const fees = [{ mint: mint.toBase58(), symbol: "USDC", amount: 2.5, valueUsd: 2.5 }];

function run(destination: PublicKey) {
  return finishClaim({
    protocol: "DAMM v2",
    owner,
    poolAddress: Keypair.generate().publicKey.toBase58(),
    positionAddress: Keypair.generate().publicKey.toBase58(),
    fees,
    transactions: [[
      createAssociatedTokenAccountIdempotentInstruction(owner, destination, owner, mint),
      claimInstruction(destination),
    ]],
    source: "test",
  });
}

describe("finishClaim", () => {
  beforeEach(() => {
    fake.preAmount = 1_000_000n;
    fake.postAmount = 3_500_000n;
  });

  it("shows the owner's ATA and the simulated post-minus-pre amount", async () => {
    const result = await run(ata);
    expect(result.canClaim).toBe(true);
    expect(fake.watched).toEqual([ata.toBase58()]);
    expect(result.destinations[0]).toMatchObject({
      tokenAccount: ata.toBase58(),
      exists: true,
      simulatedAmount: 2.5,
    });
  });

  it("says the account will be created when the ATA doesn't exist yet", async () => {
    fake.preAmount = null;
    fake.postAmount = 2_500_000n;
    const result = await run(ata);
    expect(result.destinations[0]).toMatchObject({ exists: false, simulatedAmount: 2.5 });
  });

  it("refuses when the claim pays an account that isn't the owner's ATA", async () => {
    const result = await run(Keypair.generate().publicKey);
    expect(result.canClaim).toBe(false);
    expect(result.reason).toMatch(/own token account/);
  });
});
