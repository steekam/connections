// Crypto review 2: rewriting history after removal (F1), what a snapshot may not do (F2), large
// rotations (F11), building a rotation (F15) and the server's checks on one (F7).
import { maxJsonBodyBytes, maxLogEntryBytes } from '@tawi/api-contract'
import { beforeAll, describe, expect, test } from 'vitest'
import { confirmClosedEnvelopes } from '../src/acceptance'
import { ReplayGuard, chainPositionOf, envelopeHash, sealEnvelope } from '../src/envelope'
import { generateIdentity } from '../src/identity'
import { MAX_CUTOFFS, MAX_LOG_ENTRY_BYTES, parseLogEntry } from '../src/log-wire'
import { type LogHead, logHeadOf } from '../src/membership'
import { checkRotation, prunableUpdates, UPDATE_RETENTION_MS } from '../src/server-rules'
import { init } from '../src/sodium'
import { generateDetailsKey, generateTreeKey, keyringOf, unwrapTreeKey } from '../src/tree-keys'
import { planRotation, type RotationChange } from '../src/tree-rotation'
import { errorCode, verified } from './helpers'
import { AT, type Person, TREE, Tree, code, envelope, family, person, reader } from './tree'

beforeAll(init)

// Njeri writes three updates, then is removed; the owner records where Njeri's stream ended.
async function removedAfterThree() {
  const context = await family()
  const { tree, wanjiru, njeri } = context
  const oldKeys = tree.keys.current
  const oldHead = tree.head!
  const write = (text: string, follows?: Uint8Array) =>
    envelope(tree, njeri, {
      text,
      key: oldKeys,
      logHead: oldHead,
      ...(follows === undefined ? {} : { follows }),
    })
  const first = write('Born 1950')
  const second = write('two', first)
  const third = write('three', second)
  await tree.append(wanjiru, { type: 'member-removed', accountId: njeri.accountId })
  await tree.rotate([{ who: njeri, envelope: third }])
  return { ...context, write, first, second, third }
}

