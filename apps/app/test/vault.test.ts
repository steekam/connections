import 'fake-indexeddb/auto'
import {
  generateDeviceKey,
  generateIdentity,
  generateLocalKey,
  init,
  issueDeviceCertificate,
} from '@tawi/crypto'
import { newId } from '@tawi/domain'
import type { SyncStore, SyncWrite } from '@tawi/sync/engine'
import { memoryStore } from '@tawi/sync/engine'
import { beforeAll, expect, test } from 'vitest'
import { createLocalVault } from '../src/account/local-vault'
import { TawiDb } from '../src/data/db'
import { createMembershipSource, createOwnMembership, saveMembership } from '../src/data/membership'
import { createSyncStore } from '../src/data/sync-store'

beforeAll(init)

const text = new TextEncoder()
const everything = async (db: TawiDb): Promise<string> =>
  JSON.stringify(
    await Promise.all(db.tables.map((table) => table.toArray())),
    (_key, value: unknown) =>
      value instanceof Uint8Array ? new TextDecoder().decode(value) : value,
  )

test('the vault seals each record to its slot', async () => {
  const vault = createLocalVault(generateLocalKey())
  const plain = text.encode('Wanjiku Kamau')
  const sealed = await vault.seal('docs', 'tree', plain)
  expect(new TextDecoder().decode(sealed)).not.toContain('Wanjiku')
  expect(await vault.open('docs', 'tree', sealed)).toEqual(plain)
  await expect(vault.open('docs', 'other', sealed)).rejects.toThrow()
  await expect(createLocalVault(generateLocalKey()).open('docs', 'tree', sealed)).rejects.toThrow()
})

test('rows written before encryption are deleted on upgrade', async () => {
  const { default: Dexie } = await import('dexie')
  const old = new Dexie('upgrade')
  old.version(2).stores({
    docs: 'id',
    outbox: '++seq, treeId',
    keyring: '[treeId+epoch]',
    search: 'id',
    blobs: 'id, treeId',
    device: 'id',
    updates: '++seq, docId',
  })
  await old.table('docs').put({ id: 'tree', updatedAt: 1, sealed: text.encode('Wanjiku') })
  old.close()
  const db = new TawiDb('upgrade')
  expect(await db.docs.count()).toBe(0)
})

const entry = (id: string) => ({
  id,
  kind: 'update' as const,
  envelope: Uint8Array.of(1),
  body: text.encode('secret-body'),
  clientIds: [1],
  stateVector: Uint8Array.of(2),
  createdAt: 1,
})

test('the IndexedDB sync store does what the in-memory one does, sealed', async () => {
  const db = new TawiDb('sync')
  const vault = createLocalVault(generateLocalKey())
  const stores: SyncStore[] = [createSyncStore(db, vault, 'tree'), memoryStore()]
  const writes: SyncWrite[] = [
    {
      docs: [{ doc: 'main', update: Uint8Array.of(9) }],
      addPending: [{ id: 'p1', doc: 'main', update: text.encode('secret-update') }],
      addOutbox: [entry('b'), entry('a')],
      addHeld: [{ seq: 4, envelope: Uint8Array.of(4), reason: 'later' }],
    },
    { removePending: ['p1'], addOutbox: [entry('c')], removeOutbox: ['b'] },
    { replaceOutbox: [entry('c'), entry('a')], removeHeld: [4] },
    {
      addInbox: [{ seq: 1, details: false, accountId: 'x', body: text.encode('hello') }],
      addOutbox: [entry('d')],
    },
  ]
  for (const write of writes) {
    for (const store of stores) await store.write(write)
    const [stored, expected] = await Promise.all(stores.map((store) => store.load()))
    expect(stored).toEqual(expected)
  }
  expect(await everything(db)).not.toContain('secret')
})

test('an owner’s membership is kept sealed and replays after reopening', async () => {
  const db = new TawiDb('membership')
  const vault = createLocalVault(generateLocalKey())
  const treeId = newId('tree')
  const accountId = newId('account')
  const identity = generateIdentity()
  const deviceKey = generateDeviceKey()
  const certificate = issueDeviceCertificate(identity, {
    accountId,
    deviceId: newId('device'),
    devicePublicKey: deviceKey.publicKey,
    createdAt: Date.now(),
  })
  const options = { treeId, accountId, identity, deviceKey, certificate }
  await saveMembership(db, vault, treeId, await createOwnMembership(options))
  const me = { accountId, identities: [identity] }
  const source = await createMembershipSource({ db, vault, treeId, me })
  expect(source.current().view.member(accountId)?.role).toBe('owner')
  expect(source.current().keys.current.epoch).toBe(1)
  expect(source.current().detailsKeys).toBeDefined()
  await source.refresh({ entries: [], certificates: [] })
  const again = await createMembershipSource({ db, vault, treeId, me })
  expect(again.current().view.epoch).toBe(1)
})

test('a second phone of the account opens the tree from the head the first phone handed over', async () => {
  const treeId = newId('tree')
  const accountId = newId('account')
  const identity = generateIdentity()
  const phone = () => {
    const deviceKey = generateDeviceKey()
    const certificate = issueDeviceCertificate(identity, {
      accountId,
      deviceId: newId('device'),
      devicePublicKey: deviceKey.publicKey,
      createdAt: Date.now(),
    })
    return { deviceKey, certificate }
  }
  const first = await createOwnMembership({ treeId, accountId, identity, ...phone() })
  const me = { accountId, identities: [identity] }
  // What the old phone puts in the link, and what the server holds for the new one.
  const head = first.anchor.head!

  const db = new TawiDb('second-phone')
  const vault = createLocalVault(generateLocalKey())
  await saveMembership(db, vault, treeId, { ...first, anchor: { type: 'known', head } })
  const source = await createMembershipSource({ db, vault, treeId, me })
  expect(source.current().view.member(accountId)?.role).toBe('owner')
  expect(source.current().keys.current.epoch).toBe(1)
  expect(source.current().detailsKeys).toBeDefined()

  // A log the server made up for the same tree id does not hold the handed-over head.
  const forged = await createOwnMembership({ treeId, accountId, identity, ...phone() })
  const other = new TawiDb('second-phone-forged')
  await saveMembership(other, vault, treeId, { ...forged, anchor: { type: 'known', head } })
  await expect(createMembershipSource({ db: other, vault, treeId, me })).rejects.toThrow()
})
