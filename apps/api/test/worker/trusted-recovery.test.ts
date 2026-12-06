import { env } from 'cloudflare:workers'
import { recoveryApprovalMessage } from '@tawi/crypto/wire'
import { expect, test } from 'vitest'
import { b64url, newId } from './helpers'
import { browser, random, sha256, signUp } from './soft-client'

type Phone = Awaited<ReturnType<typeof signUp>>

const people = async (count = 3) => {
  const owner = await signUp()
  const trustees: Phone[] = []
  for (let i = 0; i < count; i += 1) trustees.push(await signUp())
  return { owner, trustees }
}

const configure = async (
  owner: Phone,
  trustees: Phone[],
  options: { threshold?: number; delaySeconds?: number; generation?: number; setId?: string } = {},
) => {
  const setId = options.setId ?? b64url(random(16))
  const response = await owner.phone.call('PUT', '/api/recovery/social', {
    setId,
    generation: options.generation ?? 1,
    threshold: options.threshold ?? 2,
    delaySeconds: options.delaySeconds ?? 0,
    wrappedUmk: b64url(random(72)),
    shares: trustees.map((trustee) => ({
      trusteeId: trustee.accountId,
      sealedShare: b64url(random(120)),
    })),
    proof: { method: 'password', authKey: owner.password.authKey },
  })
  return { setId, response }
}

const accept = (trustee: Phone, owner: Phone, setId: string) =>
  trustee.phone.call('POST', `/api/recovery/shares/${owner.accountId}/accept`, { setId })

const newRequest = async (owner: Phone) => {
  const requestPk = random(32)
  const proof = random(32)
  const response = await browser().call('POST', '/api/recovery/requests', {
    account: { accountId: owner.accountId },
    requestPk: b64url(requestPk),
    proofHash: b64url(await sha256(proof)),
  })
  expect(response.status).toBe(201)
  return { id: response.body.id as string, requestPk, proof }
}

const approvalOf = async (
  trustee: Phone,
  owner: Phone,
  setId: string,
  requestPk: Uint8Array,
  kind: 'trustee' | 'owner' = 'trustee',
) =>
  b64url(
    await (kind === 'owner' ? owner : trustee).identity.sign(
      recoveryApprovalMessage(kind, {
        accountId: owner.accountId,
        signerAccountId: kind === 'owner' ? owner.accountId : trustee.accountId,
        setId,
        requestPublicKey: requestPk,
      }),
    ),
  )

const respond = async (
  trustee: Phone,
  owner: Phone,
  setId: string,
  request: Awaited<ReturnType<typeof newRequest>>,
) =>
  trustee.phone.call('POST', `/api/recovery/requests/${request.id}/responses`, {
    resealedShare: b64url(random(150)),
    approval: await approvalOf(trustee, owner, setId, request.requestPk),
  })

const collect = (request: Awaited<ReturnType<typeof newRequest>>) =>
  browser().call('POST', `/api/recovery/requests/${request.id}/collect`, {
    proof: b64url(request.proof),
  })

/** An owner with three accepted trustees, ready for a request. */
const readySet = async (options: { threshold?: number; delaySeconds?: number } = {}) => {
  const { owner, trustees } = await people()
  const { setId, response } = await configure(owner, trustees, options)
  expect(response.status).toBe(204)
  for (const trustee of trustees) expect((await accept(trustee, owner, setId)).status).toBe(204)
  return { owner, trustees, setId }
}

test('a set needs 3 to 5 other people and a threshold from 2 up to their number', async () => {
  const { owner, trustees } = await people(5)
  const refused = async (shares: Phone[], threshold: number) =>
    (await configure(owner, shares, { threshold, generation: 1 })).response.status
  expect(await refused(trustees.slice(0, 3), 1)).toBe(400)
  expect(await refused(trustees.slice(0, 3), 4)).toBe(400)
  expect(await refused(trustees.slice(0, 2), 2)).toBe(400)
  expect(await refused([...trustees.slice(0, 2), owner], 2)).toBe(400)
  const stranger = { ...trustees[0]!, accountId: newId() }
  expect(await refused([...trustees.slice(0, 2), stranger], 2)).toBe(400)
  expect(await refused(trustees, 3)).toBe(204)
})