describe('a removed member cannot rewrite what they wrote (F1)', () => {
  test('earlier envelopes wait until the chain reaches the cutoff', async () => {
    const { tree, njeri, first, second, third } = await removedAfterThree()
    const client = await reader(tree)
    expect(client.verdict(first, njeri)).toBe('unconfirmed')
    expect(client.replayGuard.toJSON().streams).toEqual({})
    client.confirmed = confirmClosedEnvelopes(client.view, [third, first, second])
    expect([first, second, third].map((e) => client.verdict(e, njeri))).toEqual([
      'accepted',
      'accepted',
      'accepted',
    ])
  })

  test('a different envelope at the same counter is never applied', async () => {
    const { tree, njeri, write, first, second, third } = await removedAfterThree()
    const forged = write('Born 1920')
    const client = await reader(tree)
    // Even with every real later envelope at hand: they chain to the original, not to this.
    client.confirmed = confirmClosedEnvelopes(client.view, [forged, second, third])
    expect(client.verdict(forged, njeri)).toBe('unconfirmed')
    expect(client.verdict(first, njeri)).toBe('unconfirmed')
  })

  test('a whole rewritten stream does not reach the recorded hash', async () => {
    const { tree, njeri, write } = await removedAfterThree()
    const one = write('other one')
    const two = write('other two', one)
    const three = write('other three', two)
    const client = await reader(tree)
    client.confirmed = confirmClosedEnvelopes(client.view, [one, two, three])
    expect(client.verdict(one, njeri)).toBe('unconfirmed')
    expect(client.verdict(two, njeri)).toBe('unconfirmed')
    expect(client.verdict(three, njeri)).toBe('unauthorised')
  })

  // The author links the cutoff's chain to an envelope that is not the one before it.
  test('only a chain of consecutive counters confirms', async () => {
    const { tree, wanjiru, njeri } = await family()
    const key = tree.keys.current
    const logHead = tree.head!
    const planted = envelope(tree, njeri, { text: 'planted' })
    const last = sealEnvelope(key, njeri.device, {
      kind: 'update',
      deviceId: njeri.deviceId,
      after: { counter: 4, hash: envelopeHash(planted) },
      authorAccountId: njeri.accountId,
      createdAt: AT,
      logHead,
      clientIds: [],
      stateVector: new Uint8Array(),
      body: new Uint8Array(),
    })
    await tree.append(wanjiru, { type: 'member-removed', accountId: njeri.accountId })
    await tree.rotate([{ who: njeri, envelope: last }])
    const client = await reader(tree)
    client.confirmed = confirmClosedEnvelopes(client.view, [planted, last])
    expect(client.verdict(planted, njeri)).toBe('unconfirmed')
  })

  test('the single envelope of the review attack', async () => {
    const { tree, wanjiru, njeri } = await family()
    const key = tree.keys.current
    const logHead = tree.head!
    const real = envelope(tree, njeri, { text: 'Born 1950' })
    await tree.append(wanjiru, { type: 'member-removed', accountId: njeri.accountId })
    await tree.rotate([{ who: njeri, envelope: real }])
    const forged = envelope(tree, njeri, { text: 'Born 1920', key, logHead })
    const client = await reader(tree)
    expect(client.verdict(forged, njeri)).toBe('unauthorised')
    expect(client.verdict(real, njeri)).toBe('accepted')
  })

  test('a reader who was shown the other history before the rotation is told', async () => {
    const { tree, wanjiru, njeri } = await family()
    const real = envelope(tree, njeri, { text: 'real' })
    const other = envelope(tree, njeri, { text: 'other' })
    const early = await reader(tree)
    expect(early.verdict(other, njeri)).toBe('accepted')
    await tree.append(wanjiru, { type: 'member-removed', accountId: njeri.accountId })
    await tree.rotate([{ who: njeri, envelope: real }])
    expect(early.replayGuard.conflicts(await tree.view())).toEqual([
      { kind: 'update', devicePublicKey: njeri.device.publicKey, epoch: 1 },
    ])
    const honest = await reader(tree)
    honest.verdict(real, njeri)
    expect(honest.replayGuard.conflicts(honest.view)).toEqual([])
  })

  test('a device that stays must carry on from its cutoff', async () => {
    const { tree, njeri } = await family()
    const first = envelope(tree, njeri, { text: 'one' })
    const second = envelope(tree, njeri, { text: 'two', follows: first })
    await tree.rotate([{ who: njeri, envelope: second }])
    const client = await reader(tree)
    // A new-epoch envelope that reuses a closed counter, or follows another second envelope.
    expect(client.verdict(envelope(tree, njeri, { follows: first }), njeri)).toBe('unauthorised')
    const other = envelope(tree, njeri, { text: 'other two', follows: first, key: oldKey(tree) })
    expect(client.verdict(envelope(tree, njeri, { follows: other }), njeri)).toBe('broken-chain')
    // The same holds for a reader who starts from a snapshot and so has no position of its own.
    const late = await reader(tree)
    late.replayGuard.startFromSnapshot('main')
    expect(late.verdict(envelope(tree, njeri, { follows: other }), njeri)).toBe('broken-chain')
    expect(late.verdict(envelope(tree, njeri, { follows: first }), njeri)).toBe('unauthorised')
    expect(late.verdict(envelope(tree, njeri, { follows: second }), njeri)).toBe('accepted')
  })

  test('the log refuses a cutoff that goes back', async () => {
    const { tree, njeri } = await family()
    const first = envelope(tree, njeri)
    const second = envelope(tree, njeri, { follows: first })
    await tree.rotate([{ who: njeri, envelope: second }])
    expect(await code(() => tree.view())).toBe('accepted')
    await tree.rotate([{ who: njeri, envelope: first }])
    expect(await code(() => tree.view())).toBe('bad-log')
  })
})

// The key of the first epoch.
const oldKey = (tree: Tree) => tree.keys.require(1)

