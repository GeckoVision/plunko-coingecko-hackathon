import { useCreateSolanaAccount, useIsSignedIn, useSolanaAddress } from "@coinbase/cdp-hooks";
import { useEffect, useRef, useState } from "react";

import { useSession, type SessionMethod } from "@/lib/state/session";
import { LOGIN_COPY } from "@/shared/login-copy";

type EmbeddedMethod = Extract<SessionMethod, "email" | "google" | "apple">;

/**
 * The step after any CDP sign-in (email code, Google, Apple): wait for the saver's Solana
 * account, which CDP creates at sign-in (`solana.createOnLogin`), create it if an older account
 * has none, then record the Plunko session with that address and the way the person came in.
 * Shared by the phone and the web build (app-providers.web.tsx finishes a web Google return).
 * `copy` holds the two failure lines in the screen's language (useCopy().login); English when left
 * out, as app-providers.web.tsx does: it sits outside the store that holds the language.
 */
export function useEmbeddedSignIn(copy: { email: { failed: string; walletFailed: string } } = LOGIN_COPY) {
  const { isSignedIn } = useIsSignedIn();
  const { solanaAddress } = useSolanaAddress();
  const { createSolanaAccount } = useCreateSolanaAccount();
  const { signIn } = useSession();
  // The way in the person chose; the session step runs once CDP reports the account.
  const [wanted, setWanted] = useState<EmbeddedMethod | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const createTried = useRef(false);

  useEffect(() => {
    if (wanted === null || !isSignedIn || busy.current) return;
    if (solanaAddress) {
      busy.current = true;
      signIn(wanted, solanaAddress)
        .catch(() => setError(copy.email.failed))
        .finally(() => {
          busy.current = false;
          setWanted(null);
        });
      return;
    }
    // Signed in but no Solana account yet: give createOnLogin a moment, then create it once.
    if (createTried.current) return;
    const timer = setTimeout(() => {
      if (createTried.current) return;
      createTried.current = true;
      busy.current = true;
      createSolanaAccount()
        .catch(() => {
          setWanted(null);
          setError(copy.email.walletFailed);
        })
        .finally(() => {
          busy.current = false;
        });
    }, 2500);
    return () => clearTimeout(timer);
  }, [wanted, isSignedIn, solanaAddress, signIn, createSolanaAccount, copy]);

  return {
    /** A CDP session is already on this phone: the code or provider page can be skipped. */
    hasUser: isSignedIn,
    settingUp: wanted !== null && error === null,
    error,
    setError,
    /** Call after CDP's sign-in resolved (or when a CDP session is already here). */
    finish: (method: EmbeddedMethod) => {
      setError(null);
      setWanted(method);
    },
    /** The provider page was closed or failed: stop waiting and show why. */
    stop: (message: string) => {
      setWanted(null);
      setError(message);
    },
    retry: (method: EmbeddedMethod) => {
      setError(null);
      createTried.current = false;
      setWanted(method);
    },
  };
}
