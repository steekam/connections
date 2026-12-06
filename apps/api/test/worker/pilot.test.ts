// What the pilot leaves out cannot be reached (brief 32), and the review 3 request rules.
import { env } from 'cloudflare:workers'
import { describe, expect, test } from 'vitest'
import { appFor, authHeaders, b64url, json, newId, seedAccount, url } from './helpers'

const b = (length: number) => b64url(new Uint8Array(length))

const call = async (path: string, init: RequestInit) => {
  const app = appFor(await seedAccount())
  return (await app.fetch(new Request(url(path), init))).status
}

const send = (method: string, body: unknown): RequestInit => ({ ...json(body), method })

describe('trusted-relative recovery is routed, and answers only what it should', () => {
  const id = newId()
  test.each([
    ['PUT', '/api/recovery/social', 400],
    ['POST', '/api/recovery/social/remove', 400],
    ['GET', '/api/recovery/social', 200],
    ['GET', '/api/recovery/shares', 200],
    ['GET', '/api/recovery/requests', 200],
    ['POST', `/api/recovery/requests/${id}/responses`, 400],
    ['POST', `/api/recovery/requests/${id}/collect`, 400],
    ['DELETE', `/api/recovery/requests/${id}`, 404],
  ])('%s %s answers %d for a signed-in stranger', async (method, path, status) => {
    expect(await call(path, { method, headers: authHeaders })).toBe(status)
  })

  test('the recovery kit still works the way it did', async () => {
    expect(await call('/api/recovery/kit', send('POST', { kitId: b(16), authKey: b(32) }))).toBe(
      401,
    )
  })
})

test('a view link cannot be created', async () => {
  const invite = {
    id: newId(),
    targetKind: 'tree',
    targetId: newId(),
    role: 'viewer',
    proofHash: b(32),
    sealedPayload: b(64),
    expiresAt: Date.now() + 1000,
  }
  expect(await call('/api/invites', send('POST', { ...invite, mode: 'join' }))).toBe(403)
  expect(await call('/api/invites', send('POST', { ...invite, mode: 'view' }))).toBe(400)
})

test('replacing the master key needs a fresh proof and the identity signature', async () => {
  const body = {
    keyBundleVer: 2,
    keyBundle: b(100),
    signPk: b(32),
    boxPk: b(32),
    deviceCertificate: b(160),
    passkeys: [],
  }
  const proof = { method: 'password', authKey: b(32) }
  const identitySignature = b(64)
  const put = (extra: object) =>
    call('/api/accounts/me/master-key', send('PUT', { ...body, ...extra }))
  expect(await put({ proof, identitySignature })).toBe(403)
  expect(await put({})).toBe(400)
  expect(await put({ identitySignature })).toBe(400)
  expect(await put({ proof })).toBe(400)
  expect(await put({ proof: { method: 'password' }, identitySignature })).toBe(400)
  expect(await put({ proof: { method: 'session' }, identitySignature })).toBe(400)
})

test('no two devices can register one signing key', async () => {
  const first = await seedAccount()
  const second = await seedAccount()
  const copy = env.DB.prepare(
    'UPDATE devices SET sign_pk = (SELECT sign_pk FROM devices WHERE id = ?) WHERE id = ?',
  ).bind(first.deviceId, second.deviceId)
  await expect(copy.run()).rejects.toThrow(/UNIQUE/)
})