test('changing the set needs a fresh proof and a higher generation', async () => {
  const { owner, trustees } = await people()
  const wrong = await owner.phone.call('PUT', '/api/recovery/social', {
    setId: b64url(random(16)),
    generation: 1,
    threshold: 2,
    delaySeconds: 0,
    wrappedUmk: b64url(random(72)),
    shares: trustees.map((t) => ({ trusteeId: t.accountId, sealedShare: b64url(random(80)) })),
    proof: { method: 'password', authKey: b64url(random(32)) },
  })
  expect(wrong.status).toBe(403)
  expect((await configure(owner, trustees, { generation: 1 })).response.status).toBe(204)
  expect((await configure(owner, trustees, { generation: 1 })).response.status).toBe(409)
  expect((await configure(owner, trustees, { generation: 2 })).response.status).toBe(204)
  // Removing the set does not let the generation go back.
  const removed = await owner.phone.call('POST', '/api/recovery/social/remove', {
    proof: { method: 'password', authKey: owner.password.authKey },
  })
  expect(removed.status).toBe(204)
  expect((await owner.phone.call('GET', '/api/recovery/social')).body).toEqual({
    lastGeneration: 2,
    set: null,
  })
  expect((await configure(owner, trustees, { generation: 2 })).response.status).toBe(409)
  expect((await configure(owner, trustees, { generation: 3 })).response.status).toBe(204)
})

test('a trustee sees the share sealed to them, accepts it and can step down', async () => {
  const { owner, trustees } = await people()
  const { setId } = await configure(owner, trustees, { threshold: 2, delaySeconds: 3600 })
  const before = await owner.phone.call('GET', '/api/recovery/social')
  expect(before.body.set.trustees).toHaveLength(3)
  expect(before.body.set.trustees.every((t: { accepted: boolean }) => !t.accepted)).toBe(true)

  const [first, second] = trustees as [Phone, Phone]
  const held = await first.phone.call('GET', '/api/recovery/shares')
  expect(held.body).toHaveLength(1)
  expect(held.body[0]).toMatchObject({
    accountId: owner.accountId,
    setId,
    threshold: 2,
    delaySeconds: 3600,
    accepted: false,
  })
  const other = await first.phone.call('POST', `/api/recovery/shares/${owner.accountId}/accept`, {
    setId: b64url(random(16)),
  })
  expect(other.status).toBe(404)
  expect((await accept(first, owner, setId)).status).toBe(204)
  expect((await first.phone.call('GET', '/api/recovery/shares')).body[0].accepted).toBe(true)
  const mine = await owner.phone.call('GET', '/api/recovery/social')
  expect(mine.body.set.trustees.filter((t: { accepted: boolean }) => t.accepted)).toHaveLength(1)

  expect(
    (await second.phone.call('POST', `/api/recovery/shares/${owner.accountId}/leave`)).status,
  ).toBe(204)
  expect((await second.phone.call('GET', '/api/recovery/shares')).body).toEqual([])
  expect((await owner.phone.call('GET', '/api/recovery/social')).body.set.trustees).toHaveLength(2)
})

test('asking looks the same for an account with no set and for one that does not exist', async () => {
  const { owner } = await people(0)
  const ask = (account: object) =>
    browser().call('POST', '/api/recovery/requests', {
      account,
      requestPk: b64url(random(32)),
      proofHash: b64url(random(32)),
    })
  const known = await ask({ login: owner.login })
  const unknown = await ask({ login: 'nobody-here@example.org' })
  expect(known.status).toBe(201)
  expect(unknown.status).toBe(201)
  expect(Object.keys(known.body).sort()).toEqual(Object.keys(unknown.body).sort())
  // Nothing in the owner's own list: there is no set to recover from.
  expect((await owner.phone.call('GET', '/api/recovery/requests')).body).toEqual([])
  const open = await browser().call('POST', `/api/recovery/requests/${unknown.body.id}/collect`, {
    proof: b64url(random(32)),
  })
  expect(open.status).toBe(404)
})

