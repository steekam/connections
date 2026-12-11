import { Duration, Result } from 'effect'
import { describe, expect, test, vi } from 'vitest'
import { createSyncClient, memoryStore, openSnapshot, type SyncStatus } from '../src/engine'
import {
  decodeClientMessage,
  decodeServerMessage,
  encodeClientMessage,
  encodeServerMessage,
  type ServerMessage,
} from '../src/protocol'
import { createTreeDocs, encodeDoc, readTree } from '../src/index'
import { emptyTree } from '@tawi/domain'
import { createDevice, person, type Device } from '../src/testing'
import { add, born, join, names, ready, setUp, sync } from './engine-helpers'

ready()

const reopen = async (
  world: Awaited<ReturnType<typeof setUp>>,
  device: Device,
): Promise<Device> => {
  device.disconnect()
  await device.replica.close()
  return createDevice(world.server, world.family, device.who, {
    phone: device.phone,
    store: device.store,
  })
}

describe('offline first', () => {
  test('a change is not complete while the phone is still writing it', async () => {
    const world = await setUp()
    const store = memoryStore()
    let finish = (): void => {}
    let held: Promise<void> | undefined
    const owner = await createDevice(world.server, world.family, world.family.owner, {
      store: {
        ...store,
        write: async (change) => {
          await held
          await store.write(change)
        },
      },
    })
    held = new Promise((resolve) => (finish = resolve))
    add(owner, 'Akoth')
    await new Promise((resolve) => setTimeout(resolve))
    expect(owner.replica.rotationInputs().complete).toBe(false)
    finish()
    await owner.replica.idle()
  })

  test('a change counts as unsaved until the store has it', async () => {
    const world = await setUp()
    const store = memoryStore()
    let finish = (): void => {}
    let held: Promise<void> | undefined
    const owner = await createDevice(world.server, world.family, world.family.owner, {
      store: {
        ...store,
        write: async (change) => {
          await held
          await store.write(change)
        },
      },
    })
    const events: string[] = []
    owner.replica.subscribe((event) => events.push(event.type))
    expect(owner.replica.hasUnsaved()).toBe(false)
    held = new Promise((resolve) => (finish = resolve))
    add(owner, 'Akoth')
    await new Promise((resolve) => setTimeout(resolve))
    expect(owner.replica.hasUnsaved()).toBe(true)
    expect(events).not.toContain('stored')
    finish()
    await owner.replica.idle()
    expect(owner.replica.hasUnsaved()).toBe(false)
    expect(events).toContain('stored')
  })

  test('a restart keeps unsent changes and asks only for what is new', async () => {
    const world = await setUp()
    const { server, owner } = world
    let editor = await join(world, 'editor')
    add(owner, 'Akoth')
    await sync(server, owner, editor)
    editor.disconnect()

    // One change sealed into the outbox, one not yet sealed, then the app is closed.
    add(editor, 'Sealed')
    await editor.replica.flush()
    add(editor, 'Pending')
    await editor.replica.idle()
    add(owner, 'Otieno')
    await owner.flush()
    await server.settle()
    const head = editor.replica.head

    editor = await reopen(world, editor)
    expect(names(editor.state())).toEqual(['Akoth', 'Pending', 'Sealed'])
    expect([editor.replica.head, editor.replica.outbox().length]).toEqual([head, 1])
    const sent: number[] = []
    server.deliveries = (items, to) => {
      if (to.deviceId === editor.phone.deviceId) sent.push(...items.map((i) => i.seq))
      return items
    }
    await sync(server, editor, owner)
    expect(Math.min(...sent)).toBeGreaterThan(head)
    expect(names(owner.state())).toEqual(['Akoth', 'Otieno', 'Pending', 'Sealed'])
    expect(editor.state()).toEqual(owner.state())
    expect(editor.replica.quarantine()).toEqual([])
  })

  test('an envelope the server stored but never acknowledged is not sent twice', async () => {
    const world = await setUp()
    const { server, owner } = world
    await sync(server, owner)
    add(owner, 'Akoth')
    await owner.flush()
    await server.step() // the push arrives, the answer is lost
    server.disconnect()
    expect(owner.replica.outbox()).toHaveLength(1)
    await sync(server, owner)
    expect(server.envelopes).toHaveLength(1)
    expect(owner.replica.outbox()).toEqual([])
  })

  test('a busy server is waited out', async () => {
    const world = await setUp()
    const { server, owner } = world
    await sync(server, owner)
    add(owner, 'Akoth')
    server.rotating = true
    await owner.flush()
    await server.settle()
    expect(owner.replica.outbox()).toHaveLength(1)
    server.rotating = false
    await owner.flush()
    await server.settle()
    expect(owner.replica.outbox()).toEqual([])
  })

  test('a demoted editor keeps their changes and is told they cannot be sent', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const editor = await join(world, 'editor')
    await sync(server, owner, editor)
    editor.disconnect()
    add(editor, 'Too late')
    await editor.replica.flush()
    await family.rotate(
      [{ type: 'role-changed', accountId: editor.who.accountId, role: 'viewer', details: false }],
      owner,
    )
    await sync(server, editor, owner)
    expect(names(editor.state())).toEqual(['Too late'])
    expect(names(owner.state())).toEqual([])
    // Taken out of the outbox, and kept in case access returns.
    expect(editor.replica.outbox()).toEqual([])
    expect((await editor.store.load()).pending.map((p) => p.doc)).toEqual(['main'])
    expect(editor.replica.warnings().map((w) => w.code)).toEqual(['cannot-send'])
    expect(editor.events.map((e) => e.type)).toContain('reopen')
  })

  test('losing details access does not hold back the other changes', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const editor = await join(world, 'editor')
    const anyango = add(owner, 'Anyango', true)
    await sync(server, owner, editor)
    editor.disconnect()
    // A details change is queued first, then a main one.
    born(editor, anyango, 1990)
    await editor.replica.flush()
    add(editor, 'Otieno')
    await editor.replica.flush()
    await family.rotate(
      [{ type: 'role-changed', accountId: editor.who.accountId, role: 'editor', details: false }],
      owner,
    )
    await sync(server, editor, owner)
    expect(names(owner.state())).toEqual(['Anyango', 'Otieno'])
    expect(owner.state().persons[anyango]!.events).toEqual({})
    expect(editor.replica.outbox()).toEqual([])
    expect((await editor.store.load()).pending.map((p) => p.doc)).toEqual(['details'])
    expect(editor.replica.warnings().map((w) => w.code)).toEqual(['cannot-send'])
  })

  test('a viewer given details access fetches the details on the next open', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const who = person()
    await family.add(who, 'viewer')
    let viewer = await createDevice(server, family, who)
    const anyango = add(owner, 'Anyango', true)
    born(owner, anyango, 1990)
    await sync(server, owner, viewer)
    expect(viewer.state().persons[anyango]!.events).toEqual({})

    // A promotion appends one entry and needs no rotation.
    await family.promote(who, 'editor', true)
    await server.settle()
    expect(viewer.events.map((e) => e.type)).toContain('reopen')
    viewer = await reopen(world, viewer)
    await sync(server, viewer)
    expect(viewer.state()).toEqual(owner.state())
    expect(viewer.replica.quarantine()).toEqual([])
    expect(viewer.replica.warnings()).toEqual([])
  })
})

