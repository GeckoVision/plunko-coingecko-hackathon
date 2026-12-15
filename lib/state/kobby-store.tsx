import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  BACKUP_KEY_PREFIX,
  INITIAL_STATE,
  STORAGE_KEY,
  applyLessonCompletion,
  dayKey,
  parseStoredState,
  withReading,
  withPot,
  withoutPot,
  withReceipt,
  type KobbyState,
} from "./kobby-state";
import { stampCommit } from "./profile-merge";
import type { ReadingInput, Receipt } from "../../shared/memory";

export {
  INITIAL_STATE,
  advanceStreak,
  dayKey,
  type Currency,
  type GoalId,
  type GoalPicture,
  type KobbyState,
  type ProfileId,
  type SavingOptionId,
} from "./kobby-state";

interface StoreValue {
  state: KobbyState;
  ready: boolean;
  /** The last local day the app was opened before this session ("YYYY-MM-DD"); null on a first open. */
  previousOpenDay: string | null;
  update: (patch: Partial<KobbyState>) => void;
  completeLesson: (lessonId: string) => { firstEver: boolean; newBadges: string[] };
  markJarTried: () => void;
  addPretend: (amount: number) => void;
  /** Marks a small moment as shown. True the first time, false when it was already marked. */
  markMoment: (id: string) => boolean;
  /** Keeps the receipt of a move that landed and matched. The same signature is kept once. */
  addReceipt: (receipt: Receipt) => void;
  /** Keeps what Track just read from the wallet and the vaults, with today's date. */
  saveReading: (reading: ReadingInput) => void;
  /** Lists a shared pot on this phone (after the server accepted the join). */
  addPot: (id: string) => void;
  /** Takes a shared pot off this phone (after leaving it, or when it no longer exists). */
  removePot: (id: string) => void;
  reset: () => void;
  /**
   * Takes a whole state from the saved-plan sync (lib/state/profile-merge.ts) as it is: its
   * `updatedAt` is the server's, so it is not stamped again.
   */
  adopt: (next: KobbyState) => void;
}

const Ctx = createContext<StoreValue | null>(null);

export function KobbyStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<KobbyState>(INITIAL_STATE);
  const [ready, setReady] = useState(false);
  const [previousOpenDay, setPreviousOpenDay] = useState<string | null>(null);
  // The latest committed state, read synchronously. Every change goes through commit(), so a
  // caller that needs a result (completeLesson) computes it here, never inside a setState
  // updater: updaters can run twice under StrictMode or later than the caller returns.
  const current = useRef<KobbyState>(INITIAL_STATE);
  // Set by reset(): the fresh state that follows a delete is not written back, so no record of
  // Plunko's is left on the phone until the user does something new.
  const wiped = useRef(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then(async (raw) => {
        const parsed = parseStoredState(raw);
        if (parsed.backup !== null) {
          console.warn(`[kobby] ${parsed.reason}; the old record is kept under a backup key.`);
          await AsyncStorage.setItem(`${BACKUP_KEY_PREFIX}${Date.now()}`, parsed.backup).catch((error) =>
            console.warn("[kobby] could not write the state backup", error),
          );
        }
        if (!alive) return;
        // The day of the last open is read once, for "Welcome back", then set to today.
        // A language tapped before the stored record finished loading (the sign-in screen) is kept.
        const opened = { ...parsed.state, language: current.current.language ?? parsed.state.language, lastOpenDay: dayKey() };
        setPreviousOpenDay(parsed.state.lastOpenDay);
        current.current = opened;
        setState(opened);
      })
      .catch((error) => console.warn("[kobby] could not read stored state", error))
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Persist after the state is committed and only once the stored record has been read,
  // so a slow read can never be overwritten by the initial state.
  useEffect(() => {
    if (!ready) return;
    if (wiped.current) {
      wiped.current = false;
      return;
    }
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch((error) =>
      console.warn("[kobby] could not save state", error),
    );
  }, [state, ready]);

  const commit = useCallback((next: KobbyState) => {
    if (next === current.current) return;
    // A change to the plan moves updatedAt, so the newer copy wins between devices.
    const stamped = stampCommit(current.current, next, Date.now());
    current.current = stamped;
    setState(stamped);
  }, []);

  const adopt = useCallback((next: KobbyState) => {
    if (next === current.current) return;
    current.current = next;
    setState(next);
  }, []);

  const update = useCallback(
    (patch: Partial<KobbyState>) => commit({ ...current.current, ...patch }),
    [commit],
  );

  const completeLesson = useCallback(
    (lessonId: string) => {
      const { next, firstEver, newBadges } = applyLessonCompletion(current.current, lessonId, dayKey());
      commit(next);
      return { firstEver, newBadges };
    },
    [commit],
  );

  const markJarTried = useCallback(() => {
    const prev = current.current;
    if (prev.jarTried) return;
    commit({ ...prev, jarTried: true });
  }, [commit]);

  const addPretend = useCallback(
    (amount: number) => {
      const prev = current.current;
      commit({ ...prev, pretendSaved: Math.max(0, prev.pretendSaved + amount) });
    },
    [commit],
  );

  const markMoment = useCallback(
    (id: string) => {
      const prev = current.current;
      if (prev.moments.includes(id)) return false;
      commit({ ...prev, moments: [...prev.moments, id] });
      return true;
    },
    [commit],
  );

  const addReceipt = useCallback((receipt: Receipt) => commit(withReceipt(current.current, receipt)), [commit]);
  const saveReading = useCallback((reading: ReadingInput) => commit(withReading(current.current, reading, dayKey())), [commit]);
  const addPot = useCallback((id: string) => commit(withPot(current.current, id)), [commit]);
  const removePot = useCallback((id: string) => commit(withoutPot(current.current, id)), [commit]);

  const reset = useCallback(() => {
    // Back to the first state in memory, and the stored record removed rather than rewritten.
    wiped.current = true;
    // Not stamped: a wiped record has no plan to win with.
    adopt({ ...INITIAL_STATE, lastOpenDay: dayKey() });
    AsyncStorage.removeItem(STORAGE_KEY).catch((error) => console.warn("[kobby] could not remove the stored state", error));
  }, [adopt]);

  const value = useMemo(
    () => ({ state, ready, previousOpenDay, update, completeLesson, markJarTried, addPretend, markMoment, addReceipt, saveReading, addPot, removePot, reset, adopt }),
    [state, ready, previousOpenDay, update, completeLesson, markJarTried, addPretend, markMoment, addReceipt, saveReading, addPot, removePot, reset, adopt],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * True for the life of a screen the first time `eligible` holds and the moment was not marked
 * before; it marks the moment as it turns true. A screen shows its once-only line while this is true.
 */
export function useMoment(id: string, eligible: boolean): boolean {
  const { ready, markMoment } = useKobby();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (ready && eligible && !shown && markMoment(id)) setShown(true);
  }, [ready, eligible, shown, markMoment, id]);
  return shown;
}

export function useKobby(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useKobby must be used inside KobbyStoreProvider");
  return v;
}
