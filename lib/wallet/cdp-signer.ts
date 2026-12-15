import { createContext, useContext } from "react";

/**
 * What the wallet provider needs from Coinbase CDP to sign for a sign-in wallet: the saver's
 * access token (the fee relay's server checks it) and a signature as the saver. CDP's hooks
 * work only inside CDPHooksProvider, which mounts only when CDP is configured, so a bridge
 * there fills this in (src/features/core/data-access/cdp-shared.tsx). Null: no CDP.
 */
export type CdpSigner = {
  /**
   * True once CDP has a signed-in user. False for a moment after the app opens with a saved
   * session: CDP restores its user asynchronously and refuses to sign until it has.
   */
  signedIn: boolean;
  getAccessToken: () => Promise<string | null>;
  signTransaction: (owner: string, wireBase64: string) => Promise<string>;
  /** A plain-text signature as the saver (goal commitment, pot, badge): base64 message in, CDP's signature string out. */
  signMessage: (owner: string, messageBase64: string) => Promise<string>;
};

export const CdpSignerContext = createContext<CdpSigner | null>(null);

export function useCdpSigner(): CdpSigner | null {
  return useContext(CdpSignerContext);
}
