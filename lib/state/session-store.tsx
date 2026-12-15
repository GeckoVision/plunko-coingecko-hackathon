import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { rememberLastMethod } from "./last-method";
import {
  SessionContext,
  clearSession,
  loadSession,
  makeSession,
  saveSession,
  type Session,
  type SessionContextValue,
  type SessionMethod,
} from "./session";
import { sessionStorage } from "./session-storage";
import { track } from "../data/events";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const cleanups = useRef(new Set<() => Promise<void> | void>());

  useEffect(() => {
    let alive = true;
    loadSession(sessionStorage)
      .catch(() => null)
      .then((stored) => {
        if (!alive) return;
        setSession(stored);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const signIn = useCallback(async (method: SessionMethod, address: string | null) => {
    const next = makeSession(method, address);
    await saveSession(sessionStorage, next).catch(() => {
      // Storage failing only means signing in again next launch.
    });
    setSession(next);
    // The sign-in screen's "Last time: Google" (lib/state/last-method.ts). Kept after sign-out on
    // purpose: that is when the hint is needed. "Delete my data" removes it with every kobby. key.
    void rememberLastMethod(AsyncStorage, method);
    // Counted by method only: never the address.
    track("sign_in", method);
  }, []);

  const signOut = useCallback(async () => {
    await clearSession(sessionStorage, [...cleanups.current]).catch(() => {});
    setSession(null);
  }, []);

  const registerSignOut = useCallback((cleanup: () => Promise<void> | void) => {
    cleanups.current.add(cleanup);
    return () => {
      cleanups.current.delete(cleanup);
    };
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({ session, ready, signIn, signOut, registerSignOut }),
    [session, ready, signIn, signOut, registerSignOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export { useSession } from "./session";
