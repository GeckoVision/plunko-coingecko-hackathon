/**
 * What Coinbase's CDP sends back to `kobby://oauth-callback` after Google or Apple.
 *
 * Why Plunko reads it itself: CDP comes back as `kobby:///oauth-callback?...` (three slashes),
 * which does not start with the `kobby://oauth-callback` the SDK waits for, so the SDK's browser
 * session never sees it and Android opens the app on that link instead (measured on the Seeker,
 * 11 Dec 2026: "Unmatched Route"). The route app/oauth-callback.tsx finishes the sign-in with
 * these values.
 */
export type OAuthProvider = 'google' | 'apple'

export type OAuthCallback =
  | { kind: 'code'; code: string; flowId: string; provider: OAuthProvider }
  | { kind: 'error'; reason: string }
  | { kind: 'none' }

type Params = Record<string, string | string[] | undefined>

const PROVIDERS: readonly OAuthProvider[] = ['google', 'apple']
// Codes and flow ids are UUIDs today; anything outside this shape is refused, never sent on.
const TOKEN = /^[A-Za-z0-9._~-]{8,512}$/

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export function parseOAuthCallback(params: Params): OAuthCallback {
  const error = one(params.error)
  if (error) return { kind: 'error', reason: `${error} ${one(params.error_description) ?? ''}`.trim().slice(0, 200) }
  const code = one(params.code)
  const flowId = one(params.flow_id)
  const provider = one(params.provider_type)
  if (!code || !flowId || !provider) return { kind: 'none' }
  if (!TOKEN.test(code) || !TOKEN.test(flowId)) return { kind: 'error', reason: 'malformed callback' }
  if (!PROVIDERS.includes(provider as OAuthProvider)) return { kind: 'error', reason: 'unknown provider' }
  return { kind: 'code', code, flowId, provider: provider as OAuthProvider }
}

// A code can be exchanged once. The route can mount twice (Android re-delivers the link, React
// remounts), so the first mount claims it and later ones only wait for the session.
const claimed = new Set<string>()

export function claimOAuthCode(code: string): boolean {
  if (claimed.has(code)) return false
  claimed.add(code)
  return true
}

/**
 * Web: which provider the page came back from, read from the address bar's query before CDP's SDK
 * removes it. Only the provider is kept; the code is the SDK's to exchange.
 */
export function webOAuthReturn(search: string): OAuthProvider | null {
  const params = Object.fromEntries(new URLSearchParams(search))
  const callback = parseOAuthCallback(params)
  return callback.kind === 'code' ? callback.provider : null
}
