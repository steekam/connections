import { masterKeyRotationMessage, signingMessage } from '@tawi/crypto/wire'
import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { b64url, newId } from './helpers'
import {
  browser,
  certificate,
  fromB64url,
  newAccount,
  newDevice,
  passkey,
  passwordLogin,
  random,
  sha256,
  signingKey,
  signUp,
} from './soft-client'

const challenge = async (phone: ReturnType<typeof browser>) =>
  (await phone.call('POST', '/api/sessions/passkey/options')).body.challenge as string

test('sign up with a password: an HttpOnly cookie, and no secret stored as sent', async () => {
  const account = await newAccount()
  const phone = browser()
  const password = passwordLogin('Mama@Example.org ')
  const created = await phone.call('POST', '/api/accounts', {
    ...account.create,
    password,
    email: 'mama@example.org',
  })
  expect(created.status).toBe(201)
  expect(created.body).not.toHaveProperty('token')
  expect(created.cookies[0]).toMatch(/^__Host-tawi_session=[0-9a-f]{64};/)
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
    expect(created.cookies[0]).toContain(flag)
  }
  const me = await phone.call('GET', '/api/accounts/me')
  expect(me.body).toMatchObject({ id: account.accountId, hasRecoveryKit: false })

  const row = await env.DB.prepare(
    'SELECT a.login_hash, p.auth_verifier FROM accounts a JOIN password_logins p ON p.account_id = a.id WHERE a.id = ?',
  )
    .bind(account.accountId)
    .first<{ login_hash: ArrayBuffer; auth_verifier: ArrayBuffer }>()
  const authKey = fromB64url(password.authKey)
  expect(new Uint8Array(row!.auth_verifier)).not.toEqual(authKey)
  expect(new Uint8Array(row!.auth_verifier)).not.toEqual(await sha256(authKey))
  expect(new TextDecoder().decode(new Uint8Array(row!.login_hash))).not.toContain('mama')

  // The stored value does not sign in.
  const stolen = await browser().call('POST', '/api/sessions/password', {
    login: 'mama@example.org',
    authKey: b64url(new Uint8Array(row!.auth_verifier)),
  })
  expect(stolen.status).toBe(401)
})

test('state-changing requests need the app header and this origin', async () => {
  const { phone } = await signUp()
  const without = await phone.call('DELETE', '/api/sessions/current', undefined, {
    'x-tawi-request': '',
    Origin: 'https://evil.test',
  })
  expect(without.status).toBe(403)
  expect((await phone.call('DELETE', '/api/sessions/current')).status).toBe(204)
  expect((await phone.call('GET', '/api/accounts/me')).status).toBe(401)
})

test('an account needs a wrap it can be opened with and a certificate it signed', async () => {
  const account = await newAccount()
  expect((await browser().call('POST', '/api/accounts', account.create)).status).toBe(400)
  const other = await newDevice(await signingKey(), account.accountId)
  const forged = await browser().call('POST', '/api/accounts', {
    ...account.create,
    device: other,
    password: passwordLogin('a@b.c'),
  })
  expect(forged.status).toBe(400)
})

test('sign up and sign in with a passkey; challenges and counters are not reused', async () => {
  const account = await newAccount()
  const key = await passkey()
  const phone = browser()
  const created = await phone.call('POST', '/api/accounts', {
    ...account.create,
    passkey: await key.register(await challenge(phone)),
  })
  expect(created.status).toBe(201)

  const other = browser()
  const first = await challenge(other)
  const signedIn = await other.call('POST', '/api/sessions/passkey', await key.assert(first))
  expect(signedIn.status, 'signed in').toBe(201)
  expect(signedIn.body).toMatchObject({ accountId: account.accountId, keyBundleVer: 1 })
  expect(signedIn.body.wrappedUmk).not.toBeNull()
  expect(signedIn.cookies[0]).toContain('__Host-tawi_enrol=')
  // Enrolment is not a session.
  expect((await other.call('GET', '/api/accounts/me')).status).toBe(401)

  const reused = await other.call('POST', '/api/sessions/passkey', await key.assert(first))
  expect(reused.status, 'reused').toBe(401)
  const replayed = await other.call(
    'POST',
    '/api/sessions/passkey',
    await key.assert(await challenge(other), -1),
  )
  expect(replayed.status, 'replayed').toBe(401)
})

