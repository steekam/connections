import { chainPositionOf, CHAIN_START, sealEnvelope, type EnvelopeKind } from '@tawi/crypto'
import { parseEnvelopeHeader } from '@tawi/crypto/wire'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { warningText } from '../src/engine'
import { createDevice, type Device } from '../src/testing'
import { add, born, join, names, ready, setClan, setUp, sync } from './engine-helpers'

ready()

type World = Awaited<ReturnType<typeof setUp>>

const reasons = (device: Device) => device.replica.quarantine().map((q) => q.reason)
const codes = (device: Device) => device.replica.warnings().map((w) => w.code)

/** An envelope a member's phone could make with its own keys and any content it likes. */
const forge = (
  world: World,
  by: Device,
  body: Uint8Array,
  clientIds: number[],
  { kind = 'update' as EnvelopeKind, after = undefined as Uint8Array | undefined } = {},
): Uint8Array => {
  const { view, keys } = by.membership.current()
  const last =
    after === undefined
      ? by.replica
          .rotationInputs()
          .replayGuard.last(kind, world.family.treeId, by.phone.deviceKey.publicKey)
      : chainPositionOf(after)
  return sealEnvelope(keys.current, by.phone.deviceKey, {
    kind,
    deviceId: by.phone.deviceId,
    after: last.counter === 0 ? CHAIN_START : last,
    authorAccountId: by.who.accountId,
    createdAt: 0,
    logHead: view.head,
    clientIds,
    stateVector: new Uint8Array(),
    body,
  })
}

/** A change written under `clientId`, on top of what `doc` holds. */
const writtenAs = (doc: Y.Doc, clientId: number): Uint8Array => {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  copy.clientID = clientId
  let update: Uint8Array | undefined
  copy.on('update', (made: Uint8Array) => (update = made))
  copy.getMap('m').set('t', 'Not what the owner wrote')
  return update!
}

describe('a removed editor', () => {
  test('keeps nothing new, and nothing written afterwards counts', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const editor = await join(world, 'editor')
    const other = await join(world, 'editor')
    add(owner, 'Akoth')
    await sync(server, owner, editor, other)
    add(editor, 'Before removal')
    await sync(server, owner, editor, other)

    // The other editor is offline with work sealed under the old key.
    other.disconnect()
    add(other, 'Written offline', true)
    born(other, Object.keys(other.state().persons).at(-1) as never, 1990)
    await other.replica.flush()
    const staleEpoch = parseEnvelopeHeader(other.replica.outbox()[0]!.envelope).epoch

    editor.disconnect()
    expect(
      await family.rotate([{ type: 'member-removed', accountId: editor.who.accountId }], owner),
    ).toBeUndefined()
    await server.settle()

    // The removed phone still holds the old key and its own: it writes on.
    add(editor, 'After removal')
    await editor.replica.flush()
    const late = editor.replica.outbox()[0]!.envelope
    server.inject(late)
    await server.settle()

    await sync(server, other, owner)
    add(owner, 'After rotation')
    await sync(server, owner, other)

    const expected = ['After rotation', 'Akoth', 'Before removal', 'Written offline']
    expect(names(owner.state())).toEqual(expected)
    expect(names(other.state())).toEqual(expected)
    expect(reasons(owner)).toEqual(['not-allowed'])
    // Someone who was removed is no reason to worry anyone.
    expect(codes(owner)).toEqual([])
    expect(staleEpoch).toBe(1)
    expect(
      server.envelopes.filter((e) => e.device === other.phone.deviceId && !e.cutOff).at(-1),
    ).toMatchObject({ epoch: 2 })
    expect(other.replica.outbox()).toEqual([])

    // A new phone reads the closed epoch up to the cutoffs, and ends where the others are.
    const fresh = await createDevice(server, family, family.owner)
    await sync(server, fresh)
    expect(names(fresh.state())).toEqual(expected)
    expect(fresh.replica.held()).toEqual([])
    expect(fresh.replica.warnings()).toEqual([])
  })

  test('work left out of a rotation is reported without calling it an attack', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const editor = await join(world, 'editor')
    const other = await join(world, 'editor')
    await sync(server, owner, editor, other)
    add(editor, 'Kept')
    await sync(server, owner, editor, other)
    owner.disconnect()
    add(editor, 'Left out')
    await sync(server, editor, other)

    // The owner chooses to drop the stream's newest envelope instead of syncing it.
    const { replayGuard } = owner.replica.rotationInputs()
    const key = editor.phone.deviceKey.publicKey
    const seen = replayGuard.last('update', family.treeId, key)
    expect(seen.counter).toBe(1)
    expect(await family.rotate([], owner, { dropped: [] })).toBe('omitted-stream')
    const dropped = [{ devicePublicKey: key, kind: 'update' as const }]
    expect(await family.rotate([], owner, { dropped })).toBeUndefined()
    await server.settle()

    const warning = other.replica.warnings().find((w) => w.code === 'work-left-out')!
    expect(warning.accountId).toBe(editor.who.accountId)
    expect(warningText(warning, 'Njeri')).toMatch(/left out.*may have chosen/)
    expect(warningText(warning, 'Njeri')).not.toMatch(/attack|tamper|hack/i)
    // What the phone holds stays.
    expect(names(other.state())).toEqual(['Kept', 'Left out'])

    // The author carries on. A phone that had the dropped change refuses the new one until it
    // rebuilds; a new phone reads it at once.
    await sync(server, editor, owner)
    add(editor, 'Afterwards')
    await sync(server, editor, owner, other)
    expect(names(owner.state())).toEqual(['Afterwards', 'Kept'])
    expect(names(other.state())).toEqual(['Kept', 'Left out'])
    expect(reasons(other)).toContain('replayed')
    const fresh = await createDevice(server, family, family.owner)
    await sync(server, fresh)
    expect(names(fresh.state())).toEqual(['Afterwards', 'Kept'])

    await other.replica.rebuild()
    other.disconnect()
    await sync(server, other)
    expect(names(other.state())).toEqual(['Afterwards', 'Kept', 'Left out'])
    expect(other.replica.held()).toEqual([])
  })
})

