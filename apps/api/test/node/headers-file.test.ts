import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { renderHeadersFile } from '../../src/http/security-headers'

const headersFile = resolve(import.meta.dirname, '../../../app/public/_headers')

test('apps/app/public/_headers matches the headers the Worker sets', () => {
  // To update, from apps/api: node --input-type=module -e "const m = await import('./src/http/security-headers.ts'); (await import('node:fs')).writeFileSync('../app/public/_headers', m.renderHeadersFile())"
  expect(readFileSync(headersFile, 'utf8')).toBe(renderHeadersFile())
})

test('only the page is served with no-transform', () => {
  const [page = '', ...others] = renderHeadersFile()
    .split(/^(?=\/)/m)
    .slice(1)
  expect(page).toContain('Cache-Control: public, max-age=0, must-revalidate, no-transform\n')

  const plain = others.map((block) => {
    expect(block).toContain('! Cache-Control\n')
    expect(block).not.toContain('no-transform')
    return block.split('\n')[0] ?? ''
  })
  const publicDir = resolve(headersFile, '..')
  const files = readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '_headers')
    .map((entry) => join(entry.parentPath, entry.name).slice(publicDir.length))
  // And what the build adds.
  files.push('/assets/index.js', '/assets/index.css', '/sw.js', '/manifest.webmanifest')
  for (const file of files)
    expect(
      plain.some((path) =>
        path.endsWith('*') ? file.startsWith(path.slice(0, -1)) : file === path,
      ),
      file,
    ).toBe(true)
})

test('a shared app link has a preview with nothing about a family', () => {
  const html = readFileSync(resolve(headersFile, '../../index.html'), 'utf8')
  const tags = Object.fromEntries(
    [...html.matchAll(/<meta property="(og:[\w:]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  )
  expect(tags).toMatchObject({
    'og:title': 'Tawi',
    'og:description': 'Know your people. A private family tree.',
    'og:image': 'https://tawi.steekam.me/og.png',
    'og:image:width': '1200',
    'og:image:height': '630',
  })
  expect(tags).not.toHaveProperty('og:url')
})
