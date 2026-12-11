import { env, exports } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { makeApp } from '../../src/app'
import { inFreshMinute, url } from './helpers'

test('AUTH_LIMIT allows 10 sign-in attempts a minute per client, then answers 429', async () => {
  await inFreshMinute()
  const attempt = () =>
    exports.default.fetch(url('/api/sessions/passkey/options'), {
      method: 'POST',
      headers: { 'x-tawi-request': '1', 'cf-connecting-ip': '192.0.2.10' },
    })
  const statuses: number[] = []
  for (let i = 0; i < 11; i++) statuses.push((await attempt()).status)
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200))
  expect(statuses[10]).toBe(429)
  const last = await attempt()
  expect(await last.json()).toMatchObject({ type: 'urn:tawi:problem:rate-limited' })

  const other = await exports.default.fetch(url('/api/sessions/passkey/options'), {
    method: 'POST',
    headers: { 'x-tawi-request': '1', 'cf-connecting-ip': '192.0.2.11' },
  })
  expect(other.status).toBe(200)
})

test('requests with a bad token are limited before the session check', async () => {
  const refuse: RateLimit = { limit: async () => ({ success: false }) }
  const app = makeApp({ ...env, API_LIMIT: refuse })
  const res = await app.fetch(
    new Request(url('/api/trees'), { headers: { Authorization: 'Bearer guess' } }),
  )
  expect(res.status).toBe(429)
})
