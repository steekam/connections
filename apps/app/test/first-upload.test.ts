import 'fake-indexeddb/auto'
import { emptyTree } from '@tawi/domain'
import { createTreeDocs, encodeDoc, openTreeDocs, readTree } from '@tawi/sync'
import { expect, test, vi } from 'vitest'
import { TawiDb } from '../src/data/db'
import { createLocalStore } from '../src/data/local-store'
import { createSyncStore, queueWholeTree } from '../src/data/sync-store'
import type { Vault } from '../src/data/vault'

const same = async (_store: string, _id: string, bytes: Uint8Array) => bytes
const vault: Vault = { seal: same, open: same }

test('the first upload queues what the engine opens with, once it opens', async () => {
  const db = new TawiDb('first-upload')
  const docs = createTreeDocs(emptyTree('Before'))
  const local = createLocalStore(db, vault)
  await local.appendUpdates([{ id: 'tree-1', update: encodeDoc(docs.main) }])
  // Saved after the upload began, before the engine opened.
  await local.appendUpdates([
    { id: 'tree-1', update: encodeDoc(createTreeDocs(emptyTree('After')).main) },
  ])

  const queued = vi.fn()
  const store = createSyncStore(db, vault, 'tree-1')
  const opened = await queueWholeTree(store, queued).load()

  const sent = opened.pending.filter((item) => item.doc === 'main').map((item) => item.update)
  const held = readTree(openTreeDocs({ main: opened.docs.main })).state
  expect(readTree(openTreeDocs({ main: sent })).state).toEqual(held)
  expect(queued).toHaveBeenCalledTimes(1)
  expect((await store.load()).pending).toHaveLength(opened.pending.length)
})