describe('a snapshot cannot silence anyone (F2)', () => {
  test('only the update that starts a client id gives it an owner', async () => {
    const { tree, wanjiru, njeri } = await family()
    const client = await reader(tree)
    // This reader started from a snapshot in which Wanjiru had already written under id 7.
    client.replayGuard.startFromSnapshot('main')
    const taken = envelope(tree, njeri, { clientIds: [7], starts: [] })
    expect(client.verdict(taken, njeri)).toBe('accepted')
    expect(client.clientIds.owner('main', 7)).toBeUndefined()
    const hers = envelope(tree, wanjiru, { clientIds: [7], starts: [] })
    expect(client.verdict(hers, wanjiru)).toBe('accepted')
    // An id started in plain sight is still protected.
    const mine = envelope(tree, wanjiru, { follows: hers, clientIds: [8] })
    expect(client.verdict(mine, wanjiru)).toBe('accepted')
    const stolen = envelope(tree, njeri, { follows: taken, clientIds: [8], starts: [] })
    expect(client.verdict(stolen, njeri)).toBe('unauthorised')
  })

  test('updates may be deleted only behind an owner snapshot, never the newest of a stream', () => {
    const now = 100 * UPDATE_RETENTION_MS
    const old = now - UPDATE_RETENTION_MS
    const rows = [
      { seq: 1, kind: 'update', device: 'w', counter: 1 },
      { seq: 2, kind: 'update', device: 'w', counter: 2 },
      { seq: 3, kind: 'update', device: 'n', counter: 1 },
      { seq: 4, kind: 'inbox', device: 'w', counter: 1 },
      { seq: 5, kind: 'details-update', device: 'w', counter: 1 },
      { seq: 6, kind: 'details-update', device: 'w', counter: 2 },
      { seq: 7, kind: 'inbox', device: 'w', counter: 2 },
      { seq: 8, kind: 'update', device: 'w', counter: 3 },
    ] as const
    const snapshot = { kind: 'snapshot', coversSeq: 8, receivedAt: old, byOwner: true } as const
    expect(prunableUpdates(rows, [], now)).toEqual([])
    expect(prunableUpdates(rows, [{ ...snapshot, byOwner: false }], now)).toEqual([])
    expect(prunableUpdates(rows, [{ ...snapshot, receivedAt: old + 1 }], now)).toEqual([])
    // Wanjiru's third and Njeri's first are the newest of their streams.
    expect(prunableUpdates(rows, [snapshot], now)).toEqual([1, 2])
    expect(prunableUpdates(rows, [{ ...snapshot, coversSeq: 1 }], now)).toEqual([1])
    expect(prunableUpdates(rows, [{ ...snapshot, kind: 'details-snapshot' }], now)).toEqual([5])
  })
})

describe('a large rotation fits (F11)', () => {
  const base64 = (data: Uint8Array) => Buffer.from(data).toString('base64url')

  const cutoffs = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      const devicePublicKey = new Uint8Array(32)
      new DataView(devicePublicKey.buffer).setUint32(0, i + 1)
      return {
        devicePublicKey,
        kind: 'details-update' as const,
        counter: Number.MAX_SAFE_INTEGER,
        hash: new Uint8Array(32).fill(1),
      }
    })

  test('an entry with the most cutoffs is within the contract, and so is its request', async () => {
    expect(maxLogEntryBytes).toBe(MAX_LOG_ENTRY_BYTES)
    // The longest ids there are.
    const owner = person('o'.repeat(64), 'd'.repeat(64))
    const tree = await Tree.create(owner)
    const entry = tree.entry(owner, {
      type: 'key-rotated',
      treeKey: generateTreeKey(TREE, 2),
      detailsKey: generateDetailsKey(TREE, 2),
      cutoffs: cutoffs(MAX_CUTOFFS),
    })
    expect(entry.length).toBeLessThanOrEqual(MAX_LOG_ENTRY_BYTES)
    expect(errorCode(() => parseLogEntry(new Uint8Array(MAX_LOG_ENTRY_BYTES + 1)))).toBe(
      'malformed',
    )
    expect((await tree.view([...tree.entries, entry])).cutoffs()).toHaveLength(MAX_CUTOFFS)
    // With the wraps of 500 members and two long keyrings.
    const wrap = {
      recipientKind: 'account',
      recipientId: '0'.repeat(26),
      scope: 'details',
      wrappedKey: base64(new Uint8Array(160)),
    }
    const body = {
      seenSeq: 1_000_000,
      logEntries: [base64(entry)],
      keyWraps: Array.from({ length: 1000 }, () => wrap),
      sealedKeyrings: {
        main: base64(new Uint8Array(16 * 1024)),
        details: base64(new Uint8Array(16 * 1024)),
      },
    }
    expect(JSON.stringify(body).length).toBeLessThan(maxJsonBodyBytes)
    expect(
      errorCode(() =>
        tree.entry(owner, {
          type: 'key-rotated',
          treeKey: generateTreeKey(TREE, 2),
          detailsKey: generateDetailsKey(TREE, 2),
          cutoffs: cutoffs(MAX_CUTOFFS + 1),
        }),
      ),
    ).toBe('invalid-argument')
  })
})

