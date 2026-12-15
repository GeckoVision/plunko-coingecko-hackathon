import AsyncStorage from "@react-native-async-storage/async-storage";

import type { SessionStorage } from "./session";

// Web (the read-only preview): AsyncStorage, which is localStorage there. The session holds
// no secret, only how and when someone opened the preview.
export const sessionStorage: SessionStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};