describe('a dishonest server', () => {
  const pair = async () => {
    const world = await setUp()
    const editor = await join(world, 'editor')
    await sync(world.server, world.owner, editor)
    return { ...world, editor }
  }

  test('a changed envelope is refused and kept for a look', async () => {
    const { server, owner, editor } = await pair()
    server.deliveries = (items, to) =>
      to.deviceId === editor.phone.deviceId
        ? items.map(({ seq, envelope }) => {
            const changed = new Uint8Array(envelope)
            changed[changed.length - 100]! ^= 1
            return { seq, envelope: changed }
          })
        : items
    add(owner, 'Akoth')
    await sync(server, owner)
    expect(names(editor.state())).toEqual([])
    expect(reasons(editor)).toEqual(['damaged'])

    // The next one of the stream waits, and the missing one is reported.
    server.deliveries = undefined
    server.disconnect(editor.phone.deviceId)
    add(owner, 'Anyango')
    await sync(server, owner)
    await sync(server, editor)
    expect(names(editor.state())).toEqual(['Akoth', 'Anyango'])
  })

  test('a replayed envelope is refused', async () => {
    const { server, owner, editor } = await pair()
    add(owner, 'Akoth')
    await sync(server, owner, editor)
    server.inject(server.envelopes.at(-1)!.envelope)
    await server.settle()
    expect(reasons(editor)).toEqual(['replayed'])
    expect(names(editor.state())).toEqual(['Akoth'])
  })

  test('reordered envelopes wait for each other', async () => {
    const { server, owner, editor } = await pair()
    editor.disconnect()
    for (const name of ['One', 'Two', 'Three']) {
      add(owner, name)
      await owner.flush()
      await server.settle()
    }
    server.deliveries = (items, to) =>
      to.deviceId === editor.phone.deviceId
        ? items.map((item, i) => ({ seq: item.seq, envelope: items.at(-1 - i)!.envelope }))
        : items
    await sync(server, editor)
    expect(names(editor.state())).toEqual(['One', 'Three', 'Two'])
    expect(reasons(editor)).toEqual([])
    expect(codes(editor)).toEqual([])
  })

  test('a withheld envelope is asked for again, then reported', async () => {
    const { server, owner, editor } = await pair()
    editor.disconnect()
    for (const name of ['One', 'Two', 'Three']) {
      add(owner, name)
      await owner.flush()
      await server.settle()
    }
    const withheld = server.envelopes[1]!.seq
    let asked = 0
    server.deliveries = (items, to) => {
      if (to.deviceId !== editor.phone.deviceId) return items
      asked++
      return items.filter((item) => item.seq !== withheld)
    }
    await sync(server, editor)
    expect(asked).toBe(2)
    expect(names(editor.state())).toEqual(['One'])
    expect(editor.replica.held().map((h) => h.reason)).toEqual(['gap'])
    expect(codes(editor)).toEqual(['missing-changes'])

    // Once the server sends it, the one that waited follows.
    server.deliveries = undefined
    editor.disconnect()
    await sync(server, editor)
    expect(names(editor.state())).toEqual(['One', 'Three', 'Two'])
    expect(editor.replica.held()).toEqual([])
  })

  test('details sent to a member without the details key stay unreadable', async () => {
    const world = await setUp()
    const { server, owner } = world
    const viewer = await join(world, 'viewer')
    const anyango = add(owner, 'Anyango', true)
    born(owner, anyango, 1990)
    await sync(server, owner, viewer)
    const secret = server.envelopes.find((e) => e.kind === 'details-update')!
    server.inject(secret.envelope)
    await server.settle()
    expect(viewer.state().persons[anyango]!.events).toEqual({})
    expect(reasons(viewer)).toEqual(['damaged'])
    expect(viewer.membership.current().detailsKeys).toBeUndefined()
  })
})