describe('client ids', () => {
  test('a first upload made before the tree was shared is no warning when it comes back', async () => {
    const world = await setUp()
    const { server, family } = world
    // What the app stores when a family is shared: the whole tree, written under older client ids.
    const before = createTreeDocs(emptyTree('Family'))
    const store = memoryStore()
    await store.write({
      docs: [
        { doc: 'main', update: encodeDoc(before.main) },
        { doc: 'details', update: encodeDoc(before.details!) },
      ],
      addPending: (['main', 'details'] as const).map((doc, i) => ({
        id: `first-${i}`,
        doc,
        update: encodeDoc(before[doc]!),
      })),
    })
    const owner = await createDevice(server, family, family.owner, { store })
    const editor = await join(world, 'editor')
    await sync(server, owner, editor)
    expect(owner.replica.warnings()).toEqual([])
    expect(owner.replica.quarantine()).toEqual([])
    expect(editor.replica.warnings()).toEqual([])
    expect(editor.state().meta.title).toBe('Family')

    // Asking for everything again brings the same envelopes back: still no warning.
    await owner.replica.rebuild()
    const again = await createDevice(server, family, family.owner, { phone: owner.phone, store })
    await sync(server, again, editor)
    expect(again.replica.warnings()).toEqual([])
  })
})