test('an account takes only three requests a day', async () => {
  const { owner } = await readySet()
  for (let i = 0; i < 3; i += 1) await newRequest(owner)
  const fourth = await browser().call('POST', '/api/recovery/requests', {
    account: { accountId: owner.accountId },
    requestPk: b64url(random(32)),
    proofHash: b64url(random(32)),
  })
  expect(fourth.status).toBe(429)
})

test('two of three trustees open the gate; one is not enough', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  expect(await collect(request)).toMatchObject({
    body: { status: 'waiting', responses: 0, needed: 2 },
  })
  expect((await respond(trustees[0]!, owner, setId, request)).status).toBe(204)
  expect((await collect(request)).body).toMatchObject({ status: 'waiting', responses: 1 })
  expect((await respond(trustees[1]!, owner, setId, request)).status).toBe(204)
  const ready = await collect(request)
  expect(ready.body.status).toBe('ready')
  expect(ready.body.resealedShares).toHaveLength(2)
  expect(ready.body).toMatchObject({ accountId: owner.accountId, setId, generation: 1 })
  expect(ready.body.wrappedUmk).toBeTypeOf('string')
  const wrongProof = await browser().call('POST', `/api/recovery/requests/${request.id}/collect`, {
    proof: b64url(random(32)),
  })
  expect(wrongProof.status).toBe(404)
})

test('a trustee cannot answer twice, answer for another request or sign for someone else', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  const other = await newRequest(owner)
  const [first, second, third] = trustees as [Phone, Phone, Phone]
  const call = (trustee: Phone, approval: string) =>
    trustee.phone.call('POST', `/api/recovery/requests/${request.id}/responses`, {
      resealedShare: b64url(random(150)),
      approval,
    })
  // Signed for another request's key, then by another trustee's key, then not signed at all.
  expect((await call(first, await approvalOf(first, owner, setId, other.requestPk))).status).toBe(
    403,
  )
  expect(
    (await call(first, await approvalOf(second, owner, setId, request.requestPk))).status,
  ).toBe(403)
  expect((await call(first, b64url(random(64)))).status).toBe(403)
  // The owner's approval is not a trustee's.
  expect(
    (await call(first, await approvalOf(first, owner, setId, request.requestPk, 'owner'))).status,
  ).toBe(403)
  expect((await respond(first, owner, setId, request)).status).toBe(204)
  expect((await respond(first, owner, setId, request)).status).toBe(409)
  expect((await collect(request)).body).toMatchObject({ responses: 1 })
  // Someone who was never named, and the owner themselves, are refused.
  expect((await respond(third, owner, setId, request)).status).toBe(204)
  const stranger = await signUp()
  expect((await respond(stranger, owner, setId, request)).status).toBe(403)
  expect((await respond(owner, owner, setId, request).catch(() => ({ status: 404 }))).status).toBe(
    404,
  )
})

test('a trustee who has not accepted does not count', async () => {
  const { owner, trustees } = await people()
  const { setId } = await configure(owner, trustees, { delaySeconds: 0 })
  await accept(trustees[0]!, owner, setId)
  const request = await newRequest(owner)
  expect((await respond(trustees[0]!, owner, setId, request)).status).toBe(204)
  expect((await respond(trustees[1]!, owner, setId, request)).status).toBe(403)
  expect((await collect(request)).body.status).toBe('waiting')
})

