import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { TawiDb } from '../src/data/db'
import { createLocalStore } from '../src/data/local-store'
import { lockedVault, VaultLockedError, type Vault } from '../src/data/vault'

// Stands in for WP-08's vault: flips the bytes, so stored data differs from the plain text.
const flip = async (_store: string, _id: string, bytes: Uint8Array) => bytes.map((b) => b ^ 0xff)
const vault: Vault = { seal: flip, open: flip }

test('a document is stored sealed and read back', async () => {
  const db = new TawiDb('sealed')
  const store = createLocalStore(db, vault)
  const plain = new Uint8Array([1, 2, 3])
  await store.saveDoc('tree-1', plain)
  expect([...(await db.docs.get('tree-1'))!.sealed]).toEqual([254, 253, 252])
  expect([...(await store.loadDoc('tree-1'))!]).toEqual([1, 2, 3])
  expect(await store.loadDoc('missing')).toBeUndefined()
})

test('the locked vault writes nothing', async () => {
  const db = new TawiDb('locked')
  const store = createLocalStore(db, lockedVault)
  await expect(store.saveDoc('tree-1', new Uint8Array([1]))).rejects.toThrow(VaultLockedError)
  expect(await db.docs.count()).toBe(0)
})
