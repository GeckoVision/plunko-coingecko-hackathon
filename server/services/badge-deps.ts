import { Connection, PublicKey, SendTransactionError } from "@solana/web3.js";

import { badgeRpcUrl, type BadgeEnv } from "./badge-config";
import { BadgeSendError, type BadgeDeps, type BadgeRpc } from "./badges";

/** How long one request waits for the transaction to confirm. Vercel ends the function at 60 s. */
const CONFIRM_WAIT_MS = 30_000;
const POLL_MS = 1_500;

const connections = new Map<string, Connection>();

function connectionFor(url: string): Connection {
  let connection = connections.get(url);
  if (!connection) {
    connection = new Connection(url, "confirmed");
    connections.set(url, connection);
  }
  return connection;
}

export function badgeRpc(connection: Connection): BadgeRpc {
  return {
    async getAccountInfo(address) {
      const info = await connection.getAccountInfo(new PublicKey(address), "confirmed");
      return info ? { owner: info.owner.toBase58(), lamports: info.lamports } : null;
    },
    getBalance: (address) => connection.getBalance(new PublicKey(address), "confirmed"),
    async getSignaturesForAddress(address, limit) {
      const rows = await connection.getSignaturesForAddress(new PublicKey(address), { limit }, "confirmed");
      return rows.map((row) => ({ signature: row.signature, blockTime: row.blockTime ?? null, failed: row.err !== null }));
    },
    async getLatestBlockhash() {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      return { blockhash, lastValidBlockHeight };
    },
    getBlockHeight: () => connection.getBlockHeight("confirmed"),
    getGenesisHash: () => connection.getGenesisHash(),
  };
}

/** Send with the node's own simulation first, then wait for "confirmed". */
export async function sendAndConfirm(connection: Connection, transaction: Uint8Array, waitMs = CONFIRM_WAIT_MS): Promise<string> {
  let signature: string;
  try {
    signature = await connection.sendRawTransaction(transaction, { preflightCommitment: "confirmed", maxRetries: 3 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // The node answered and refused (its simulation failed, or the blockhash is unknown): not broadcast.
    if (error instanceof SendTransactionError) throw new BadgeSendError("rejected", message);
    throw new BadgeSendError("timeout", message);
  }
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const status = (await connection.getSignatureStatuses([signature]).catch(() => null))?.value[0];
    if (status?.err) throw new BadgeSendError("landed-failed", `The transaction landed and failed: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return signature;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new BadgeSendError("timeout", "The transaction was sent and is not confirmed yet.");
}

/** The live dependencies: the cluster's node, the real clock, the real environment. */
export function badgeDeps(env: BadgeEnv = process.env): BadgeDeps {
  const connection = connectionFor(badgeRpcUrl(env));
  return {
    env,
    now: () => new Date(),
    rpc: badgeRpc(connection),
    send: (transaction) => sendAndConfirm(connection, transaction),
  };
}
