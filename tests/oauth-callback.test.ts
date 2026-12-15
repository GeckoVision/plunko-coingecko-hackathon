import { describe, expect, it } from 'vitest'

import { claimOAuthCode, parseOAuthCallback } from '../shared/oauth-callback'

// The exact link CDP sent the Seeker on 11 Dec 2026 (three slashes), as expo-router hands it over.
const SEEKER = {
  code: '60e9181d-2829-4eae-a7ec-1e16b2eadebd',
  flow_id: '97bcb9d5-e997-4ae5-9319-ef8b3b5e1d64',
  provider_type: 'google',
}

describe('parseOAuthCallback', () => {
  it('reads the code, flow and provider CDP sends back', () => {
    expect(parseOAuthCallback(SEEKER)).toEqual({
      kind: 'code',
      code: SEEKER.code,
      flowId: SEEKER.flow_id,
      provider: 'google',
    })
  })

  it('takes the first value when a param repeats', () => {
    expect(parseOAuthCallback({ ...SEEKER, code: [SEEKER.code, 'other-value-1'] })).toMatchObject({ code: SEEKER.code })
  })

  it('reports a provider error instead of a code', () => {
    expect(parseOAuthCallback({ error: 'access_denied', error_description: 'User cancelled' })).toEqual({
      kind: 'error',
      reason: 'access_denied User cancelled',
    })
  })

  it('says none when the link carries nothing to finish', () => {
    expect(parseOAuthCallback({})).toEqual({ kind: 'none' })
    expect(parseOAuthCallback({ code: SEEKER.code })).toEqual({ kind: 'none' })
  })

  it('refuses a provider Plunko does not offer', () => {
    expect(parseOAuthCallback({ ...SEEKER, provider_type: 'x' })).toMatchObject({ kind: 'error' })
  })

  it('refuses a code that is not token-shaped, so it is never sent on', () => {
    expect(parseOAuthCallback({ ...SEEKER, code: 'a b<script>' })).toMatchObject({ kind: 'error' })
    expect(parseOAuthCallback({ ...SEEKER, flow_id: 'x'.repeat(600) })).toMatchObject({ kind: 'error' })
  })
})

describe('claimOAuthCode', () => {
  it('lets a code be exchanged once', () => {
    expect(claimOAuthCode('code-claim-test-1')).toBe(true)
    expect(claimOAuthCode('code-claim-test-1')).toBe(false)
  })
})
