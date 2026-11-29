import { exports } from 'cloudflare:workers'
import { describe, expect, test } from 'vitest'
import { contentSecurityPolicy, securityHeaders } from '../../src/http/security-headers'
import { url } from './helpers'

const paths = ['/api/health', '/api/does-not-exist', '/api/trees', '/sync/not-an-id']

describe.each(paths)('%s', (path) => {
  test('carries every security header and is never cached', async () => {
    const res = await exports.default.fetch(url(path))
    for (const [name, value] of Object.entries(securityHeaders))
      expect(res.headers.get(name)).toBe(value)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})

test('the CSP is strict', () => {
  expect(contentSecurityPolicy).toContain("default-src 'none'")
  expect(contentSecurityPolicy).toContain("script-src 'self' 'wasm-unsafe-eval'")
  expect(contentSecurityPolicy).toContain("frame-ancestors 'none'")
  expect(contentSecurityPolicy).toContain("require-trusted-types-for 'script'")
  expect(contentSecurityPolicy).not.toContain('unsafe-inline')
  expect(contentSecurityPolicy).not.toMatch(/'unsafe-eval'/)
  expect(contentSecurityPolicy).not.toMatch(/https?:\/\//)
})

test('unknown API routes answer with a 404 problem', async () => {
  const res = await exports.default.fetch(url('/api/does-not-exist'))
  expect(res.status).toBe(404)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:not-found', status: 404 })
})
