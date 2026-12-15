import { verifyOAuth } from '@coinbase/cdp-core'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'

import { Button, K } from '@/components/kobby/ui'
import { ScreenContainer } from '@/components/screen-container'
import { cdpConfigured } from '@/src/features/core/data-access/app-providers'
import { isSessionValid, useSession } from '@/lib/state/session'
import { useEmbeddedSignIn } from '@/lib/wallet/use-embedded-sign-in'
import { useCopy } from '@/lib/i18n/use-copy'
import { classifyLinkError, peekLinkPending, setLinkResult, takeLinkPending } from '@/lib/wallet/link-sign-in'
import { claimOAuthCode, parseOAuthCallback } from '@/shared/oauth-callback'

/**
 * Finishes a Google or Apple sign-in when CDP's callback opens the app (shared/oauth-callback.ts
 * says why the SDK does not catch it). Exchanges the code once, then the shared wallet step
 * records the session; /login then hands over to onboarding or the Goal tab.
 */
export function OAuthCallbackScreen() {
  if (!cdpConfigured) return <Redirect href="/login" />
  return <Finish />
}

function Finish() {
  const LOGIN_COPY = useCopy().login
  const params = useLocalSearchParams()
  const embedded = useEmbeddedSignIn(LOGIN_COPY)
  const { session } = useSession()
  const [failed, setFailed] = useState<string | null>(null)
  const started = useRef(false)
  const { finish, hasUser } = embedded

  const callback = useMemo(() => parseOAuthCallback(params), [params])
  const refused =
    callback.kind === 'none'
      ? LOGIN_COPY.social.cancelled
      : callback.kind === 'error'
        ? /cancel|denied/i.test(callback.reason)
          ? LOGIN_COPY.social.cancelled
          : LOGIN_COPY.social.failed
        : null

  // "Add Google" on the Me tab left a mark before opening the browser (lib/wallet/link-sign-in.ts).
  // With a CDP user still here, this return is that link: verify the code against the signed-in
  // user (CDP adds the way in), keep the session as it is, and go back to Me with the answer.
  const [linking] = useState(() => hasUser && callback.kind !== 'none' && peekLinkPending() === 'google')

  useEffect(() => {
    if (!linking || started.current) return
    started.current = true
    takeLinkPending()
    if (callback.kind !== 'code') {
      // Google refused or the person said no: the session stays, Me says why.
      setLinkResult({ method: 'google', outcome: callback.kind === 'error' ? classifyLinkError(callback.reason) : 'failed' })
      router.replace('/me')
      return
    }
    if (!claimOAuthCode(callback.code)) {
      router.replace('/me')
      return
    }
    verifyOAuth({ code: callback.code, flowId: callback.flowId, providerType: callback.provider })
      .then(() => setLinkResult({ method: 'google', outcome: 'linked' }))
      .catch((caught: unknown) => setLinkResult({ method: 'google', outcome: classifyLinkError(caught) }))
      .finally(() => router.replace('/me'))
  }, [linking, callback])

  useEffect(() => {
    if (linking || callback.kind !== 'code' || started.current) return
    started.current = true
    // Already signed in (the SDK caught it) or another mount took the code: only wait.
    if (hasUser || !claimOAuthCode(callback.code)) {
      finish(callback.provider)
      return
    }
    verifyOAuth({ code: callback.code, flowId: callback.flowId, providerType: callback.provider })
      .then(() => finish(callback.provider))
      .catch(() => setFailed(LOGIN_COPY.social.failed))
  }, [callback, finish, hasUser, LOGIN_COPY, linking])

  useEffect(() => {
    if (!linking && isSessionValid(session)) router.replace('/login')
  }, [session, linking])

  const message = linking ? null : (refused ?? failed ?? embedded.error)
  return (
    <ScreenContainer>
      <View className="flex-1 items-center justify-center gap-4" style={{ padding: 24 }}>
        {message ? (
          <>
            <Text
              accessibilityLiveRegion="polite"
              className="font-sans text-center text-base"
              style={{ color: K.destructive }}
            >
              {message}
            </Text>
            <Button label={LOGIN_COPY.social.back} variant="secondary" onPress={() => router.replace('/login')} />
          </>
        ) : (
          <>
            <ActivityIndicator />
            <Text className="font-sans text-center text-base text-foreground">{LOGIN_COPY.social.finishing}</Text>
          </>
        )}
      </View>
    </ScreenContainer>
  )
}
