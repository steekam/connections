import type { TawiDb } from './db'
import type { Vault } from './vault'

/** Updates kept before they are folded into the stored state. */
const COMPACT_AFTER = 100

/** Reads and writes documents. WP-09 grows this with the stores `SyncStore` needs. */
export const createLocalStore = (db: TawiDb, vault: Vault) => {
  const saveDoc = async (id: string, state: Uint8Array): Promise<void> => {
    const sealed = await vault.seal('docs', id, state)
    await db.docs.put({ id, updatedAt: Date.now(), sealed })
  }
  const loadDoc = async (id: string): Promise<Uint8Array | undefined> => {
    const row = await db.docs.get(id)
    return row && vault.open('docs', id, row.sealed)
  }
  return {
    saveDoc,
    loadDoc,
    /** One transaction, so a change that touches two documents is stored whole. */
    async appendUpdates(updates: readonly { id: string; update: Uint8Array }[]): Promise<void> {
      const rows = await Promise.all(
        updates.map(async ({ id, update }) => ({
          docId: id,
          sealed: await vault.seal('updates', id, update),
        })),
      )
      await db.updates.bulkAdd(rows)
    },
    /**
     * Everything stored for a document: its state, then the updates since. When there are many,
     * `compact` folds them into the state, unless another tab changed the rows meanwhile.
     */
    async readDoc(id: string, compact: (all: Uint8Array[]) => Uint8Array): Promise<Uint8Array[]> {
      const [base, rows] = await db.transaction('r', db.docs, db.updates, () =>
        Promise.all([db.docs.get(id), db.updates.where('docId').equals(id).sortBy('seq')]),
      )
      const all = await Promise.all([
        ...(base ? [vault.open('docs', id, base.sealed)] : []),
        ...rows.map((row) => vault.open('updates', id, row.sealed)),
      ])
      if (rows.length <= COMPACT_AFTER) return all
      const state = compact(all)
      const sealed = await vault.seal('docs', id, state)
      const seqs = rows.map((row) => row.seq!)
      await db.transaction('rw', db.docs, db.updates, async () => {
        if ((await db.updates.bulkGet(seqs)).includes(undefined)) return
        await db.docs.put({ id, updatedAt: Date.now(), sealed })
        await db.updates.bulkDelete(seqs)
      })
      return [state]
    },
  }
}
