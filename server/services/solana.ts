import { Connection, PublicKey } from "@solana/web3.js";
import type { SourceRef } from "../../shared/kobby";
import type { ServerErrorCode } from "../../shared/server-errors";
import { UserFacingError } from "../_core/errors";

export const MAINNET_RPC =
  process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

let connection: Connection | null = null;

export function getConnection(): Connection {
  if (!connection) {
    connection = new Connection(MAINNET_RPC, "confirmed");
  }
  return connection;
}

/** What the address should be, so the refusal can name it in the screen's language. */
export type AddressLabel = "address" | "wallet" | "position" | "pool" | "token mint";

const ADDRESS_CODE: Readonly<Record<AddressLabel, ServerErrorCode>> = Object.freeze({
  address: "addressInvalid",
  wallet: "addressInvalidWallet",
  position: "addressInvalidPosition",
  pool: "addressInvalidPool",
  "token mint": "addressInvalidMint",
});

export function assertPublicKey(value: string, label: AddressLabel = "address"): PublicKey {
  if (!value || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) {
    throw new UserFacingError(ADDRESS_CODE[label]);
  }
  try {
    return new PublicKey(value);
  } catch {
    throw new UserFacingError(ADDRESS_CODE[label]);
  }
}

export function sourceNow(label: string, url?: string, fetchedAt = new Date().toISOString()): SourceRef {
  return { label, url, fetchedAt, status: "live" };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong while reading live data.";
}

export function isRateLimitError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("429") || message.includes("rate") || message.includes("too many");
}
