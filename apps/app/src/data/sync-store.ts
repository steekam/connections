/**
 * The sync engine's `SyncStore` over IndexedDB, every value sealed. The documents are the same
 * rows the editor writes (`docs` and `updates`), so there is one copy of the tree.
 */
import type { SyncStore, SyncWrite, StoredSync } from '@tawi/sync/engine'
import { compactUpdates, encodeDoc, openTreeDocs } from '@tawi/sync'
import type { SyncRow, TawiDb } from './db'
import { createLocalStore } from './local-store'
import { decodeRecord, encodeRecord } from './sync-codec'
import type { Vault } from './vault'

type Kind = 'state' | 'pending' | 'outbox' | 'held' | 'quarantine' | 'inbox'
type Item = { kind: Kind; key: string; value: unknown }

export const createSyncStore = (db: TawiDb, vault: Vault, treeId: string): SyncStore => {
  const local = createLocalStore(db, vault)
  const docId = (doc: 'main' | 'details') => (doc === 'main' ? treeId : `${treeId}/details`)
  const slot = (kind: string, key: string) => `${treeId}/${kind}/${key}`

  const seal = async ({ kind, key, value }: Item): Promise<SyncRow> => ({
    treeId,
    kind,
    key,
    sealed: await vault.seal('sync', slot(kind, key), encodeRecord(value)),
  })

  const read = async <T>(kind: Kind): Promise<T[]> => {
    const rows = await db.sync.where('[treeId+kind]').equals([treeId, kind]).toArray()
    rows.sort((a, b) => a.at! - b.at!)
    return Promise.all(
      rows.map(async (row) =>
        decodeRecord<T>(await vault.open('sync', slot(kind, row.key), row.sealed)),
      ),
    )
  }

  return {
    async load(): Promise<StoredSync> {
      const [main, details] = await Promise.all(
        (['main', 'details'] as const).map((doc) => local.readDoc(docId(doc), compactUpdates)),
      )
      const [state] = await read<NonNullable<StoredSync['state']>>('state')
      return {
        ...(state ? { state } : {}),
        docs: { main: main!, details: details! },
        pending: await read('pending'),
        outbox: await read('outbox'),
        held: await read('held'),
        quarantine: await read('quarantine'),
        inbox: await read('inbox'),
      }
    },
    async write(change: SyncWrite): Promise<void> {
      const unique = () => crypto.randomUUID()
      const items: Item[] = [
        ...(change.state ? [{ kind: 'state' as const, key: 'state', value: change.state }] : []),
        ...(change.addPending ?? []).map((v) => ({
          kind: 'pending' as const,
          key: v.id,
          value: v,
        })),
        ...(change.replaceOutbox ?? [])
          .filter((v) => !change.removeOutbox?.includes(v.id))
          .concat(change.addOutbox ?? [])
          .map((v) => ({ kind: 'outbox' as const, key: v.id, value: v })),
        ...(change.addHeld ?? []).map((v) => ({
          kind: 'held' as const,
          key: String(v.seq),
          value: v,
        })),
        ...(change.addQuarantine ?? []).map((v) => ({
          kind: 'quarantine' as const,
          key: unique(),
          value: v,
        })),
        ...(change.addInbox ?? []).map((v) => ({
          kind: 'inbox' as const,
          key: unique(),
          value: v,
        })),
      ]
      // Sealed first: an IndexedDB transaction ends if it waits on anything else.
      const rows = await Promise.all(items.map(seal))
      const updates = await Promise.all(
        (change.docs ?? []).map(async ({ doc, update }) => ({
          docId: docId(doc),
          sealed: await vault.seal('updates', docId(doc), update),
        })),
      )
      const remove = (kind: Kind, keys: readonly string[]) =>
        db.sync.bulkDelete(keys.map((key): [string, string, string] => [treeId, kind, key]))

      await db.transaction('rw', db.sync, db.updates, async () => {
        if (change.removePending) await remove('pending', change.removePending)
        if (change.replaceOutbox) {
          await db.sync.where('[treeId+kind]').equals([treeId, 'outbox']).delete()
        } else if (change.removeOutbox) {
          await remove('outbox', change.removeOutbox)
        }
        if (change.removeHeld) await remove('held', change.removeHeld.map(String))
        // `at` keeps the order things were added in; a rewritten row keeps its place.
        const existing = await db.sync.where('treeId').equals(treeId).toArray()
        let at = existing.reduce((max, row) => Math.max(max, row.at!), 0)
        for (const row of rows) {
          const old = await db.sync.get([treeId, row.kind, row.key])
          await db.sync.put({ ...row, at: old?.at ?? ++at })
        }
        if (updates.length > 0) await db.updates.bulkAdd(updates)
      })
    },
  }
}

/**
 * For the first upload: queues everything the engine is about to open with, from the engine's own
 * read. A change stored a moment later is then not in its documents either, so it is carried over
 * and sent like any other. Two separate reads would leave such a change on this phone only.
 */
export const queueWholeTree = (store: SyncStore, queued: () => void): SyncStore => ({
  ...store,
  async load() {
    const stored = await store.load()
    const docs = openTreeDocs(stored.docs)
    const addPending = (['main', 'details'] as const).map((doc) => ({
      id: crypto.randomUUID(),
      doc,
      update: encodeDoc(docs[doc]!),
    }))
    await store.write({ addPending })
    queued()
    return { ...stored, pending: [...stored.pending, ...addPending] }
  },
})