describe('building a rotation (F15)', () => {
  async function owned() {
    const context = await family()
    const { tree, wanjiru } = context
    const view = await tree.view()
    const plan = (changes: RotationChange[], signer: Person = wanjiru, guard = new ReplayGuard()) =>
      planRotation({
        view,
        keys: tree.keys,
        detailsKeys: tree.details,
        changes,
        replayGuard: guard,
        signer: { deviceKey: signer.device, certificate: signer.certificate },
        at: AT,
      })
    const recipients = (planned: Awaited<ReturnType<typeof plan>>, scope: 'main' | 'details') =>
      planned.wraps.filter((wrap) => wrap.scope === scope).map((wrap) => wrap.recipientId)
    return { ...context, view, plan, recipients }
  }

  test('a removed member gets no key, and the log it writes replays', async () => {
    const { tree, njeri, juma, plan, recipients } = await owned()
    const guard = new ReplayGuard()
    const before = await reader(tree, guard)
    const written = envelope(tree, njeri)
    const note = envelope(tree, juma, { kind: 'inbox' })
    before.open(written, njeri)
    before.open(note, juma)
    const planned = await plan(
      [{ type: 'member-removed', accountId: njeri.accountId }],
      undefined,
      guard,
    )
    expect(recipients(planned, 'main')).toEqual(['wanjiru', 'juma'])
    expect(recipients(planned, 'details')).toEqual(['wanjiru'])
    const after = await tree.view([...tree.entries, ...planned.logEntries])
    expect(after.epoch).toBe(planned.epoch)
    expect(after.member('njeri')).toBeUndefined()
    // The cutoffs are what the owner's own guard saw, one per stream.
    expect(after.cutoff(1, njeri.device.publicKey, 'update')!.hash).toEqual(envelopeHash(written))
    expect(after.cutoff(1, juma.device.publicKey, 'inbox')).toMatchObject(chainPositionOf(note))
    expect(planned.cutoffs).toHaveLength(2)
    const wrap = planned.wraps.find((w) => w.recipientId === 'juma' && w.scope === 'main')!
    const unwrapped = unwrapTreeKey(juma.identity, wrap.wrappedKey, {
      treeId: TREE,
      epoch: 2,
      commitment: after.commitment(2, 'main')!,
    })
    expect(unwrapped.epoch).toBe(planned.keys.currentEpoch)
  })

  test('demotions, revoked devices and new identities', async () => {
    const { tree, njeri, juma, plan, recipients } = await owned()
    const demoted = await plan([
      { type: 'role-changed', accountId: njeri.accountId, role: 'editor', details: false },
    ])
    expect(recipients(demoted, 'main')).toEqual(['wanjiru', 'njeri', 'juma'])
    expect(recipients(demoted, 'details')).toEqual(['wanjiru'])

    const revoked = await plan([
      {
        type: 'device-revoked',
        accountId: njeri.accountId,
        deviceId: njeri.deviceId,
        devicePublicKey: njeri.device.publicKey,
      },
    ])
    expect(recipients(revoked, 'details')).toEqual(['wanjiru', 'njeri'])

    const fresh = generateIdentity()
    const replaced = await plan([
      { type: 'identity-changed', identity: verified(fresh, juma.accountId) },
    ])
    const wrap = replaced.wraps.find((w) => w.recipientId === 'juma')!
    const after = await tree.view([...tree.entries, ...replaced.logEntries])
    const expected = { treeId: TREE, epoch: 2, commitment: after.commitment(2, 'main')! }
    expect(unwrapTreeKey(fresh, wrap.wrappedKey, expected).epoch).toBe(2)
    expect(errorCode(() => unwrapTreeKey(juma.identity, wrap.wrappedKey, expected))).toBe(
      'decrypt-failed',
    )
  })

  test('refuses what the log would refuse, and old keys', async () => {
    const { tree, wanjiru, njeri, juma, view, plan } = await owned()
    expect(await code(() => plan([{ type: 'member-removed', accountId: 'wanjiru' }]))).toBe(
      'invalid-argument',
    )
    expect(await code(() => plan([{ type: 'member-removed', accountId: 'nobody' }]))).toBe(
      'invalid-argument',
    )
    expect(
      await code(() =>
        plan([{ type: 'role-changed', accountId: juma.accountId, role: 'editor', details: false }]),
      ),
    ).toBe('invalid-argument')
    expect(await code(() => plan([], njeri))).toBe('unauthorised')
    // The main keyring in the details slot.
    const stale = await code(() =>
      planRotation({
        view,
        keys: tree.keys,
        detailsKeys: tree.keys,
        changes: [],
        replayGuard: new ReplayGuard(),
        signer: { deviceKey: wanjiru.device, certificate: wanjiru.certificate },
        at: AT,
      }),
    )
    expect(stale).toBe('stale')
    const head: LogHead = await logHeadOf(tree.entries.at(-1)!)
    const first = (await plan([])).logEntries[0]!
    expect(parseLogEntry(first).seq).toBe(head.seq + 1)
    const first1 = keyringOf(oldKey(tree))
    await tree.rotate()
    const old = await code(async () =>
      planRotation({
        view: await tree.view(),
        keys: first1,
        detailsKeys: tree.details,
        changes: [],
        replayGuard: new ReplayGuard(),
        signer: { deviceKey: wanjiru.device, certificate: wanjiru.certificate },
        at: AT,
      }),
    )
    expect(old).toBe('stale')
  })
})

