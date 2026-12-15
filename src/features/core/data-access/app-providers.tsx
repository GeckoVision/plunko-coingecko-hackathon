import { CDPHooksProvider, type Config } from '@coinbase/cdp-hooks'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { ReactNode } from 'react'

import { APP_IDENTITY, MAINNET_RPC } from '@/lib/wallet/types'

import { CdpSignOutBridge, CdpSignerBridge, baseCdpConfig, cdpConfigured } from './cdp-shared'

// Two ways in, nested: Coinbase's CDP embedded wallets outside (email, Google, Apple: the person
// gets a Solana wallet without installing anything), the Mobile Wallet Adapter inside (Phantom,
// Solflare, the Seeker wallet). CDP mounts only when its project id is set; without it the app still
// runs on the wallets alone. The query client and gesture root live in app/_layout.tsx.
export { cdpConfigured }

/** Where Google and Apple hand the person back to the app. Also listed in the CDP Portal's domains. */
export const CDP_OAUTH_CALLBACK = 'kobby://oauth-callback'

const cdpConfig: Config = { ...baseCdpConfig, nativeOAuthCallback: CDP_OAUTH_CALLBACK }

const cluster = {
  id: 'solana:mainnet' as const,
  url: MAINNET_RPC,
  urlWs: 'wss://api.mainnet-beta.solana.com',
}

export function AppProviders({ children }: { children: ReactNode }) {
  const wallet = (
    <MobileWalletProvider cluster={cluster} identity={APP_IDENTITY}>
      {children}
    </MobileWalletProvider>
  )
  if (!cdpConfigured) return wallet
  return (
    <CDPHooksProvider config={cdpConfig}>
      <CdpSignOutBridge />
      <CdpSignerBridge>{wallet}</CdpSignerBridge>
    </CDPHooksProvider>
  )
}
