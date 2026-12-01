// The tree's Durable Object and the sharing routes, driven as phones drive them: real sessions,
// real sockets and real signatures. Ciphertext is random, since the server never opens it.
import { Writer } from '../../../../packages/crypto/src/codec'
import { Format, writePrefix } from '../../../../packages/crypto/src/formats'
import {
  encodeLogBody,
  logSigningMessage,
  type LogEvent,
} from '../../../../packages/crypto/src/log-wire'
import {
  CHAIN_START,
  ENVELOPE_KIND_CODES,
  GENESIS_PREV_HASH,
  envelopeDigest,
  envelopeSigningMessage,
  logEntryHash,
  parseLogEntry,
  type ChainPosition,
  type Cutoff,
  type EnvelopeKind,
} from '@tawi/crypto/wire'
import {
  decodeServerMessage,
  encodeClientMessage,
  type ClientMessage,
  type ServerMessage,
} from '@tawi/sync/protocol'
import { evictDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { Result } from 'effect'
import { describe, expect, test } from 'vitest'
import { makeApp } from '../../src/app'
import { b64url, newId, url } from './helpers'
import {
  browser,
  certificate,
  concat,
  fromB64url,
  passwordLogin,
  random,
  signingKey,
} from './soft-client'

const app = makeApp(env)

const user = async () => {
  const accountId = newId()
  const deviceId = newId()
  const identity = await signingKey()
  const device = await signingKey()
  const boxPk = random(32)
  const cert = await certificate(identity, accountId, deviceId, device.publicKey)
  const phone = browser()
  const created = await phone.call('POST', '/api/accounts', {
    id: accountId,
    signPk: b64url(identity.publicKey),
    boxPk: b64url(boxPk),
    keyBundle: b64url(random(120)),
    device: { id: deviceId, signPk: b64url(device.publicKey), certificate: b64url(cert) },
    password: passwordLogin(`${accountId}@example.org`),
  })
  expect(created.status).toBe(201)
  return {
    accountId,
    deviceId,
    identity,
    device,
    boxPk,
    cert,
    phone,
    chains: new Map<EnvelopeKind, ChainPosition>(),
  }
}
type User = Awaited<ReturnType<typeof user>>

// --- The membership log ------------------------------------------------------------------------

const commitments = {
  commitment: new Uint8Array(32).fill(1),
  detailsCommitment: new Uint8Array(32).fill(2),
}

const subject = (who: User) => ({
  accountId: who.accountId,
  signPublicKey: who.identity.publicKey,
  boxPublicKey: who.boxPk,
})

const wraps = (who: User, details = true) =>
  (details ? ['main', 'details'] : ['main']).map((scope) => ({
    recipientKind: 'account',
    recipientId: who.accountId,
    scope,
    wrappedKey: b64url(random(80)),
  }))

const newTree = async (owner: User) => {
  const treeId = newId()
  const entries: Uint8Array[] = []
  const entry = async (signer: User, event: LogEvent): Promise<Uint8Array> => {
    const last = entries.at(-1)
    const body = encodeLogBody({
      treeId,
      seq: entries.length,
      prevHash: last ? await logEntryHash(last) : GENESIS_PREV_HASH,
      at: Date.now(),
      certificate: signer.cert,
      event,
    })
    return concat(body, await signer.device.sign(logSigningMessage(body)))
  }
  const genesis = await entry(owner, { type: 'tree-created', ...subject(owner), ...commitments })
  const created = await owner.phone.call('POST', '/api/trees', {
    id: treeId,
    keyWraps: wraps(owner),
    logEntry: b64url(genesis),
  })
  expect(created.status).toBe(201)
  entries.push(genesis)
  return { treeId, entries, entry }
}
type Tree = Awaited<ReturnType<typeof newTree>>

// --- Invites -----------------------------------------------------------------------------------

const invite = async (
  owner: User,
  tree: Tree,
  role: string,
  expiresAt = Date.now() + 86_400_000,
) => {
  const id = newId()
  const proof = random(32)
  const proofHash = new Uint8Array(await crypto.subtle.digest('SHA-256', proof))
  const response = await owner.phone.call('POST', '/api/invites', {
    id,
    targetKind: 'tree',
    targetId: tree.treeId,
    role,
    proofHash: b64url(proofHash),
    sealedPayload: b64url(random(200)),
    mode: 'join',
    expiresAt,
  })
  return { id, proof: b64url(proof), status: response.status }
}

const redeem = (who: User, made: { id: string; proof: string }) =>
  who.phone.call('POST', `/api/invites/${made.id}/redemptions`, {
    proof: made.proof,
    bindingMac: b64url(random(32)),
  })

const approval = async (
  owner: User,
  tree: Tree,
  who: User,
  role: 'owner' | 'editor' | 'viewer',
) => {
  const details = role !== 'viewer'
  const logEntry = await tree.entry(owner, {
    type: 'member-added',
    ...subject(who),
    ...commitments,
    role,
    details,
    epoch: 1,
  })
  return {
    logEntry,
    body: { decision: 'approved', logEntry: b64url(logEntry), keyWraps: wraps(who, details) },
  }
}

const join = async (owner: User, tree: Tree, who: User, role: 'owner' | 'editor' | 'viewer') => {
  const made = await invite(owner, tree, role)
  expect(made.status).toBe(201)
  expect((await redeem(who, made)).body).toEqual({ status: 'pending' })
  const { logEntry, body } = await approval(owner, tree, who, role)
  const decided = await owner.phone.call(
    'POST',
    `/api/invites/${made.id}/redemptions/${who.accountId}`,
    body,
  )
  expect(decided.status).toBe(204)
  tree.entries.push(logEntry)
  return made
}

/** An owner, a second owner, and an editor and a viewer without details access. */
const family = async () => {
  const owner = await user()
  const tree = await newTree(owner)
  const second = await user()
  await join(owner, tree, second, 'owner')
  const editor = await user()
  await join(owner, tree, editor, 'editor')
  const viewer = await user()
  await join(owner, tree, viewer, 'viewer')
  return { owner, second, editor, viewer, tree }
}

// --- Sockets and envelopes ----------------------------------------------------------------------

const upgrade = (who: User, treeId: string, origin = 'https://app.test') =>
  app.fetch(
    new Request(url(`/sync/${treeId}`), {
      headers: {
        Upgrade: 'websocket',
        Origin: origin,
        Host: 'app.test',
        Cookie: [...who.phone.jar].map(([name, value]) => `${name}=${value}`).join('; '),
      },
    }),
  )

const connect = async (who: User, treeId: string, lastSeq = 0) => {
  const response = await upgrade(who, treeId)
  expect(response.status).toBe(101)
  const socket = response.webSocket!
  const queue: ServerMessage[] = []
  const waiting: ((message: ServerMessage) => void)[] = []
  let closedWith: ((code: number) => void) | undefined
  const closed = new Promise<number>((resolve) => (closedWith = resolve))
  socket.addEventListener('message', (event) => {
    const decoded = decodeServerMessage(new Uint8Array(event.data as ArrayBuffer))
    if (Result.isFailure(decoded)) throw new Error(`bad frame: ${decoded.failure.code}`)
    const next = waiting.shift()
    if (next) next(decoded.success)
    else queue.push(decoded.success)
  })
  socket.addEventListener('close', (event) => closedWith!(event.code))
  socket.binaryType = 'arraybuffer'
  socket.accept()
  const send = (message: ClientMessage) => socket.send(encodeClientMessage(message))
  const next = () =>
    queue.length > 0
      ? Promise.resolve(queue.shift()!)
      : new Promise<ServerMessage>((r) => waiting.push(r))
  /** The next message of one type, skipping the others. */
  const until = async <T extends ServerMessage['type']>(type: T) => {
    for (;;) {
      const message = await next()
      if (message.type === type) return message as Extract<ServerMessage, { type: T }>
    }
  }
  const hello = async () => {
    send({ type: 'hello', lastSeq, logSeq: -1 })
    const got: ServerMessage[] = []
    do got.push(await next())
    while (got.at(-1)!.type !== 'caught-up')
    return got
  }
  const backlog = await hello()
  return { send, next, until, closed, backlog, socket }
}

const envelope = async (
  who: User,
  treeId: string,
  kind: EnvelopeKind = 'update',
  epoch = 1,
  after?: ChainPosition,
) => {
  const last = after ?? who.chains.get(kind) ?? CHAIN_START
  const writer = writePrefix(new Writer(), Format.envelope)
    .u8(ENVELOPE_KIND_CODES[kind])
    .u8(0)
    .id(treeId, 'streamId')
    .id(who.deviceId, 'deviceId')
    .u32(epoch)
    .u64(last.counter + 1)
    .fixed(last.hash, 32)
    .fixed(random(24), 24)
    .raw(random(48))
  const unsigned = concat(writer.finish(), new Uint8Array(64))
  const bytes = concat(
    unsigned.slice(0, -64),
    await who.device.sign(envelopeSigningMessage(unsigned)),
  )
  const hash = await envelopeDigest(bytes)
  return { bytes, hash, position: { counter: last.counter + 1, hash } }
}

type Link = Awaited<ReturnType<typeof connect>>

/** Pushes and returns the answer; the chain moves on only when it is accepted. */
const push = async (
  link: Link,
  who: User,
  treeId: string,
  kind: EnvelopeKind = 'update',
  epoch = 1,
) => {
  const sent = await envelope(who, treeId, kind, epoch)
  link.send({ type: 'push', envelope: sent.bytes })
  for (;;) {
    const message = await link.next()
    if (message.type === 'ack' || message.type === 'rejected') {
      expect(message.hash).toEqual(sent.hash)
      if (message.type === 'ack') who.chains.set(kind, sent.position)
      return { ...sent, answer: message }
    }
  }
}

const seqs = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'envelopes' ? m.items.map((i) => i.seq) : []))

