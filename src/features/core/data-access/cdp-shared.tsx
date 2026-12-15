import { useGetAccessToken, useIsSignedIn, useSignOut, useSignSolanaMessage, useSignSolanaTransaction, type Config } from '@coinbase/cdp-hooks'
import { ReactNode, useEffect, useMemo } from 'react'

import { useSession } from '@/lib/state/session'
import { CdpSignerContext, type CdpSigner } from '@/lib/wallet/cdp-signer'

// What the phone and the web build share about Coinbase's CDP embedded wallets: the project id,
// the config, and the two bridges into Plunko's session and wallet provider. The providers that
// mount them differ (app-providers.tsx adds the Mobile Wallet Adapter; app-providers.web.tsx not).
const cdpProjectId = process.env.EXPO_PUBLIC_CDP_PROJECT_ID?.trim()

export const cdpConfigured = Boolean(cdpProjectId)

export const baseCdpConfig: Config = {
  projectId: cdpProjectId ?? '',
  solana: { createOnLogin: true },
  disableAnalytics: true,
}

/** Signing out of Plunko also signs out of CDP, so the next sign-in starts fresh. */
export function CdpSignOutBridge() {
  const { signOut } = useSignOut()
  const { registerSignOut } = useSession()
  useEffect(() => registerSignOut(signOut), [registerSignOut, signOut])
  return null
}

/** Hands CDP's access token, transaction signer and message signer to the wallet provider (lib/wallet/cdp-signer.ts). */
export function CdpSignerBridge({ children }: { children: ReactNode }) {
  const { getAccessToken } = useGetAccessToken()
  const { signSolanaTransaction } = useSignSolanaTransaction()
  const { signSolanaMessage } = useSignSolanaMessage()
  const { isSignedIn } = useIsSignedIn()
  const signer = useMemo<CdpSigner>(
    () => ({
      signedIn: isSignedIn,
      getAccessToken,
      signTransaction: async (owner, transaction) => (await signSolanaTransaction({ solanaAccount: owner, transaction })).signedTransaction,
      signMessage: async (owner, message) => (await signSolanaMessage({ solanaAccount: owner, message })).signature,
    }),
    [isSignedIn, getAccessToken, signSolanaTransaction, signSolanaMessage],
  )
  return <CdpSignerContext.Provider value={signer}>{children}</CdpSignerContext.Provider>
}
