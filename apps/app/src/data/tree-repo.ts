import type { AccountId, PersonId, TreeId } from '@tawi/domain'
import { encodeDoc, mergeIntoDoc, openDoc, type TreeDoc } from '@tawi/sync'
import type { TawiDb } from './db'
import { createLocalStore } from './local-store'
import type { Vault } from './vault'

/** What this phone remembers about itself and its family. */
export type DeviceRecord = {
  accountId: AccountId
  treeId?: TreeId
  /** Which person in the tree is the one holding the phone. */
  meId?: PersonId
  /** People looked at lately, newest first. */
  recent: PersonId[]
  /** "Please check" cards the person has said are correct. */
  hidden: string[]
}

const DEVICE_ID = 'local'

/** Everything the app keeps in IndexedDB goes through the vault. */
export const createTreeRepo = (db: TawiDb, vault: Vault) => {
  const store = createLocalStore(db, vault)
  return {
    async loadDevice(): Promise<DeviceRecord | undefined> {
      const row = await db.device.get(DEVICE_ID)
      if (!row) return undefined
      const plain = await vault.open('device', DEVICE_ID, row.sealed)
      return JSON.parse(new TextDecoder().decode(plain)) as DeviceRecord
    },
    async saveDevice(record: DeviceRecord): Promise<void> {
      const plain = new TextEncoder().encode(JSON.stringify(record))
      const sealed = await vault.seal('device', DEVICE_ID, plain)
      await db.device.put({ id: DEVICE_ID, updatedAt: Date.now(), sealed })
    },
    async loadTree(treeId: TreeId): Promise<TreeDoc | undefined> {
      const state = await store.loadDoc(treeId)
      return state && openDoc(state)
    },
    /** Merges what is stored first, so a second open tab never erases this one's changes. */
    async saveTree(treeId: TreeId, doc: TreeDoc): Promise<void> {
      const stored = await store.loadDoc(treeId)
      if (stored) mergeIntoDoc(doc, stored)
      await store.saveDoc(treeId, encodeDoc(doc))
    },
  }
}

export type TreeRepo = ReturnType<typeof createTreeRepo>
