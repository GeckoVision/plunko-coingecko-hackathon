import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import type { SessionStorage } from "./session";

// Android: expo-secure-store (Keystore-backed). If the module is missing from a build, the
// session falls back to AsyncStorage; it holds no secret either way (method, address, time).
async function secureAvailable(): Promise<boolean> {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export const sessionStorage: SessionStorage = {
  async getItem(key) {
    if (await secureAvailable()) {
      const value = await SecureStore.getItemAsync(key);
      if (value !== null) return value;
    }
    return AsyncStorage.getItem(key);
  },
  async setItem(key, value) {
    if (await secureAvailable()) {
      await SecureStore.setItemAsync(key, value);
      return;
    }
    await AsyncStorage.setItem(key, value);
  },
  async removeItem(key) {
    if (await secureAvailable()) await SecureStore.deleteItemAsync(key).catch(() => {});
    await AsyncStorage.removeItem(key);
  },
};