describe('TreeSync', () => {
  test('stores, acks, echoes to the sender, relays and catches a phone up', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const first = await connect(owner, tree.treeId)
    expect(first.backlog.map((m) => m.type)).toEqual(['log', 'caught-up'])
    const sent = await push(first, owner, tree.treeId)
    expect(sent.answer).toMatchObject({ type: 'ack', seq: 1 })
    expect((await first.until('envelopes')).items).toEqual([{ seq: 1, envelope: sent.bytes }])
    await push(first, owner, tree.treeId)
    const again = await connect(owner, tree.treeId, 1)
    expect(seqs(again.backlog)).toEqual([2])
    // Live envelopes follow the backlog.
    await push(first, owner, tree.treeId)
    expect((await again.until('envelopes')).items[0]!.seq).toBe(3)
  })

  test('rejects a broken chain with the stream heads, and closes on a bad signature', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const link = await connect(owner, tree.treeId)
    const accepted = await push(link, owner, tree.treeId)
    owner.chains.delete('update')
    const { answer } = await push(link, owner, tree.treeId)
    expect(answer).toMatchObject({ type: 'rejected', reason: 'counter' })
    expect((answer as { heads: unknown }).heads).toEqual([
      { kind: 'update', counter: 1, hash: accepted.hash },
    ])
    const forged = await envelope(owner, tree.treeId, 'update', 1, accepted.position)
    forged.bytes[forged.bytes.length - 1]! ^= 1
    link.send({ type: 'push', envelope: forged.bytes })
    expect(await link.closed).toBe(1008)
  })

  test('the upgrade needs this origin and membership', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    expect((await upgrade(owner, tree.treeId, 'https://evil.test')).status).toBe(401)
    expect((await upgrade(await user(), tree.treeId)).status).toBe(404)
  })

  test('sends details envelopes only to members with details access', async () => {
    const { owner, viewer, editor, tree } = await family()
    const own = await connect(owner, tree.treeId)
    const watching = await connect(viewer, tree.treeId)
    const editing = await connect(editor, tree.treeId)
    await push(own, owner, tree.treeId, 'details-update')
    await push(own, owner, tree.treeId, 'update')
    expect((await watching.until('envelopes')).items[0]!.seq).toBe(2)
    expect((await editing.until('envelopes')).items[0]!.seq).toBe(1)
    expect(seqs((await connect(viewer, tree.treeId)).backlog)).toEqual([2])
    expect((await push(watching, viewer, tree.treeId)).answer).toMatchObject({ reason: 'role' })
  })

  test('tells connected phones of a new member before anything from them', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const link = await connect(owner, tree.treeId)
    const second = await user()
    await join(owner, tree, second, 'owner')
    expect((await link.until('log')).entries).toEqual([tree.entries[1]])
    await connect(second, tree.treeId)
    // Their certificate arrives when they connect.
    const certificates = (await link.until('log')).certificates
    expect(certificates).toContainEqual(second.cert)
  })

  test('keeps its sockets through hibernation', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const link = await connect(owner, tree.treeId)
    await push(link, owner, tree.treeId)
    await evictDurableObject(env.TREE_SYNC.get(env.TREE_SYNC.idFromName(`tree:${tree.treeId}`)))
    expect((await push(link, owner, tree.treeId)).answer).toMatchObject({ type: 'ack', seq: 2 })
  })

  test('a removal holds the member, then rotates, cuts them off and keeps every envelope', async () => {
    const { owner, editor, viewer, tree } = await family()
    const own = await connect(owner, tree.treeId)
    const editing = await connect(editor, tree.treeId)
    const first = await push(own, owner, tree.treeId)
    const theirs = await push(editing, editor, tree.treeId)

    const removal = async () => {
      const removed = await tree.entry(owner, {
        type: 'member-removed',
        accountId: editor.accountId,
      })
      tree.entries.push(removed)
      const cutoffs: Cutoff[] = [
        { devicePublicKey: owner.device.publicKey, kind: 'update', ...first.position },
        { devicePublicKey: editor.device.publicKey, kind: 'update', ...theirs.position },
      ]
      const rotated = await tree.entry(owner, {
        type: 'key-rotated',
        epoch: 2,
        ...commitments,
        cutoffs,
      })
      tree.entries.pop()
      return [removed, rotated]
    }
    const rotate = async (seenSeq: number, entries: Uint8Array[]) => {
      const left = (await owner.phone.call('GET', `/api/trees/${tree.treeId}/members`)).body as {
        accountId: string
        role: string
      }[]
      return owner.phone.call('POST', `/api/trees/${tree.treeId}/epochs`, {
        seenSeq,
        dropped: [],
        logEntries: entries.map(b64url),
        keyWraps: left
          .filter((m) => m.accountId !== editor.accountId)
          .flatMap((m) => wraps({ accountId: m.accountId } as User, m.role !== 'viewer')),
        sealedKeyrings: { main: b64url(random(80)), details: b64url(random(80)) },
      })
    }

    const entries = await removal()
    // The owner has not seen the newest envelope yet.
    expect((await rotate(1, entries)).status).toBe(409)
    // Meanwhile the one being removed cannot move the sequence on.
    expect((await push(editing, editor, tree.treeId)).answer).toMatchObject({ reason: 'held' })
    expect((await rotate(2, entries)).status).toBe(204)
    expect(await editing.closed).toBe(4403)
    expect((await upgrade(editor, tree.treeId)).status).toBe(404)
    expect((await editor.phone.call('GET', `/api/trees/${tree.treeId}`)).status).toBe(404)

    const state = await owner.phone.call('GET', `/api/trees/${tree.treeId}`)
    expect(state.body.currentEpoch).toBe(2)
    const log = await viewer.phone.call('GET', `/api/trees/${tree.treeId}/membership-log?after=3`)
    expect(log.body.map(fromB64url).map((e: Uint8Array) => parseLogEntry(e).event.type)).toEqual([
      'member-removed',
      'key-rotated',
    ])
    expect((await push(own, owner, tree.treeId, 'update', 1)).answer).toMatchObject({
      reason: 'epoch-stale',
    })
    expect((await push(own, owner, tree.treeId, 'update', 2)).answer).toMatchObject({ type: 'ack' })
    expect(seqs((await connect(owner, tree.treeId)).backlog)).toEqual([1, 2, 3])
  })

  test('names the streams a rotation would leave behind', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const second = await user()
    await join(owner, tree, second, 'owner')
    await push(await connect(second, tree.treeId), second, tree.treeId)
    const removed = await tree.entry(owner, { type: 'member-removed', accountId: second.accountId })
    tree.entries.push(removed)
    const rotated = await tree.entry(owner, {
      type: 'key-rotated',
      epoch: 2,
      ...commitments,
      cutoffs: [],
    })
    const response = await owner.phone.call('POST', `/api/trees/${tree.treeId}/epochs`, {
      seenSeq: 1,
      dropped: [],
      logEntries: [b64url(removed), b64url(rotated)],
      keyWraps: wraps(owner),
      sealedKeyrings: { main: b64url(random(80)), details: b64url(random(80)) },
    })
    expect(response.status).toBe(409)
    expect(response.body.streams).toEqual([
      { devicePk: b64url(second.device.publicKey), kind: 'update' },
    ])
  })
})

