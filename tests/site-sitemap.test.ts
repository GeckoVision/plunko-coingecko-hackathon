import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const site = join(__dirname, '..', 'site')
const sitemap = readFileSync(join(site, 'sitemap.xml'), 'utf8')
const robots = readFileSync(join(site, 'robots.txt'), 'utf8')
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])

/** The file `cleanUrls` serves for a www.plunko.app path. */
function pageFile(url: string): string {
  const path = new URL(url).pathname.replace(/^\/+|\/+$/g, '')
  return join(site, path, 'index.html')
}

describe("the landing site's sitemap", () => {
  it('lists every public page once, on www.plunko.app', () => {
    expect(locs).toEqual([
      'https://www.plunko.app/',
      'https://www.plunko.app/en',
      'https://www.plunko.app/es',
      'https://www.plunko.app/privacy',
      'https://www.plunko.app/terms',
    ])
  })

  it('lists only pages that exist and that state the same canonical address', () => {
    for (const loc of locs) {
      expect(existsSync(pageFile(loc)), loc).toBe(true)
      const canonical = /<link rel="canonical" href="([^"]+)"/.exec(readFileSync(pageFile(loc), 'utf8'))?.[1]
      if (canonical) expect(canonical).toBe(loc)
    }
  })

  it('leaves out pages marked noindex', () => {
    for (const loc of locs)
      expect(readFileSync(pageFile(loc), 'utf8')).not.toMatch(/<meta name="robots" content="noindex"/)
  })

  // No Disallow: a crawler that cannot fetch a page never reads its noindex tag.
  it('is named in robots.txt, which blocks nothing', () => {
    expect(robots).toContain('Sitemap: https://www.plunko.app/sitemap.xml')
    expect(robots).not.toContain('Disallow')
  })
})
