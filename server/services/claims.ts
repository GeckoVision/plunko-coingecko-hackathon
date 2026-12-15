import {
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import type { Protocol } from "../../shared/kobby";
import type {
  ClaimDestination,
  ClaimGroup,
  ClaimPreparation,
  ClaimSimulation,
  FeeAmount,
  SerializedInstruction,
} from "../../shared/portfolio";
import {
  appearsInClaim,
  closeAccountWarnings,
  isTokenProgram,
  mintDecimals,
  ownerAta,
  simulatedReceive,
  tokenAccountAmount,
} from "./claim-accounts";
import { getDammPosition } from "./damm";
import { getDlmmPosition } from "./dlmm";
import { assertPublicKey, getConnection } from "./solana";
import { publicErrorMessage } from "../_core/errors";

function serializeInstruction(instruction: TransactionInstruction): SerializedInstruction {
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

type SimulationRun = { simulation: ClaimSimulation; postAmounts: Array<bigint | null> };

async function simulate(
  owner: PublicKey,
  instructions: TransactionInstruction[],
  watch: PublicKey[],
): Promise<SimulationRun> {
  const connection = getConnection();
  try {
    const latest = await connection.getLatestBlockhash("confirmed");
    const message = new TransactionMessage({
      payerKey: owner,
      recentBlockhash: latest.blockhash,
      instructions,
    }).compileToV0Message();
    const transaction = new VersionedTransaction(message);
    const result = await connection.simulateTransaction(transaction, {
      sigVerify: false,
      commitment: "confirmed",
      accounts: { encoding: "base64", addresses: watch.map((key) => key.toBase58()) },
    });
    let feeLamports: number | null = null;
    try {
      const fee = await connection.getFeeForMessage(message, "confirmed");
      feeLamports = fee.value ?? null;
    } catch {
      feeLamports = null;
    }
    const accounts = result.value.accounts ?? [];
    const postAmounts = watch.map((_, index) => {
      const account = accounts[index];
      if (!account) return null;
      return tokenAccountAmount(Buffer.from(account.data[0], "base64"));
    });
    return {
      simulation: {
        ok: !result.value.err,
        logs: result.value.logs ?? [],
        error: result.value.err ? JSON.stringify(result.value.err) : null,
        unitsConsumed: result.value.unitsConsumed ?? null,
        feeLamports,
      },
      postAmounts,
    };
  } catch (error) {
    return {
      simulation: {
        ok: false,
        logs: [],
        error: publicErrorMessage(error, "The simulation could not be run.", "claim simulation"),
        unitsConsumed: null,
        feeLamports: null,
      },
      postAmounts: watch.map(() => null),
    };
  }
}

type DestinationRead = ClaimDestination & { preAmount: bigint | null; decimals: number | null };

/**
 * The owner's canonical ATA for each fee mint, derived with the mint's own token
 * program. Reading "the first token account the wallet holds for this mint" could name
 * an account the claim never pays into.
 */
async function readDestinations(ownerAddress: string, fees: FeeAmount[]): Promise<DestinationRead[]> {
  const connection = getConnection();
  const wanted = fees.filter((fee) => fee.amount !== null && fee.amount > 0);
  let mintInfos: Awaited<ReturnType<typeof connection.getMultipleAccountsInfo>> = [];
  try {
    mintInfos = await connection.getMultipleAccountsInfo(
      wanted.map((fee) => new PublicKey(fee.mint)),
      "confirmed",
    );
  } catch {
    mintInfos = wanted.map(() => null);
  }
  const partial = wanted.map((fee, index) => {
    const mintInfo = mintInfos[index];
    const tokenProgram = mintInfo && isTokenProgram(mintInfo.owner.toBase58()) ? mintInfo.owner.toBase58() : null;
    return {
      fee,
      tokenProgram,
      decimals: mintInfo ? mintDecimals(mintInfo.data) : null,
      ata: tokenProgram ? ownerAta(fee.mint, ownerAddress, tokenProgram) : null,
    };
  });
  const ataKeys = partial.filter((entry) => entry.ata).map((entry) => new PublicKey(entry.ata as string));
  let ataInfos: Awaited<ReturnType<typeof connection.getMultipleAccountsInfo>> | null = null;
  try {
    ataInfos = ataKeys.length ? await connection.getMultipleAccountsInfo(ataKeys, "confirmed") : [];
  } catch {
    ataInfos = null;
  }
  let cursor = 0;
  return partial.map((entry) => {
    let exists: boolean | null = null;
    let preAmount: bigint | null = null;
    if (entry.ata && ataInfos) {
      const info = ataInfos[cursor];
      cursor += 1;
      exists = info !== null;
      // A missing account holds nothing yet, so its starting balance really is zero.
      preAmount = info ? tokenAccountAmount(info.data) : 0n;
    }
    return {
      mint: entry.fee.mint,
      symbol: entry.fee.symbol,
      owner: ownerAddress,
      tokenAccount: entry.ata,
      tokenProgram: entry.tokenProgram,
      exists,
      simulatedAmount: null,
      preAmount,
      decimals: entry.decimals,
    };
  });
}

const DESTINATION_MISMATCH =
  "The claim doesn't pay into your wallet's own token account. The position may send its fees to another wallet. Plunko won't prepare a claim that pays somewhere else.";

const SIMULATION_FAILED =
  "The claim did not simulate cleanly. No transaction was sent. Try again later or check the position in Meteora.";

/** Shared tail of both protocols: check destinations, simulate every group, report. */
export async function finishClaim(args: {
  protocol: Protocol;
  owner: PublicKey;
  poolAddress: string;
  positionAddress: string;
  fees: FeeAmount[];
  transactions: TransactionInstruction[][];
  source: string;
}): Promise<ClaimPreparation> {
  const ownerAddress = args.owner.toBase58();
  const failure = (reason: string): ClaimPreparation => ({
    ...baseFailure(args.protocol, ownerAddress, reason),
    poolAddress: args.poolAddress,
    positionAddress: args.positionAddress,
    fees: args.fees,
  });
  const serialized = args.transactions.map((instructions) => instructions.map(serializeInstruction));
  const destinations = await readDestinations(ownerAddress, args.fees);
  if (destinations.some((d) => d.tokenAccount !== null && !appearsInClaim(d.tokenAccount, serialized))) {
    return failure(DESTINATION_MISMATCH);
  }

  const watched = destinations.filter((d) => d.tokenAccount !== null);
  const watchKeys = watched.map((d) => new PublicKey(d.tokenAccount as string));
  const groups: ClaimGroup[] = [];
  const postsByDestination: Array<Array<bigint | null>> = watched.map(() => []);
  for (const [index, instructions] of args.transactions.entries()) {
    const run = await simulate(args.owner, instructions, watchKeys);
    if (!run.simulation.ok) return failure(SIMULATION_FAILED);
    run.postAmounts.forEach((amount, slot) => postsByDestination[slot].push(amount));
    groups.push({ instructions: serialized[index], simulation: run.simulation });
  }

  const finalDestinations: ClaimDestination[] = destinations.map((destination) => {
    const slot = watched.indexOf(destination);
    const { preAmount, decimals, ...rest } = destination;
    return {
      ...rest,
      simulatedAmount: slot >= 0 ? simulatedReceive(preAmount, postsByDestination[slot], decimals) : null,
    };
  });

  return {
    canClaim: true,
    reason: null,
    protocol: args.protocol,
    poolAddress: args.poolAddress,
    positionAddress: args.positionAddress,
    owner: ownerAddress,
    fees: args.fees,
    destinations: finalDestinations,
    claimWarnings: closeAccountWarnings(groups, ownerAddress),
    groups,
    preparedAt: new Date().toISOString(),
    source: args.source,
  };
}

function baseFailure(protocol: Protocol | null, owner: string | null, reason: string): ClaimPreparation {
  return {
    canClaim: false,
    reason,
    protocol,
    poolAddress: null,
    positionAddress: null,
    owner,
    fees: [],
    destinations: [],
    claimWarnings: [],
    groups: [],
    preparedAt: new Date().toISOString(),
    source: null,
  };
}

async function prepareDlmm(
  ownerAddress: string,
  poolAddress: string,
  positionAddress: string,
): Promise<ClaimPreparation> {
  const owner = assertPublicKey(ownerAddress, "wallet");
  const pool = assertPublicKey(poolAddress, "pool");
  const positionKey = assertPublicKey(positionAddress, "position");
  const view = await getDlmmPosition(ownerAddress, positionAddress);
  if (!view) {
    return {
      ...baseFailure(
        "DLMM",
        ownerAddress,
        "Plunko couldn't verify this position as owned by the wallet. The read may have failed, or it may not be open. Plunko won't prepare a transaction it can't verify.",
      ),
      poolAddress,
      positionAddress,
    };
  }
  if (!view.claimable) {
    return {
      ...baseFailure("DLMM", ownerAddress, view.claimReason ?? "There are no fees to claim."),
      poolAddress,
      positionAddress,
      fees: view.unclaimedFees,
    };
  }

  try {
    const { default: DLMM } = await import("@meteora-ag/dlmm");
    const dlmm = await DLMM.create(getConnection(), pool);
    const { userPositions } = await dlmm.getPositionsByUserAndLbPair(owner);
    const position = userPositions.find(
      (candidate: { publicKey: PublicKey }) => candidate.publicKey.equals(positionKey),
    );
    if (!position) {
      return {
        ...baseFailure("DLMM", ownerAddress, "Plunko couldn't find that position in the live DLMM pool."),
        poolAddress,
        positionAddress,
        fees: view.unclaimedFees,
      };
    }
    const transactions = await dlmm.claimSwapFee({ owner, position });
    if (!transactions.length) {
      return {
        ...baseFailure("DLMM", ownerAddress, "Meteora did not return a claim transaction."),
        poolAddress,
        positionAddress,
        fees: view.unclaimedFees,
      };
    }

    return await finishClaim({
      protocol: "DLMM",
      owner,
      poolAddress,
      positionAddress,
      fees: view.unclaimedFees,
      transactions: transactions.map((transaction) => transaction.instructions),
      source: "Meteora DLMM SDK claimSwapFee + Solana RPC simulation",
    });
  } catch (error) {
    return {
      ...baseFailure(
        "DLMM",
        ownerAddress,
        `Plunko couldn't prepare this claim: ${publicErrorMessage(error, "live data couldn't be read", "DLMM claim prepare")}. Nothing was signed or sent.`,
      ),
      poolAddress,
      positionAddress,
      fees: view.unclaimedFees,
    };
  }
}

async function prepareDamm(
  ownerAddress: string,
  poolAddress: string,
  positionAddress: string,
): Promise<ClaimPreparation> {
  const owner = assertPublicKey(ownerAddress, "wallet");
  const positionKey = assertPublicKey(positionAddress, "position");
  const view = await getDammPosition(ownerAddress, positionAddress);
  if (!view) {
    return {
      ...baseFailure(
        "DAMM v2",
        ownerAddress,
        "Plunko couldn't verify this position as owned by the wallet. The read may have failed, or it may not be open. Plunko won't prepare a transaction it can't verify.",
      ),
      poolAddress,
      positionAddress,
    };
  }
  if (!view.claimable) {
    return {
      ...baseFailure("DAMM v2", ownerAddress, view.claimReason ?? "There are no fees to claim."),
      poolAddress,
      positionAddress,
      fees: view.unclaimedFees,
    };
  }

  try {
    const { CpAmm, derivePositionNftAccount } = await import("@meteora-ag/cp-amm-sdk");
    const connection = getConnection();
    const cp = new CpAmm(connection);
    const positions = await cp.getPositionsByUser(owner);
    const position = positions.find((candidate) => candidate.position.equals(positionKey));
    if (!position) {
      return {
        ...baseFailure("DAMM v2", ownerAddress, "Plunko couldn't find that position in the live DAMM v2 pool."),
        poolAddress,
        positionAddress,
        fees: view.unclaimedFees,
      };
    }
    if (!position.positionState.pool.equals(new PublicKey(poolAddress))) {
      return {
        ...baseFailure("DAMM v2", ownerAddress, "That position belongs to a different pool than the one you opened."),
        poolAddress,
        positionAddress,
        fees: view.unclaimedFees,
      };
    }
    const poolState = await cp.fetchPoolState(position.positionState.pool);
    const [mintAAccount, mintBAccount] = await Promise.all([
      connection.getAccountInfo(poolState.tokenAMint, "confirmed"),
      connection.getAccountInfo(poolState.tokenBMint, "confirmed"),
    ]);
    // Guessing the classic token program for an unreadable mint would build a claim
    // that pays into the wrong account, so stop instead.
    const tokenAProgram = mintAAccount?.owner;
    const tokenBProgram = mintBAccount?.owner;
    if (
      !tokenAProgram ||
      !tokenBProgram ||
      !isTokenProgram(tokenAProgram.toBase58()) ||
      !isTokenProgram(tokenBProgram.toBase58())
    ) {
      return {
        ...baseFailure("DAMM v2", ownerAddress, "Plunko couldn't read which token program each fee token uses, so it won't build the claim."),
        poolAddress,
        positionAddress,
        fees: view.unclaimedFees,
      };
    }
    const positionNftAccount = derivePositionNftAccount(position.positionState.nftMint);
    const transaction = await cp.claimPositionFee2({
      owner,
      receiver: owner,
      position: position.position,
      pool: position.positionState.pool,
      positionNftAccount,
      tokenAMint: poolState.tokenAMint,
      tokenBMint: poolState.tokenBMint,
      tokenAVault: poolState.tokenAVault,
      tokenBVault: poolState.tokenBVault,
      tokenAProgram,
      tokenBProgram,
    });
    return await finishClaim({
      protocol: "DAMM v2",
      owner,
      poolAddress: position.positionState.pool.toBase58(),
      positionAddress,
      fees: view.unclaimedFees,
      transactions: [transaction.instructions],
      source: "Meteora cp-amm SDK claimPositionFee2 + Solana RPC simulation",
    });
  } catch (error) {
    return {
      ...baseFailure(
        "DAMM v2",
        ownerAddress,
        `Plunko couldn't prepare this claim: ${publicErrorMessage(error, "live data couldn't be read", "DAMM v2 claim prepare")}. Nothing was signed or sent.`,
      ),
      poolAddress,
      positionAddress,
      fees: view.unclaimedFees,
    };
  }
}

export async function prepareClaim(
  protocol: Protocol,
  owner: string,
  pool: string,
  position: string,
): Promise<ClaimPreparation> {
  if (protocol === "DLMM") return prepareDlmm(owner, pool, position);
  return prepareDamm(owner, pool, position);
}

export function feesTotal(fees: FeeAmount[]): number | null {
  let total = 0;
  for (const fee of fees) {
    if (fee.valueUsd === null) return null;
    total += fee.valueUsd;
  }
  return total;
}