describe('other kinds of envelope', () => {
  test('a snapshot can be shown first and is never applied or trusted', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const anyango = add(owner, 'Anyango', true)
    born(owner, anyango, 1990)
    await sync(server, owner)
    await owner.replica.writeSnapshot()
    await owner.flush()
    await server.settle()
    const snapshots = server.envelopes.filter((e) => e.kind.endsWith('snapshot'))
    expect(snapshots.map((e) => e.kind)).toEqual(['snapshot', 'details-snapshot'])

    const fresh = await createDevice(server, family, family.owner)
    const preview = await openSnapshot(snapshots[0]!.envelope, fresh.membership.current())
    expect(preview).toMatchObject({ fromOwner: true, coversSeq: 2 })
    expect(Object.keys(readTree({ main: preview!.doc }).state.persons)).toEqual([anyango])
    expect(fresh.state().persons).toEqual({})

    // Only the snapshots arrive: nothing is applied from them.
    server.deliveries = (items, to) =>
      to.deviceId === fresh.phone.deviceId ? items.filter((i) => i.seq > 2) : items
    await sync(server, fresh)
    expect(fresh.state().persons).toEqual({})
    server.deliveries = undefined
    fresh.disconnect()
    const again = await createDevice(server, family, family.owner)
    await sync(server, again)
    expect(again.state()).toEqual(owner.state())
    expect(again.replica.quarantine()).toEqual([])
  })

  test('inbox items from a viewer are kept for review', async () => {
    const world = await setUp()
    const { server, owner } = world
    const viewer = await join(world, 'viewer')
    await sync(server, owner, viewer)
    await viewer.replica.sendInbox(new Uint8Array([1, 2, 3]))
    await viewer.flush()
    await server.settle()
    expect((await owner.store.load()).inbox).toMatchObject([
      { accountId: viewer.who.accountId, details: false, body: new Uint8Array([1, 2, 3]) },
    ])
    await expect(viewer.replica.sendInbox(new Uint8Array(), true)).rejects.toThrow('not allowed')
  })

  test('a form answer in the details inbox reaches editors and never a viewer', async () => {
    const world = await setUp()
    const { server, owner } = world
    const editor = await join(world, 'editor')
    const viewer = await join(world, 'viewer')
    await sync(server, owner, editor, viewer)
    const answer = new TextEncoder().encode('{"type":"suggestion","source":"form"}')
    await owner.replica.sendInbox(answer, true)
    await sync(server, owner, editor, viewer)
    const kept = { accountId: owner.who.accountId, details: true, body: answer }
    // The sender's own copy coming back is how its phone knows the answer arrived.
    expect((await owner.store.load()).inbox).toMatchObject([kept])
    expect((await editor.store.load()).inbox).toMatchObject([kept])
    expect((await viewer.store.load()).inbox).toEqual([])
  })

  test('a viewer’s own edit is not sent', async () => {
    const world = await setUp()
    const { server, owner } = world
    const viewer = await join(world, 'viewer')
    await sync(server, owner, viewer)
    add(viewer, 'Mine only')
    await viewer.flush()
    await server.settle()
    expect(server.envelopes).toEqual([])
    expect(viewer.replica.warnings().map((w) => w.code)).toEqual(['cannot-send'])
  })

  test('a store that fails stops the replica instead of losing what it holds', async () => {
    const world = await setUp()
    const { server, family } = world
    const inner = memoryStore()
    let fail = false
    const device = await createDevice(server, family, family.owner, {
      store: {
        load: inner.load,
        write: (change) => (fail ? Promise.reject(new Error('full')) : inner.write(change)),
      },
    })
    fail = true
    add(device, 'Akoth')
    await expect(device.replica.flush()).rejects.toThrow()
    fail = false
    await expect(device.replica.flush()).rejects.toThrow('the replica stopped')
  })
})

