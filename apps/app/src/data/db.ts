import Dexie, { type EntityTable, type Table } from 'dexie'

// Stores from docs/architecture/data-schema.md, 2.8. Only ids and routing fields are in
// the clear; every `sealed` field comes out of a Vault.
export type SealedDoc = { id: string; updatedAt: number; sealed: Uint8Array }
export type SealedUpdate = { seq?: number; docId: string; sealed: Uint8Array }
export type OutboxEntry = { seq?: number; treeId: string; envelope: Uint8Array }
export type KeyringEntry = { treeId: string; epoch: number; sealed: Uint8Array }
export type SealedBlob = { id: string; treeId: string; sealed: Uint8Array }
/** What the sync engine keeps for one tree (data/sync-store.ts). */
export type SyncRow = { treeId: string; kind: string; key: string; at?: number; sealed: Uint8Array }

/** What it takes to open this phone. Only wraps and public values: no key is readable here. */
export type AccountRow = {
  id: 'local'
  accountId: string
  deviceId: string
  certificate: Uint8Array
  /** Wrapped by the local key. */
  wrappedDeviceKey: Uint8Array
  /** Wrapped by the account's master key. */
  wrappedLocalKey: Uint8Array
  /** The identity keys, encrypted under the master key. */
  keyBundle: Uint8Array
  /** `onServer`: the server knows this method too, so it can prove who is asking. */
  password?: {
    salt: Uint8Array
    opslimit: number
    memlimit: number
    wrappedUmk: Uint8Array
    onServer: boolean
  }
  passkey?: { credentialId: Uint8Array; wrappedUmk: Uint8Array; onServer: boolean }
  /** Whether the server had everything when last heard. Read while locked, so it is not sealed. */
  savedEverywhere?: boolean
}

export class TawiDb extends Dexie {
  /**
   * One Yjs state per document (id = tree id, or tree id + "/details"), plus the account vault
   * (id = "vault"). Changes since are in `updates`.
   */
  docs!: EntityTable<SealedDoc, 'id'>
  /** Small Yjs updates not yet folded into `docs`. */
  updates!: EntityTable<SealedUpdate, 'seq'>
  /** Unsent envelopes, already encrypted by the sync layer. */
  outbox!: EntityTable<OutboxEntry, 'seq'>
  keyring!: Table<KeyringEntry, [string, number]>
  /** Serialised search index per tree. */
  search!: EntityTable<SealedDoc, 'id'>
  blobs!: EntityTable<SealedBlob, 'id'>
  device!: EntityTable<SealedDoc, 'id'>
  account!: EntityTable<AccountRow, 'id'>
  sync!: Table<SyncRow, [string, string, string]>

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
    this.version(2).stores({ updates: '++seq, docId' })
    // Rows written before the vault encrypted are plain text. No real family used those builds
    // (decisions log, WP-12), so they are deleted rather than re-sealed.
    this.version(3)
      .stores({ account: 'id', sync: '[treeId+kind+key], [treeId+kind], treeId' })
      .upgrade((tx) =>
        Promise.all(
          ['docs', 'updates', 'outbox', 'keyring', 'search', 'blobs', 'device'].map((name) =>
            tx.table(name).clear(),
          ),
        ),
      )
  }
}