describe('invites', () => {
  test('only owners invite, and only a second owner until there is one', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    expect((await invite(owner, tree, 'editor')).status).toBe(403)
    expect((await invite(await user(), tree, 'owner')).status).toBe(403)
    await join(owner, tree, await user(), 'owner')
    const editor = await user()
    await join(owner, tree, editor, 'editor')
    expect((await invite(editor, tree, 'viewer')).status).toBe(403)
  })

  test('lasts 7 days at most and stops when it expires', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    expect((await invite(owner, tree, 'owner', Date.now() + 8 * 86_400_000)).status).toBe(403)
    const made = await invite(owner, tree, 'owner')
    const guest = await user()
    await env.DB.prepare('UPDATE invites SET expires_at = ? WHERE id = ?')
      .bind(Date.now() - 1, made.id)
      .run()
    const opened = await guest.phone.call('POST', `/api/invites/${made.id}/open`, {
      proof: made.proof,
    })
    expect(opened.status).toBe(404)
    expect((await redeem(guest, made)).status).toBe(404)
  })

  test('is used once, and asking again returns the answer', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const made = await invite(owner, tree, 'owner')
    const guest = await user()
    const open = () =>
      guest.phone.call('POST', `/api/invites/${made.id}/open`, { proof: made.proof })
    expect((await open()).status).toBe(200)
    expect((await redeem(guest, made)).status).toBe(201)
    expect((await open()).status).toBe(404)
    expect((await redeem(await user(), made)).status).toBe(409)
    const waiting = await owner.phone.call('GET', `/api/invites/${made.id}/redemptions`)
    expect(waiting.body.map((r: { accountId: string }) => r.accountId)).toEqual([guest.accountId])
    const decided = await owner.phone.call(
      'POST',
      `/api/invites/${made.id}/redemptions/${guest.accountId}`,
      { decision: 'declined' },
    )
    expect(decided.status).toBe(204)
    expect((await redeem(guest, made)).body).toEqual({ status: 'declined' })
    expect((await guest.phone.call('GET', '/api/trees')).body).toEqual([])
  })

  test('dies after ten wrong guesses', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const made = await invite(owner, tree, 'owner')
    const guest = await user()
    for (let i = 0; i < 10; i++) {
      const wrong = await guest.phone.call('POST', `/api/invites/${made.id}/open`, {
        proof: b64url(random(32)),
      })
      expect(wrong.status).toBe(404)
    }
    expect((await redeem(guest, made)).status).toBe(404)
  })

  test('only an owner admits, with the invited role', async () => {
    const owner = await user()
    const tree = await newTree(owner)
    const made = await invite(owner, tree, 'owner')
    const guest = await user()
    await redeem(guest, made)
    const path = `/api/invites/${made.id}/redemptions/${guest.accountId}`
    const { body } = await approval(owner, tree, guest, 'editor')
    expect((await guest.phone.call('POST', path, body)).status).toBe(404)
    expect((await owner.phone.call('POST', path, body)).status).toBe(403)
  })
})
