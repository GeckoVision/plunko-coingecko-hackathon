export type SignedCommitment = { address: string; message: Uint8Array; signature: Uint8Array };

export interface CommitmentSigner {
  /** False when there is no wallet that can sign a message (e.g. a browser with no extension). */
  available: boolean;
  /** Why it is not available, in words the user reads; null when available. */
  unavailableReason: string | null;
  /** "plunko": the Plunko account (CDP) signs, no wallet app opens. "wallet": a wallet app or browser wallet. */
  signedBy: "plunko" | "wallet";
  /** The wallet connected now, when known. */
  address: string | null;
  /** True when the phone may show a "which wallet?" chooser (Android MWA with several wallet apps). */
  mayAskWhichWallet: boolean;
  /** Ask the wallet to sign the text built for its own address. Never sends a transaction. */
  sign(build: (address: string) => string): Promise<SignedCommitment>;
}
