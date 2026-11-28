import { expect, test } from '@playwright/test'

test('the Worker answers /api/health', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
})

test('the Worker serves the placeholder app', async ({ request }) => {
  const res = await request.get('/')
  expect(res.status()).toBe(200)
  expect(await res.text()).toContain('<title>Tawi</title>')
})
