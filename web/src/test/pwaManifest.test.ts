import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { manifest, NETWORK_ONLY } from '../../pwa-manifest'

describe('PWA manifest', () => {
  it('is installable as a standalone app', () => {
    expect(manifest.name).toBeTruthy()
    expect(manifest.short_name).toBeTruthy()
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBeTruthy()
  })

  it('has the 192 and 512 icons and a maskable one', () => {
    const icons = manifest.icons ?? []
    expect(icons.some((i) => i.sizes === '192x192')).toBe(true)
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true)
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true)
  })

  it('keeps the launcher API out of the navigation fallback', () => {
    expect(NETWORK_ONLY.some((re) => re.test('/api/generate-sentences'))).toBe(true)
    expect(NETWORK_ONLY.some((re) => re.test('/'))).toBe(false)
    expect(NETWORK_ONLY.some((re) => re.test('/assets/index-abc.js'))).toBe(false)
  })
})

describe('Home Screen icon on iOS', () => {
  // Vitest runs from web/; under jsdom import.meta.url is not a file: URL.
  const fromWeb = (path: string) => readFileSync(resolve(process.cwd(), path))

  // iOS ignores the manifest icons (Chrome on iOS always, Safari in places) and
  // reads only apple-touch-icon; without it the Home Screen shows a letter (#322).
  it('links an apple-touch-icon from index.html', () => {
    const html = fromWeb('index.html').toString('utf8')
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon.png"/)
  })

  it('ships a 180x180 apple-touch-icon.png', () => {
    const png = fromWeb('public/apple-touch-icon.png')
    // PNG IHDR: width and height are big-endian at bytes 16 and 20.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180])
  })
})
