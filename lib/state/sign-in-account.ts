// What the Me tab says about the account the saver is in: the way in and the wallet it opens, and
// which ways in that Coinbase CDP account has. CDP treats each way in as a separate user unless they
// are linked, so "Signed in with Google · wallet AD4H…A9b" is what lets someone notice they opened a
// second, empty account (founder, 12 Dec 2026). Pure.
import { sessionLabel, type Session } from "./session";
import type { Catalog } from "../../shared/i18n/catalog";

export function shortWallet(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** "Signed in with Google · wallet AD4H…A9b" for Google, email and Apple; the older line otherwise. */
export function accountLine(session: Session | null, copy: Pick<Catalog, "me" | "account">): string {
  if (session && session.address && (session.method === "google" || session.method === "email" || session.method === "apple")) {
    return copy.account.signedInWith(copy.account.way[session.method], shortWallet(session.address));
  }
  return sessionLabel(session, copy.me.session);
}

/** The part of CDP's User this reads; a structural type so a test needs no SDK object. */
export interface UserWithMethods {
  authenticationMethods?: {
    google?: unknown;
    apple?: unknown;
    email?: { email?: string } | undefined;
  } | null;
}

export interface LinkedWays {
  google: boolean;
  apple: boolean;
  /** The linked email address, or null. */
  email: string | null;
}

export function linkedWays(user: UserWithMethods | null | undefined): LinkedWays {
  const methods = user?.authenticationMethods ?? {};
  const email = methods.email?.email;
  return {
    google: Boolean(methods.google),
    email: typeof email === "string" && email ? email : null,
    apple: Boolean(methods.apple),
  };
}
