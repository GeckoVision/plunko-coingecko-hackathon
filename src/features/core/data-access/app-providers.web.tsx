import { CDPHooksProvider, useOAuthState } from '@coinbase/cdp-hooks'
import { ReactNode, useEffect, useRef, useState } from 'react'

import { googleLinkResult, setLinkResult, takeLinkPending } from '@/lib/wallet/link-sign-in'
import { useEmbeddedSignIn } from '@/lib/wallet/use-embedded-sign-in'
import { webOAuthReturn } from '@/shared/oauth-callback'

import { CdpSignOutBridge, CdpSignerBridge, baseCdpConfig, cdpConfigured } from './cdp-shared'

// The web build signs in like the phone (founder, 11 Dec 2026): Google and email through Coinbase's
// CDP embedded wallets, or a browser wallet (lib/wallet/wallet-provider.tsx). On the web, CDP sends
// the page to Google and back to the same address with ?code=…; its SDK finishes the exchange on
// load. The provider is read here, before the SDK tidies the address bar, so Plunko knows which
// way in it was and records the session once the Solana account is ready.
export { cdpConfigured }

const returning = typeof window !== 'undefined' ? webOAuthReturn(window.location.search) : null

/**
 * After the Google page sends the browser back: record the session once CDP reports the account. A
 * return from "Add Google" on the Me tab (lib/wallet/link-sign-in.ts marked it before leaving) is
 * not a sign-in: the session in force stays, and the link's answer goes to the Me tab instead.
 */
function WebOAuthFinish() {
  const { finish, hasUser } = useEmbeddedSignIn()
  const { oauthState } = useOAuthState()
  const [linking] = useState(() => (returning ? takeLinkPending() : null))
  const started = useRef(false)
  useEffect(() => {
    if (!returning || started.current || linking) return
    if (!hasUser) return
    started.current = true
    finish(returning)
  }, [finish, hasUser, linking])
  useEffect(() => {
    if (linking !== 'google' || started.current) return
    const answer = googleLinkResult(oauthState)
    if (!answer) return
    started.current = true
    setLinkResult(answer)
  }, [linking, oauthState])
  return null
}

export function AppProviders({ children }: { children: ReactNode }) {
  if (!cdpConfigured) return <>{children}</>
  return (
    <CDPHooksProvider config={baseCdpConfig}>
      <CdpSignOutBridge />
      <WebOAuthFinish />
      <CdpSignerBridge>{children}</CdpSignerBridge>
    </CDPHooksProvider>
  )
}
