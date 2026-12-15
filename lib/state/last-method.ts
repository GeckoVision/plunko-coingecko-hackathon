// The way in used last on this device, so the sign-in screen can say "Last time: Google". Coinbase
// CDP opens a different account for each way in unless they are linked (founder, 12 Dec 2026: Google
// on the phone, email on the web, two wallets), so the hint keeps a returning saver on the same one.
// Only the method name is stored: no address, no token. The key starts with "kobby." so "Delete my
// data" removes it (lib/state/reset.ts). Pure, storage passed in.
import type { SessionMethod } from "./session";

export const LAST_METHOD_KEY = "kobby.lastSignIn.v1";

/** The ways in worth remembering; the preview is not a way in to an account. */
export type LastMethod = Exclude<SessionMethod, "preview">;

const REMEMBERED: readonly LastMethod[] = ["google", "email", "apple", "wallet"];

export interface LastMethodStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export function parseLastMethod(raw: string | null | undefined): LastMethod | null {
  return raw && (REMEMBERED as readonly string[]).includes(raw) ? (raw as LastMethod) : null;
}

/** Never throws: a hint that cannot be stored is only a hint missing next time. */
export async function rememberLastMethod(storage: LastMethodStorage, method: SessionMethod): Promise<void> {
  const remembered = parseLastMethod(method);
  if (!remembered) return;
  try {
    await storage.setItem(LAST_METHOD_KEY, remembered);
  } catch {
    // Nothing to do: the screen just shows no hint.
  }
}

export async function readLastMethod(storage: Pick<LastMethodStorage, "getItem">): Promise<LastMethod | null> {
  try {
    return parseLastMethod(await storage.getItem(LAST_METHOD_KEY));
  } catch {
    return null;
  }
}
