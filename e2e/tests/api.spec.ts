import { expect, test } from 'flashwright/test'

test('the Worker answers /api/health', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
})
