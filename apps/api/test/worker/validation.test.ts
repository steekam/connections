import { exports } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { appFor, authHeaders, b64url, json, newId, seedAccount, url } from './helpers'

const validTree = () => ({
  id: newId(),
  keyWraps: [
    {
      recipientKind: 'account',
      recipientId: newId(),
      scope: 'main',
      wrappedKey: b64url(new Uint8Array(48)),
    },
  ],
  logEntry: b64url(new Uint8Array(300)),
})

test('the default app rejects every session with a 401 problem', async () => {
  const res = await exports.default.fetch(url('/api/trees'), json(validTree()))
  expect(res.status).toBe(401)
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:unauthorized', status: 401 })
})

test('a valid request reaches the stub and gets 501', async () => {
  const app = appFor(await seedAccount())
  const group = {
    id: newId(),
    boxPk: b64url(new Uint8Array(32)),
    sealedProfile: b64url(new Uint8Array(32)),
  }
  const res = await app.fetch(new Request(url('/api/groups'), json(group)))
  expect(res.status).toBe(501)
  expect(await res.json()).toMatchObject({ type: 'urn:tawi:problem:not-implemented' })
})

test('an invalid body is a 400 problem that names paths but never echoes values', async () => {
  const app = appFor(await seedAccount())
  const secret = 'Wanjiru-Kamau-1962'
  const body = { ...validTree(), id: secret, keyWraps: [{ recipientKind: secret }] }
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
  const body = { ...validTree(), logEntry: b64url(new Uint8Array(10)) }
  const res = await app.fetch(new Request(url('/api/trees'), json(body)))
  expect(res.status).toBe(400)
  expect((await res.json<{ errors: unknown }>()).errors).toEqual([
    { path: ['payload', 'logEntry'] },
  ])
})

test('a malformed path id is a 400 problem', async () => {
  const app = appFor(await seedAccount())
  const res = await app.fetch(new Request(url('/api/trees/not-an-id'), { headers: authHeaders }))
  expect(res.status).toBe(400)
  expect((await res.json<{ errors: unknown }>()).errors).toEqual([{ path: ['params', 'treeId'] }])
})

test('JSON bodies over 1 MiB are refused', async () => {
  const app = appFor(await seedAccount())
  const big = { ...validTree(), padding: 'x'.repeat(1100 * 1024) }
  const res = await app.fetch(new Request(url('/api/trees'), json(big)))
  expect(res.status).toBe(413)
})

// Crypto review 2, F11: the largest `key rotated` entry reaches the handler, which finds no tree.
test('a rotation with the longest log entry is not too large', async () => {
  const app = appFor(await seedAccount())
  const body = {
    seenSeq: 0,
    dropped: [],
    // 320 KiB of zeros in base64url.
    logEntries: ['A'.repeat(Math.ceil((320 * 1024 * 4) / 3))],
    keyWraps: [],
    sealedKeyrings: { main: 'AA', details: 'AA' },
  }
  const res = await app.fetch(
    new Request(url('/api/trees/01JDZ8Q9X3M4N5P6R7S8T9V0WX/epochs'), json(body)),
  )
  expect(res.status).toBe(404)
})

// Crypto review 2, F9: signing in sends authKey, never the verifier the server stores.
test('password sign-in takes authKey', async () => {
  const app = appFor(await seedAccount())
  const signIn = async (body: Record<string, string>) =>
    (await app.fetch(new Request(url('/api/sessions/password'), json(body)))).status
  const login = 'wanjiru@example.com'
  const secret = b64url(new Uint8Array(32))
  expect(await signIn({ login, authKey: secret })).toBe(401)
  expect(await signIn({ login, authVerifier: secret })).toBe(400)
  expect(await signIn({ login, authKey: b64url(new Uint8Array(31)) })).toBe(400)
})

// The request id is in the QR code, so collecting a pairing needs more than the id.
test('collecting a device pairing needs the proof', async () => {
  const app = appFor(await seedAccount())
  const collect = async (body: Record<string, string>) =>
    (
      await app.fetch(
        new Request(url(`/api/devices/pairings/${'A'.repeat(22)}/collect`), json(body)),
      )
    ).status
  expect(await collect({})).toBe(400)
  expect(await collect({ proof: b64url(new Uint8Array(32)) })).toBe(404)
})
