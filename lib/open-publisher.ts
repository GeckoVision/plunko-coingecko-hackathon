// Opens a news item's publisher page: a new tab on web, the in-app browser on a phone (the system
// browser if that fails). Only https links open; the server already drops anything else.
import { openBrowserAsync } from "expo-web-browser";
import { Linking, Platform } from "react-native";

export function openPublisher(url: string): void {
  if (!/^https:\/\//.test(url)) return;
  if (Platform.OS === "web") {
    globalThis.open?.(url, "_blank", "noopener,noreferrer");
    return;
  }
  openBrowserAsync(url).catch(() => void Linking.openURL(url));
}
