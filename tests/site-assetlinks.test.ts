import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { APP_IDENTITY_DEFAULT_URI } from '../lib/wallet/types'

// A wallet verifies a native Android app against the Digital Asset Links file of the site the app
// names as its identity (Mobile Wallet Adapter spec, "Dapp identity verification"). Without the
// file the wallet cannot tell Plunko from an app that copies its name.
const file = join(__dirname, '..', 'site', '.well-known', 'assetlinks.json')
const links = JSON.parse(readFileSync(file, 'utf8')) as {
  relation: string[]
  target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] }
}[]

describe("the landing site's Digital Asset Links", () => {
  it('is served by the site the app names as its wallet identity', () => {
    expect(APP_IDENTITY_DEFAULT_URI).toBe('https://www.plunko.app')
  })

  it("names the app's package, the one in app.config.ts", () => {
    const config = readFileSync(join(__dirname, '..', 'app.config.ts'), 'utf8')
    expect(links).toHaveLength(1)
    expect(links[0].target.namespace).toBe('android_app')
    expect(config).toContain(`const BUNDLE_ID = "${links[0].target.package_name}"`)
  })

  it('lists a SHA-256 signing fingerprint in the format Android reads', () => {
    expect(links[0].relation).toContain('delegate_permission/common.handle_all_urls')
    expect(links[0].target.sha256_cert_fingerprints.length).toBeGreaterThan(0)
    for (const print of links[0].target.sha256_cert_fingerprints) expect(print).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
  })
})