test('password sign-in enrols one device, and the same device may sign in again', async () => {
  const { accountId, identity, login, password } = await signUp()
  const phone = browser()
  const params = await phone.call('POST', '/api/sessions/password/params', { login })
  expect(params.body.kdfSalt).toBe(password.kdfSalt)
  const signIn = () =>
    phone.call('POST', '/api/sessions/password', { login, authKey: password.authKey })
  expect((await signIn()).status).toBe(201)

  const device = await newDevice(identity, accountId)
  const enrolCookie = phone.jar.get('__Host-tawi_enrol')!
  expect((await phone.call('POST', '/api/devices/enrol', device)).status).toBe(201)
  phone.jar.set('__Host-tawi_enrol', enrolCookie)
  expect(
    (await phone.call('POST', '/api/devices/enrol', await newDevice(identity, accountId))).status,
  ).toBe(401)
  expect((await phone.call('GET', '/api/devices')).body).toHaveLength(2)

  await signIn()
  expect((await phone.call('POST', '/api/devices/enrol', device)).status).toBe(201)

  // A revoked device is signed out and cannot come back.
  expect((await phone.call('DELETE', `/api/devices/${device.id}`)).status).toBe(204)
  expect((await phone.call('GET', '/api/devices')).status).toBe(401)
  await signIn()
  expect((await phone.call('POST', '/api/devices/enrol', device)).status).toBe(409)
})

test('nobody can register another account’s device or key', async () => {
  const mine = await signUp()
  const theirs = await signUp()
  const phone = browser()
  await phone.call('POST', '/api/sessions/password', {
    login: mine.login,
    authKey: mine.password.authKey,
  })
  const stolenKey = fromB64url(theirs.create.device.signPk)
  const deviceId = newId()
  const response = await phone.call('POST', '/api/devices/enrol', {
    id: deviceId,
    signPk: theirs.create.device.signPk,
    certificate: b64url(await certificate(mine.identity, mine.accountId, deviceId, stolenKey)),
  })
  expect(response.status).toBe(409)
  const certify = await mine.phone.call(
    'POST',
    `/api/devices/${theirs.create.device.id}/certificates`,
    { identityPk: mine.create.signPk, certificate: theirs.create.device.certificate },
  )
  expect(certify.status).toBe(400)
})

test('guessing a password locks the login, whether or not it exists', async () => {
  const { login, password } = await signUp()
  for (const target of [login, 'nobody@example.org']) {
    const statuses: number[] = []
    for (let i = 0; i < 6; i += 1) {
      const response = await browser().call('POST', '/api/sessions/password', {
        login: target,
        authKey: b64url(random(32)),
      })
      statuses.push(response.status)
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429])
  }
  const right = await browser().call('POST', '/api/sessions/password', {
    login,
    authKey: password.authKey,
  })
  expect(right.status).toBe(429)
  const unknown = () =>
    browser().call('POST', '/api/sessions/password/params', { login: 'who@example.org' })
  expect((await unknown()).body).toEqual((await unknown()).body)
})

test('the recovery kit: set once, replaced only with proof, and it signs in', async () => {
  const { phone, password, accountId } = await signUp()
  const kit = () => ({
    kitId: b64url(random(16)),
    authKey: b64url(random(32)),
    wrappedUmk: b64url(random(72)),
  })
  const first = kit()
  expect((await phone.call('PUT', '/api/accounts/me/recovery-kit', first)).status).toBe(204)
  const second = kit()
  expect((await phone.call('PUT', '/api/accounts/me/recovery-kit', second)).status).toBe(403)
  const proof = { method: 'password', authKey: password.authKey }
  expect(
    (await phone.call('PUT', '/api/accounts/me/recovery-kit', { ...second, proof })).status,
  ).toBe(204)

  const open = (k: typeof first) =>
    browser().call('POST', '/api/recovery/kit', { kitId: k.kitId, authKey: k.authKey })
  expect((await open(first)).status).toBe(401)
  const recovered = await open(second)
  expect(recovered.body).toMatchObject({ accountId, wrappedUmk: second.wrappedUmk })
})

