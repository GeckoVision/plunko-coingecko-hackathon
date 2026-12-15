import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { COMMITMENT_STORAGE_KEY, parseStoredCommitment, type StoredCommitment } from "@/shared/commitment";

/**
 * The signed goal kept on this phone (kobby:commitment:v1), or null. Tabs stay mounted while the
 * saver signs on Sign or Track, so it is read again on every focus and whenever `refreshKey` changes.
 */
export function useStoredCommitment(refreshKey = 0): StoredCommitment | null {
  const [record, setRecord] = useState<StoredCommitment | null>(null);
  const read = useCallback(() => {
    let live = true;
    AsyncStorage.getItem(COMMITMENT_STORAGE_KEY)
      .then((raw) => {
        if (live) setRecord(parseStoredCommitment(raw));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  useFocusEffect(read);
  useEffect(read, [read, refreshKey]);
  return record;
}
