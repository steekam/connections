import Dexie, { type EntityTable, type Table } from 'dexie'

// Stores from docs/architecture/data-schema.md, 2.8. Only ids and routing fields are in
// the clear; every `sealed` field comes out of a Vault.
export type SealedDoc = { id: string; updatedAt: number; sealed: Uint8Array }
export type OutboxEntry = { seq?: number; treeId: string; envelope: Uint8Array }
export type KeyringEntry = { treeId: string; epoch: number; sealed: Uint8Array }
export type SealedBlob = { id: string; treeId: string; sealed: Uint8Array }

export class TawiDb extends Dexie {
  /** One Yjs state per tree (id = tree id), plus the account vault (id = "vault"). */
  docs!: EntityTable<SealedDoc, 'id'>
  /** Unsent envelopes, already encrypted by the sync layer. */
  outbox!: EntityTable<OutboxEntry, 'seq'>
  keyring!: Table<KeyringEntry, [string, number]>
  /** Serialised search index per tree. */
  search!: EntityTable<SealedDoc, 'id'>
  blobs!: EntityTable<SealedBlob, 'id'>
  device!: EntityTable<SealedDoc, 'id'>

  constructor(name = 'tawi') {
    super(name)
    this.version(1).stores({
      docs: 'id',
      outbox: '++seq, treeId',
      keyring: '[treeId+epoch]',
      search: 'id',
      blobs: 'id, treeId',
      device: 'id',
    })
  }
}