describe('Yjs client ids', () => {
  const three = async () => {
    const world = await setUp()
    const editor = await join(world, 'editor')
    const reader = await join(world, 'editor')
    add(world.owner, 'Akoth')
    add(editor, 'Anyango')
    await sync(world.server, world.owner, editor, reader)
    return { ...world, editor, reader }
  }

  const title = (device: Device) => device.state().meta.title

  test.each([
    ['listing the victim’s id', (victim: number) => [victim]],
    ['listing nothing', () => []],
  ])('a change under another phone’s client id is refused (%s)', async (_, listed) => {
    const world = await three()
    const { server, owner, editor, reader } = world
    const victim = owner.replica.docs.main.clientID
    const body = writtenAs(editor.replica.docs.main, victim)
    server.inject(forge(world, editor, body, listed(victim)))
    await server.settle()
    for (const device of [reader, owner]) {
      expect(title(device)).toBe('')
      expect(reasons(device)).toEqual(['client-id'])
      expect(device.replica.warnings()).toMatchObject([
        { code: 'client-id', accountId: editor.who.accountId },
      ])
    }
    // The owner's next change under that id is still theirs.
    setClan(owner, Object.keys(owner.state().persons)[0] as never, 'Kakello')
    await sync(server, owner, reader)
    expect(reasons(reader)).toEqual(['client-id'])
    expect(owner.state().persons).toEqual(reader.state().persons)
  })

  test('an id the reader uses itself cannot be taken before the reader has sent', async () => {
    const world = await three()
    const { server, editor, reader } = world
    setClan(reader, Object.keys(reader.state().persons)[0] as never, 'Kakello')
    const victim = reader.replica.docs.main.clientID
    const body = writtenAs(reader.replica.docs.main, victim)
    server.inject(forge(world, editor, body, [victim]))
    await server.settle()
    expect(reasons(reader)).toEqual(['client-id'])
    expect(title(reader)).toBe('')
  })

  test('an id that does not start at the beginning is not new', async () => {
    const world = await three()
    const { server, editor, reader } = world
    const doc = new Y.Doc()
    doc.getMap('m').set('a', 1)
    const first = Y.encodeStateVector(doc)
    doc.getMap('m').set('t', 'Out of nowhere')
    const rest = Y.encodeStateAsUpdate(doc, first)
    server.inject(forge(world, editor, rest, [doc.clientID]))
    await server.settle()
    expect(reasons(reader)).toEqual(['incomplete'])
    expect(reader.replica.docs.main.store.pendingStructs).toBeNull()
  })

  test('a body that is not an update is refused', async () => {
    const world = await three()
    const { server, editor, reader } = world
    server.inject(forge(world, editor, new Uint8Array([9, 9, 9, 9]), []))
    await server.settle()
    expect(reasons(reader)).toEqual(['damaged'])
  })
})
