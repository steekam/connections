import { exports } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { appFor, authHeaders, b64url, json, newId, seedAccount, url } from './helpers'

const validTree = () => ({
  id: newId(),
  keyWrap: {
    recipientKind: 'account',
    recipientId: newId(),
    wrappedKey: b64url(new Uint8Array(48)),
  },
  firstLogEntry: {
    seq: 0,
    prevHash: b64url(new Uint8Array(32)),
    event: b64url(new Uint8Array(64)),
    signerDeviceId: newId(),
    signature: b64url(new Uint8Array(64)),
  },
})

test('the default app rejects every session with a 401 problem', async () => {
  const res = await exports.default.fetch(url('/api/trees'), json(validTree()))
  expect(res.status).toBe(401)
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:unauthorized', status: 401 })
})

test('a valid request reaches the stub and gets 501', async () => {
  const app = appFor(await seedAccount())
  const res = await app.fetch(new Request(url('/api/trees'), json(validTree())))
  expect(res.status).toBe(501)
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:not-implemented' })
})

test('an invalid body is a 400 problem that names paths but never echoes values', async () => {
  const app = appFor(await seedAccount())
  const secret = 'Wanjiru-Kamau-1962'
  const body = { ...validTree(), id: secret, keyWrap: { recipientKind: secret } }
  const res = await app.fetch(new Request(url('/api/trees'), json(body)))
  expect(res.status).toBe(400)
  expect(res.headers.get('Content-Type')).toContain('application/problem+json')
  const text = await res.text()
  expect(text).not.toContain(secret)
  const problem = JSON.parse(text)
  expect(problem.type).toBe('urn:tawi:problem:bad-request')
  expect(problem.errors).toEqual(expect.arrayContaining([{ path: ['payload', 'id'] }]))
})

test('wrong byte lengths are rejected', async () => {
  const app = appFor(await seedAccount())
  const body = {
    ...validTree(),
    firstLogEntry: { ...validTree().firstLogEntry, signature: b64url(new Uint8Array(10)) },
  }
  const res = await app.fetch(new Request(url('/api/trees'), json(body)))
  expect(res.status).toBe(400)
  expect((await res.json<{ errors: unknown }>()).errors).toEqual([
    { path: ['payload', 'firstLogEntry', 'signature'] },
  ])
})

test('a malformed path id is a 400 problem', async () => {
  const app = appFor(await seedAccount())
  const res = await app.fetch(new Request(url('/api/trees/not-an-id'), { headers: authHeaders }))
  expect(res.status).toBe(400)
  expect((await res.json<{ errors: unknown }>()).errors).toEqual([{ path: ['params', 'treeId'] }])
})

test('JSON bodies over 256 KiB are refused', async () => {
  const app = appFor(await seedAccount())
  const big = { ...validTree(), padding: 'x'.repeat(300 * 1024) }
  const res = await app.fetch(new Request(url('/api/trees'), json(big)))
  expect(res.status).toBe(413)
})
