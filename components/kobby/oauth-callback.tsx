import { Redirect } from 'expo-router'

/** On the web, Google comes back to the page it left (app-providers.web.tsx finishes it), never here. */
export function OAuthCallbackScreen() {
  return <Redirect href="/login" />
}
