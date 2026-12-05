/** What the cross-family features keep on this phone, sealed in the vault like everything else. */
import type { PersonalVault, TreeId, TreeState } from '@tawi/domain'
import { emptyVault } from '@tawi/domain'
import type { TawiDb } from '../data/db'
import { decodeRecord, encodeRecord } from '../data/sync-codec'
import type { Vault } from '../data/vault'

/** A family as last seen: its people, and the key by which links into it are opened. */
export type FamilySnapshot = {
  treeId: TreeId
  title: string
  shared: boolean
  state: TreeState
  /** K_ref per key epoch, to open the sealed remote person of links that point here. */
  refKeys: [number, Uint8Array][]
  savedAt: string
}

const VAULT_ID = 'personal-vault'
const snapshotId = (treeId: string): string => `snapshot/${treeId}`

const put = async (db: TawiDb, vault: Vault, id: string, value: unknown): Promise<void> => {
  const sealed = await vault.seal('device', id, encodeRecord(value))
  await db.device.put({ id, updatedAt: Date.now(), sealed })
}

const get = async <T>(db: TawiDb, vault: Vault, id: string): Promise<T | undefined> => {
  const row = await db.device.get(id)
  return row ? decodeRecord<T>(await vault.open('device', id, row.sealed)) : undefined
}

export const createCrossStorage = (db: TawiDb, vault: Vault) => ({
  loadVault: async (): Promise<PersonalVault> =>
    (await get<PersonalVault>(db, vault, VAULT_ID)) ?? emptyVault(),
  saveVault: (doc: PersonalVault) => put(db, vault, VAULT_ID, doc),
  loadSnapshot: (treeId: string) => get<FamilySnapshot>(db, vault, snapshotId(treeId)),
  saveSnapshot: (snapshot: FamilySnapshot) => put(db, vault, snapshotId(snapshot.treeId), snapshot),
})

export type CrossStorage = ReturnType<typeof createCrossStorage>
