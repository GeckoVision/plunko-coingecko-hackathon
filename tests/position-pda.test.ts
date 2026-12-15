import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { binArrayIndex, BINS_PER_ARRAY, deriveBinArrayPda, derivePositionPda } from "../lib/wallet/position-pda";
import { BN, DLMM, dlmmSdk, POOL } from "./helpers/trade-builders";

describe("position PDA (kit) equals the SDK's derivePosition", () => {
  const cases: Array<[number, number]> = [
    [-2859, 69], // the live BidAsk usdcOnly range below the active bin
    [-1, 1],
    [-70, 70],
    [-2147483648, 1], // i32 minimum
    [0, 1],
    [12_345, 21],
  ];

  for (const [lower, width] of cases) {
    it(`lower ${lower}, width ${width}`, async () => {
      const owner = Keypair.generate().publicKey;
      const [sdk] = dlmmSdk.derivePosition(POOL, owner, new BN(lower), new BN(width), DLMM);
      expect(await derivePositionPda(POOL.toBase58(), owner.toBase58(), lower, width)).toBe(sdk.toBase58());
    });
  }

  it("refuses a bin id outside i32", async () => {
    await expect(derivePositionPda(POOL.toBase58(), POOL.toBase58(), 2 ** 31, 1)).rejects.toThrow(/i32/);
  });
});

describe("bin arrays", () => {
  it("floors negative bin ids into the array below zero", () => {
    expect(BINS_PER_ARRAY).toBe(70);
    expect(binArrayIndex(0)).toBe(0);
    expect(binArrayIndex(69)).toBe(0);
    expect(binArrayIndex(70)).toBe(1);
    expect(binArrayIndex(-1)).toBe(-1);
    expect(binArrayIndex(-70)).toBe(-1);
    expect(binArrayIndex(-71)).toBe(-2);
    expect(binArrayIndex(-2859)).toBe(-41);
  });

  for (const index of [-41, -40, -1, 0, 7]) {
    it(`bin array ${index} equals the SDK's deriveBinArray`, async () => {
      const [sdk] = dlmmSdk.deriveBinArray(POOL, new BN(index), DLMM);
      expect(await deriveBinArrayPda(POOL.toBase58(), index)).toBe(sdk.toBase58());
    });
  }
});
