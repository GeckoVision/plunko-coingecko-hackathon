import {
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import {
  appearsInClaim,
  closeAccountWarnings,
  ownerAta,
  simulatedReceive,
  tokenAccountAmount,
} from "../server/services/claim-accounts";
import { truncateAddress } from "../shared/kobby";

const owner = Keypair.generate().publicKey;

function serializedClose(account = getAssociatedTokenAddressSync(NATIVE_MINT, owner)) {
  const ix = createCloseAccountInstruction(account, owner, owner, [], TOKEN_PROGRAM_ID);
  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(ix.data).toString("base64"),
  };
}

describe("claim destination accounts", () => {
  it("derives the ATA with the mint's token program", () => {
    const mint = Keypair.generate().publicKey;
    expect(ownerAta(mint.toBase58(), owner.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58())).toBe(
      getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID).toBase58(),
    );
    expect(ownerAta(mint.toBase58(), owner.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58())).not.toBe(
      ownerAta(mint.toBase58(), owner.toBase58(), TOKEN_PROGRAM_ID.toBase58()),
    );
  });

  it("finds an account among instruction keys", () => {
    const close = serializedClose();
    expect(appearsInClaim(close.keys[0].pubkey, [[close]])).toBe(true);
    expect(appearsInClaim(Keypair.generate().publicKey.toBase58(), [[close]])).toBe(false);
  });

  it("reads the token amount at offset 64", () => {
    const data = Buffer.alloc(165);
    data.writeBigUInt64LE(1_234_567n, 64);
    expect(tokenAccountAmount(data)).toBe(1_234_567n);
    expect(tokenAccountAmount(Buffer.alloc(10))).toBeNull();
    expect(tokenAccountAmount(null)).toBeNull();
  });
});

describe("simulatedReceive", () => {
  it("adds post minus pre across groups", () => {
    expect(simulatedReceive(1_000_000n, [1_500_000n, 1_250_000n], 6)).toBe(0.75);
  });
  it("is null when any group is unreadable, such as a closed wSOL account", () => {
    expect(simulatedReceive(0n, [5n, null], 6)).toBeNull();
    expect(simulatedReceive(null, [5n], 6)).toBeNull();
    expect(simulatedReceive(0n, [5n], null)).toBeNull();
  });
});

describe("closeAccountWarnings", () => {
  it("names the wSOL account and says its whole balance is unwrapped", () => {
    const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, owner).toBase58();
    const group = { instructions: [serializedClose()], simulation: null };
    const [warning, ...rest] = closeAccountWarnings([group, group], owner.toBase58());
    expect(rest).toHaveLength(0);
    expect(warning).toContain(truncateAddress(wsol, 5));
    expect(warning).toMatch(/whole wSOL balance/);
    expect(warning).toMatch(/held there before/);
  });
  it("says nothing when no account is closed", () => {
    expect(closeAccountWarnings([{ instructions: [], simulation: null }], owner.toBase58())).toEqual([]);
  });
});