test('the wait holds the gate until the owner confirms or it is over', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 24 * 60 * 60 })
  const request = await newRequest(owner)
  await respond(trustees[0]!, owner, setId, request)
  await respond(trustees[1]!, owner, setId, request)
  const waiting = await collect(request)
  expect(waiting.body).toMatchObject({ status: 'waiting', responses: 2, ownerConfirmed: false })
  expect(waiting.body.releaseAfter).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000)

  const confirm = (approval: string) =>
    owner.phone.call('POST', `/api/recovery/requests/${request.id}/confirm`, { approval })
  // A signature from a trustee, or for the wrong key, does not shorten anything.
  expect(
    (await confirm(await approvalOf(trustees[0]!, owner, setId, request.requestPk))).status,
  ).toBe(403)
  expect((await confirm(await approvalOf(owner, owner, setId, random(32), 'owner'))).status).toBe(
    403,
  )
  expect((await collect(request)).body.status).toBe('waiting')
  // Only the owner's own phones can confirm.
  const ownerApproval = await approvalOf(owner, owner, setId, request.requestPk, 'owner')
  expect(
    (
      await trustees[2]!.phone.call('POST', `/api/recovery/requests/${request.id}/confirm`, {
        approval: ownerApproval,
      })
    ).status,
  ).toBe(404)
  expect((await confirm(ownerApproval)).status).toBe(204)
  expect((await collect(request)).body.status).toBe('ready')
})

test('trustees and the owner see open requests; a trustee sees the owner approval', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 3600 })
  const request = await newRequest(owner)
  const asOwner = await owner.phone.call('GET', '/api/recovery/requests')
  expect(asOwner.body).toHaveLength(1)
  expect(asOwner.body[0]).toMatchObject({
    role: 'owner',
    id: request.id,
    needed: 2,
    responses: 0,
    ownerConfirmed: false,
  })
  const asTrustee = await trustees[0]!.phone.call('GET', '/api/recovery/requests')
  expect(asTrustee.body[0]).toMatchObject({
    role: 'trustee',
    id: request.id,
    accountId: owner.accountId,
    answered: false,
    ownerApproval: null,
  })
  await owner.phone.call('POST', `/api/recovery/requests/${request.id}/confirm`, {
    approval: await approvalOf(owner, owner, setId, request.requestPk, 'owner'),
  })
  await respond(trustees[0]!, owner, setId, request)
  const again = await trustees[0]!.phone.call('GET', '/api/recovery/requests')
  expect(again.body[0]).toMatchObject({ answered: true })
  expect(again.body[0].ownerApproval).toBeTypeOf('string')
  // A trustee who has not accepted, and a stranger, see nothing.
  const stranger = await signUp()
  expect((await stranger.phone.call('GET', '/api/recovery/requests')).body).toEqual([])
})

test('any phone of the owner cancels alone, and the gate stays shut', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  await respond(trustees[0]!, owner, setId, request)
  expect((await owner.phone.call('DELETE', `/api/recovery/requests/${request.id}`)).status).toBe(
    204,
  )
  expect((await collect(request)).body).toEqual({ status: 'cancelled' })
  expect((await respond(trustees[1]!, owner, setId, request)).status).toBe(404)
  expect((await owner.phone.call('GET', '/api/recovery/requests')).body).toEqual([])
})

test('one trustee cannot cancel; two can', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 3600 })
  const request = await newRequest(owner)
  const stop = (who: Phone) => who.phone.call('DELETE', `/api/recovery/requests/${request.id}`)
  expect((await stop(trustees[0]!)).status).toBe(204)
  expect((await collect(request)).body.status).toBe('waiting')
  // The same trustee twice still counts once.
  await stop(trustees[0]!)
  expect((await collect(request)).body.status).toBe('waiting')
  const stranger = await signUp()
  expect((await stop(stranger)).status).toBe(404)
  expect((await collect(request)).body.status).toBe('waiting')
  expect((await stop(trustees[1]!)).status).toBe(204)
  expect((await collect(request)).body).toEqual({ status: 'cancelled' })
  expect((await respond(trustees[2]!, owner, setId, request)).status).toBe(404)
})