describe('the client', () => {
  test('batches edits, reconnects with backoff and delivers what was made offline', async () => {
    const world = await setUp()
    const { server, family, owner } = world
    const other = await join(world, 'editor')
    await sync(server, other)

    let delivering = Promise.resolve()
    server.sent = () => {
      delivering = delivering.then(() => server.settle())
    }
    let online = true
    let attempts = 0
    const real = server.transport({
      accountId: family.owner.accountId,
      deviceId: owner.phone.deviceId,
    })
    const statuses: SyncStatus[] = []
    const client = createSyncClient({
      replica: owner.replica,
      transport: {
        connect: async (handlers) => {
          attempts++
          if (!online) throw new Error('no network')
          const link = await real.connect(handlers)
          queueMicrotask(() => server.sent?.())
          return link
        },
      },
      flushWindow: Duration.millis(30),
      retry: { base: Duration.millis(5), max: Duration.millis(40) },
      onStatus: (status) => statuses.push(status),
    })
    const until = (check: () => boolean) =>
      vi.waitFor(() => expect(check()).toBe(true), { timeout: 2000, interval: 5 })
    client.start()
    await until(() => statuses.includes('live'))

    add(owner, 'One')
    add(owner, 'Two')
    await until(() => server.envelopes.length > 0 && owner.replica.outbox().length === 0)
    expect(server.envelopes).toHaveLength(1)

    online = false
    server.disconnect(owner.phone.deviceId)
    attempts = 0
    add(owner, 'Offline')
    await until(() => owner.replica.outbox().length === 1)
    await new Promise((resolve) => setTimeout(resolve, 200))
    // Waits grow from 5 ms to 40 ms: far fewer than 200 / 5 attempts.
    expect(attempts).toBeGreaterThan(2)
    expect(attempts).toBeLessThan(16)

    online = true
    await until(() => owner.replica.outbox().length === 0)
    server.rotating = true
    add(owner, 'While busy')
    await until(() => server.pushes >= 4)
    server.rotating = false
    await until(() => owner.replica.outbox().length === 0)

    await client.stop()
    await delivering
    await server.settle()
    expect(names(other.state())).toEqual(['Offline', 'One', 'Two', 'While busy'])
    expect(statuses.at(-1)).toBe('offline')
  })
})

describe('frames', () => {
  test('messages survive the binary frame', () => {
    const message: ServerMessage = {
      type: 'envelopes',
      items: [
        { seq: 1, envelope: new Uint8Array([1, 2]) },
        { seq: 2, envelope: new Uint8Array() },
      ],
    }
    expect(decodeServerMessage(encodeServerMessage(message))).toEqual(Result.succeed(message))
    const push = { type: 'push', envelope: new Uint8Array(70_000).fill(7) } as const
    const frame = encodeClientMessage(push)
    expect(frame.length).toBeLessThan(70_100)
    expect(decodeClientMessage(frame)).toEqual(Result.succeed(push))
  })

  test('a frame that is not a message is refused', () => {
    expect(decodeClientMessage(new Uint8Array([0, 0, 0, 9, 1]))).toEqual(
      Result.fail({ code: 'bad-frame' }),
    )
    const server = encodeServerMessage({ type: 'caught-up', seq: 1 })
    expect(decodeClientMessage(server)).toEqual(Result.fail({ code: 'bad-frame' }))
  })
})
