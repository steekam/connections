import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, inject, test } from 'vitest'

const out = inject('built')
const origin = 'https://tawi.steekam.me'
const read = (file: string) => readFileSync(join(out, file), 'utf8')

const files = readdirSync(out, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(out.length))
const pages = files.filter((file) => file.endsWith('/index.html'))

const urlOf = (page: string) => origin + page.replace(/index\.html$/, '')
const meta = (html: string, name: string) =>
  new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1]
const jsonLd = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (match) => JSON.parse(match[1] ?? '') as Record<string, unknown>,
  )

test('every page names its own URL and has a link preview', () => {
  expect(pages.length).toBeGreaterThan(2)
  for (const page of pages) {
    const html = read(page)
    expect(html, page).toContain(`<link rel="canonical" href="${urlOf(page)}">`)
    expect(meta(html, 'og:url'), page).toBe(urlOf(page))
    for (const name of ['og:title', 'og:description', 'twitter:title', 'twitter:description'])
      expect(meta(html, name), `${page} ${name}`).toBeTruthy()
    expect(meta(html, 'og:image'), page).toBe(`${origin}/og.png`)
    expect(meta(html, 'og:image:width'), page).toBe('1200')
    expect(meta(html, 'og:image:height'), page).toBe('630')
    expect(meta(html, 'og:image:alt'), page).toBeTruthy()
    expect(meta(html, 'twitter:card'), page).toBe('summary_large_image')
    expect(meta(html, 'description')?.length, page).toBeLessThanOrEqual(160)
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]
    expect(title, page).toMatch(/family tree/i)
    expect(title?.length, page).toBeLessThanOrEqual(60)
  }
})

test('the landing page says it is a free web app', () => {
  expect(jsonLd(read('index.html'))).toContainEqual(
    expect.objectContaining({
      '@type': 'SoftwareApplication',
      operatingSystem: 'Web',
      offers: expect.objectContaining({ price: '0' }),
    }),
  )
})

test('the sitemap lists every page, and robots.txt names the sitemap', () => {
  const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  expect(listed.toSorted()).toEqual(pages.map(urlOf).toSorted())
  expect(read('robots.txt')).toContain('Allow: /\n')
  expect(read('robots.txt')).toContain(`Sitemap: ${origin}/sitemap.xml`)
})

test('llms.txt links every guide, and only pages that exist', () => {
  const linked = [...read('llms.txt').matchAll(/\((https:\/\/tawi\.steekam\.me[^)]*)\)/g)].map(
    (m) => m[1],
  )
  expect(linked.toSorted()).toEqual(pages.map(urlOf).toSorted())
})

test('pages stay compressed, hashed files are kept, and other origins may load the preview', () => {
  const blocks = read('_headers')
    .split(/^(?=\/)/m)
    .slice(1)
    .map((block) => {
      const [path = '', ...headers] = block.trim().split('\n')
      return { path, headers: headers.map((line) => line.trim()).filter((line) => line[0] !== '#') }
    })
  expect(read('_headers')).not.toContain('no-transform')
  expect(blocks.find((block) => block.path === '/_astro/*')?.headers).toEqual([
    'Cache-Control: public, max-age=31536000, immutable',
  ])
  expect(blocks.find((block) => block.path === '/og.png')?.headers).toEqual([
    '! Cross-Origin-Resource-Policy',
    'Cross-Origin-Resource-Policy: cross-origin',
  ])
})