test('a trustee who steps down or is removed no longer counts', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  await respond(trustees[0]!, owner, setId, request)
  await respond(trustees[1]!, owner, setId, request)
  expect((await collect(request)).body.status).toBe('ready')
  await trustees[1]!.phone.call('POST', `/api/recovery/shares/${owner.accountId}/leave`)
  expect((await collect(request)).body).toMatchObject({ status: 'waiting', responses: 1 })

  // A new set without the first trustee: their old answer is worth nothing.
  const next = await configure(owner, [trustees[1]!, trustees[2]!, await signUp()], {
    generation: 2,
    delaySeconds: 0,
  })
  expect(next.response.status).toBe(204)
  expect((await collect(request)).body).toEqual({ status: 'cancelled' })
  expect((await respond(trustees[0]!, owner, setId, request)).status).toBe(404)
})

test('removing the set ends requests and deletes the shares', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  await respond(trustees[0]!, owner, setId, request)
  const removed = await owner.phone.call('POST', '/api/recovery/social/remove', {
    proof: { method: 'password', authKey: owner.password.authKey },
  })
  expect(removed.status).toBe(204)
  expect((await collect(request)).body).toEqual({ status: 'cancelled' })
  expect((await trustees[0]!.phone.call('GET', '/api/recovery/shares')).body).toEqual([])
  const rows = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM recovery_shares WHERE account_id = ?',
  )
    .bind(owner.accountId)
    .first<{ n: number }>()
  expect(rows?.n).toBe(0)
})

test('a finished recovery proves the new phone for an hour, and only for its own request', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  const next = (proof: unknown, generation = 2) =>
    owner.phone.call('PUT', '/api/recovery/social', {
      setId: b64url(random(16)),
      generation,
      threshold: 2,
      delaySeconds: 0,
      wrappedUmk: b64url(random(72)),
      shares: trustees.map((t) => ({ trusteeId: t.accountId, sealedShare: b64url(random(90)) })),
      proof,
    })
  const proof = { method: 'recovery-request', requestId: request.id, proof: b64url(request.proof) }
  // Before the gate opens, and before anyone collected, the request proves nothing.
  expect((await next(proof)).status).toBe(403)
  await respond(trustees[0]!, owner, setId, request)
  await respond(trustees[1]!, owner, setId, request)
  expect((await next(proof)).status).toBe(403)
  expect((await collect(request)).body.status).toBe('ready')
  const wrong = { ...proof, proof: b64url(random(32)) }
  expect((await next(wrong)).status).toBe(403)
  const another = await newRequest(owner)
  expect((await next({ ...proof, requestId: another.id })).status).toBe(403)
  expect((await next(proof)).status).toBe(204)
  // The request is finished and cannot be collected a second time.
  expect((await collect(request)).body).toEqual({ status: 'completed' })

  // Past the hour the proof is gone.
  const second = await newRequest(owner)
  const set = (await owner.phone.call('GET', '/api/recovery/social')).body.set
  for (const trustee of trustees.slice(0, 2)) {
    await accept(trustee, owner, set.setId)
    await respond(trustee, owner, set.setId, second)
  }
  expect((await collect(second)).body.status).toBe('ready')
  await env.DB.prepare('UPDATE recovery_requests SET collected_at = ? WHERE id = ?')
    .bind(Date.now() - 2 * 60 * 60 * 1000, second.id)
    .run()
  const late = { method: 'recovery-request', requestId: second.id, proof: b64url(second.proof) }
  expect((await next(late, 3)).status).toBe(403)
})