test('replacing the master key needs a fresh proof and the identity signature', async () => {
  const { phone, password, accountId, identity, create } = await signUp()
  const next = await signingKey()
  const deviceId = create.device.id
  const login = passwordLogin('unused')
  const rotation = {
    keyBundleVer: 2,
    keyBundle: b64url(random(120)),
    signPk: b64url(next.publicKey),
    boxPk: b64url(random(32)),
    deviceCertificate: b64url(
      await certificate(next, accountId, deviceId, fromB64url(create.device.signPk)),
    ),
    password: {
      kdfSalt: login.kdfSalt,
      kdfOpslimit: 3,
      kdfMemlimit: login.kdfMemlimit,
      authKey: login.authKey,
      wrappedUmk: login.wrappedUmk,
    },
    passkeys: [],
  }
  const signature = async (signer: typeof identity) =>
    b64url(
      await signer.sign(
        masterKeyRotationMessage(accountId, {
          ...rotation,
          keyBundle: fromB64url(rotation.keyBundle),
          signPk: next.publicKey,
          boxPk: fromB64url(rotation.boxPk),
          deviceCertificate: fromB64url(rotation.deviceCertificate),
          password: {
            ...rotation.password,
            kdfSalt: fromB64url(login.kdfSalt),
            authKey: fromB64url(login.authKey),
            wrappedUmk: fromB64url(login.wrappedUmk),
          },
        }),
      ),
    )
  const send = async (authKey: string, signer: typeof identity) =>
    phone.call('PUT', '/api/accounts/me/master-key', {
      ...rotation,
      proof: { method: 'password', authKey },
      identitySignature: await signature(signer),
    })
  // A session alone, with a wrong password or the wrong identity, changes nothing.
  expect((await send(b64url(random(32)), identity)).status).toBe(403)
  expect((await send(password.authKey, next)).status).toBe(403)
  expect((await send(password.authKey, identity)).status).toBe(204)
  expect((await phone.call('GET', '/api/accounts/me')).body).toMatchObject({
    keyBundleVer: 2,
    signPk: rotation.signPk,
  })
  const { results } = await env.DB.prepare(
    'SELECT retired_at FROM account_identities WHERE account_id = ?',
  )
    .bind(accountId)
    .all()
  expect(results).toHaveLength(2)
})

test('pairing: one answer from a signed-in phone, collected once, only with the proof', async () => {
  const { phone, accountId } = await signUp()
  const requestId = b64url(random(16))
  const proof = random(32)
  const newPhone = browser()
  const create = () =>
    newPhone.call('POST', '/api/devices/pairings', {
      requestId,
      proofHash: b64url(new Uint8Array(32)),
    })
  const created = await newPhone.call('POST', '/api/devices/pairings', {
    requestId,
    proofHash: b64url(await sha256(proof)),
  })
  expect(created.status).toBe(204)
  expect((await create()).status).toBe(409)

  const collect = (value: Uint8Array) =>
    newPhone.call('POST', `/api/devices/pairings/${requestId}/collect`, { proof: b64url(value) })
  expect((await collect(proof)).status).toBe(404)
  const sealed = b64url(random(200))
  const answer = (from: ReturnType<typeof browser>) =>
    from.call('POST', `/api/devices/pairings/${requestId}`, { sealed })
  expect((await answer(newPhone)).status).toBe(401)
  expect((await answer(phone)).status).toBe(204)
  expect((await answer(phone)).status).toBe(409)

  expect((await collect(random(32))).status).toBe(404)
  const got = await collect(proof)
  expect(got.body).toMatchObject({ accountId, sealed })
  expect(got.cookies[0]).toContain('__Host-tawi_enrol=')
  expect((await collect(proof)).status).toBe(404)
})

test('a pairing request expires after two minutes', async () => {
  const { phone } = await signUp()
  const requestId = b64url(random(16))
  await browser().call('POST', '/api/devices/pairings', {
    requestId,
    proofHash: b64url(random(32)),
  })
  await env.DB.prepare('UPDATE device_pairings SET expires_at = ? WHERE request_id = ?')
    .bind(Date.now() - 1, requestId)
    .run()
  const response = await phone.call('POST', `/api/devices/pairings/${requestId}`, {
    sealed: b64url(random(200)),
  })
  expect(response.status).toBe(409)
})

test('an enrolled phone signs in again with its device key, once per challenge', async () => {
  const account = await newAccount()
  const key = await signingKey()
  const deviceId = newId()
  const device = {
    id: deviceId,
    signPk: b64url(key.publicKey),
    certificate: b64url(
      await certificate(account.identity, account.accountId, deviceId, key.publicKey),
    ),
  }
  const phone = browser()
  await phone.call('POST', '/api/accounts', {
    ...account.create,
    device,
    password: passwordLogin(`${account.accountId}@x.org`),
  })
  const later = browser()
  const value = await challenge(later)
  const signature = b64url(await key.sign(signingMessage('session', fromB64url(value))))
  const signIn = () =>
    later.call('POST', '/api/sessions/device', { deviceId, challenge: value, signature })
  expect((await signIn()).status).toBe(201)
  expect((await later.call('GET', '/api/accounts/me')).status).toBe(200)
  expect((await signIn()).status).toBe(401)
})

test('trusted-relative recovery is not routed', async () => {
  const response = await browser().call('GET', '/api/recovery/requests')
  expect(response.status).toBe(404)
})