describe('the server runs a rotation (F7)', () => {
  const cutoff = {
    devicePublicKey: new Uint8Array(32).fill(9),
    kind: 'update' as const,
    counter: 4,
    hash: new Uint8Array(32).fill(4),
  }
  const stored = {
    lastSeq: 10,
    epoch: 2,
    envelopeAt: (_: Uint8Array, __: string, counter: number) =>
      counter === 4 ? { epoch: 2, hash: new Uint8Array(32).fill(4) } : undefined,
  }
  const check = (seenSeq: number, change: Partial<typeof cutoff> = {}, epoch = 2) =>
    checkRotation(
      { seenSeq, cutoffs: [{ ...cutoff, ...change }], dropped: [] },
      { ...stored, epoch, heads: [cutoff] },
    )

  test('nothing may have arrived since the owner looked', () => {
    expect(check(10)).toBeUndefined()
    expect(check(9)).toBe('unseen-envelopes')
    expect(check(11)).toBe('unseen-envelopes')
  })

  test('a cutoff names a stored envelope of the closing epoch', () => {
    expect(check(10, { counter: 5 })).toBe('unknown-cutoff')
    expect(check(10, { hash: new Uint8Array(32).fill(5) })).toBe('unknown-cutoff')
    expect(check(10, {}, 3)).toBe('unknown-cutoff')
  })
})
