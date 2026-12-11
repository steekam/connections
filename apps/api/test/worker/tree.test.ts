// The tree's Durable Object and the sharing routes, driven as phones drive them: real sessions,
// real sockets and real signatures. Ciphertext is random, since the server never opens it.
import { Writer } from '../../../../packages/crypto/src/codec'
import { Format, writePrefix } from '../../../../packages/crypto/src/formats'
import {
  CHAIN_START,
  ENVELOPE_KIND_CODES,
  envelopeDigest,
  envelopeSigningMessage,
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
import { appFor, authHeaders, b64url, newId, url } from './helpers'
import { concat, fromB64url, random } from './soft-client'
import {
  approval,
  commitments,
  family,
  invite,
  join,
  newTree,
  redeem,
  user,
  wraps,
  type User,
} from './tree-client'

const app = makeApp(env)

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
    const photo = `/api/trees/${tree.treeId}/blobs/${newId()}`
    const uploaded = await appFor(owner).fetch(
      new Request(url(photo), {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Length': '512' },
        body: random(512),
      }),
    )
    expect(uploaded.status).toBe(201)
    const download = async (who: User) => (await appFor(who).fetch(new Request(url(photo)))).status
    expect(await download(editor)).toBe(200)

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
    expect(await download(editor)).toBe(404)
    expect(await download(viewer)).toBe(200)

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

  test('every owner sees who waits on anyone’s link, and nobody else does', async () => {
    const { owner, second, editor, viewer, tree } = await family()
    const made = await invite(owner, tree, 'viewer')
    const guest = await user()
    const signature = b64url(random(64))
    await redeem(guest, made, signature)
    const path = `/api/trees/${tree.treeId}/newcomers`
    const row = {
      inviteId: made.id,
      accountId: guest.accountId,
      signPk: b64url(guest.identity.publicKey),
      boxPk: b64url(guest.boxPk),
      role: 'viewer',
      signature,
    }
    for (const one of [owner, second]) {
      expect((await one.phone.call('GET', path)).body).toEqual([row])
    }
    for (const one of [editor, viewer]) {
      expect((await one.phone.call('GET', path)).status).toBe(403)
    }
    for (const one of [guest, await user()]) {
      expect((await one.phone.call('GET', path)).status).toBe(404)
    }
    // Only this tree's, and only until the link is cancelled.
    const elsewhere = await newTree(second)
    expect(
      (await second.phone.call('GET', `/api/trees/${elsewhere.treeId}/newcomers`)).body,
    ).toEqual([])
    await owner.phone.call('DELETE', `/api/invites/${made.id}`)
    expect((await second.phone.call('GET', path)).body).toEqual([])

    // From an app too old to sign.
    await redeem(await user(), await invite(owner, tree, 'editor'))
    expect((await second.phone.call('GET', path)).body).toMatchObject([
      { role: 'editor', signature: null },
    ])
  })

  test('a late decline does not overwrite an approval', async () => {
    const { owner, second, tree } = await family()
    const made = await invite(owner, tree, 'editor')
    const guest = await user()
    await redeem(guest, made)
    const path = `/api/invites/${made.id}/redemptions/${guest.accountId}`
    const { body } = await approval(second, tree, guest, 'editor')

    // The decline has read that the newcomer waits; its writes are held until the approval is in.
    let holding = () => {}
    const held = new Promise<void>((resolve) => (holding = resolve))
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    const slow = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (target, key) => {
          if (key === 'bind') return (...args: unknown[]) => slow(target.bind(...args))
          if (key === 'run') {
            return async () => {
              holding()
              await released
              return target.run()
            }
          }
          const value = Reflect.get(target, key) as unknown
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    const slowDB = new Proxy(env.DB, {
      get: (target, key) => {
        if (key === 'prepare') return (sql: string) => slow(target.prepare(sql))
        const value = Reflect.get(target, key) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const declining = makeApp({ ...env, DB: slowDB }).fetch(
      new Request(url(path), {
        method: 'POST',
        headers: {
          'x-tawi-request': '1',
          'Content-Type': 'application/json',
          Cookie: [...owner.phone.jar].map(([name, value]) => `${name}=${value}`).join('; '),
        },
        body: JSON.stringify({ decision: 'declined' }),
      }),
    )
    await held
    expect((await second.phone.call('POST', path, body)).status).toBe(204)
    release()
    expect((await declining).status).toBe(409)
    expect((await redeem(guest, made)).body).toEqual({ status: 'approved' })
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