test('requests wait a week at most', async () => {
  const { owner, trustees, setId } = await readySet({ delaySeconds: 0 })
  const request = await newRequest(owner)
  await env.DB.prepare('UPDATE recovery_requests SET created_at = ? WHERE id = ?')
    .bind(Date.now() - 8 * 24 * 60 * 60 * 1000, request.id)
    .run()
  expect((await collect(request)).body).toEqual({ status: 'expired' })
  expect((await respond(trustees[0]!, owner, setId, request)).status).toBe(404)
  expect((await owner.phone.call('GET', '/api/recovery/requests')).body).toEqual([])
})

// --- the link that asks someone to help -----------------------------------------------------

const helperInvite = async (owner: Phone, expiresIn = 60 * 60 * 1000) => {
  const id = newId()
  const proof = random(32)
  const response = await owner.phone.call('POST', '/api/helper-invites', {
    id,
    proofHash: b64url(await sha256(proof)),
    sealedNote: b64url(random(200)),
    expiresAt: Date.now() + expiresIn,
  })
  return { id, proof, response }
}

test('a helper link opens with its secret, binds once and shows up for the owner', async () => {
  const owner = await signUp()
  const helper = await signUp()
  const late = await signUp()
  const { id, proof, response } = await helperInvite(owner)
  expect(response.status).toBe(201)

  const open = (who: Phone, secret: Uint8Array) =>
    who.phone.call('POST', `/api/helper-invites/${id}/open`, { proof: b64url(secret) })
  expect((await open(helper, random(32))).status).toBe(404)
  const opened = await open(helper, proof)
  expect(opened.status).toBe(200)
  expect(opened.body.sealedNote).toBeTypeOf('string')
  // The owner cannot open their own link.
  expect((await open(owner, proof)).status).toBe(404)

  const redeem = (who: Phone) =>
    who.phone.call('POST', `/api/helper-invites/${id}/redeem`, {
      proof: b64url(proof),
      bindingMac: b64url(random(32)),
    })
  expect((await redeem(helper)).status).toBe(204)
  expect((await redeem(helper)).status).toBe(204)
  // A second person cannot take the same link.
  expect((await redeem(late)).status).toBe(404)
  expect((await open(late, proof)).status).toBe(404)

  const listed = await owner.phone.call('GET', '/api/helper-invites')
  expect(listed.body).toHaveLength(1)
  expect(listed.body[0].redeemed).toMatchObject({ accountId: helper.accountId })
  expect(listed.body[0].redeemed.signPk).toBeTypeOf('string')
  expect((await helper.phone.call('GET', '/api/helper-invites')).body).toEqual([])

  expect((await owner.phone.call('DELETE', `/api/helper-invites/${id}`)).status).toBe(204)
  expect((await owner.phone.call('GET', '/api/helper-invites')).body).toEqual([])
  expect((await open(helper, proof)).status).toBe(404)
})

test('guessing a helper link secret stops after ten tries', async () => {
  const owner = await signUp()
  const guesser = await signUp()
  const { id, proof } = await helperInvite(owner)
  const open = (secret: Uint8Array) =>
    guesser.phone.call('POST', `/api/helper-invites/${id}/open`, { proof: b64url(secret) })
  for (let i = 0; i < 10; i += 1) expect((await open(random(32))).status).toBe(404)
  expect((await open(proof)).status).toBe(404)
})

test('a helper link lasts at most a week, an id is used once and few stay open', async () => {
  const owner = await signUp()
  expect((await helperInvite(owner, -1000)).response.status).toBe(403)
  expect((await helperInvite(owner, 30 * 24 * 60 * 60 * 1000)).response.status).toBe(403)
  const first = await helperInvite(owner)
  const again = await owner.phone.call('POST', '/api/helper-invites', {
    id: first.id,
    proofHash: b64url(random(32)),
    sealedNote: b64url(random(10)),
    expiresAt: Date.now() + 1000 * 60,
  })
  expect(again.status).toBe(409)
  for (let i = 1; i < 8; i += 1) expect((await helperInvite(owner)).response.status).toBe(201)
  expect((await helperInvite(owner)).response.status).toBe(403)
})
