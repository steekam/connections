import type { TawiDb } from './db'
import type { Vault } from './vault'

/** Reads and writes tree documents. WP-06/WP-09 grow this with the outbox and keyring. */
export const createLocalStore = (db: TawiDb, vault: Vault) => ({
  async saveDoc(id: string, state: Uint8Array): Promise<void> {
    const sealed = await vault.seal('docs', id, state)
    await db.docs.put({ id, updatedAt: Date.now(), sealed })
  },
  async loadDoc(id: string): Promise<Uint8Array | undefined> {
    const row = await db.docs.get(id)
    return row && vault.open('docs', id, row.sealed)
  },
})
