import { expect, test } from 'vitest'
import app, { hello } from '../src/index'

test('hello', () => {
  expect(hello()).toBe('hello from @connections/api')
})

test('GET /api/health returns 200', async () => {
  const res = await app.request('/api/health')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
})
