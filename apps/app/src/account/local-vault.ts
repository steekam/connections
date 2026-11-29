import { decryptLocal, encryptLocal, type LocalKey } from '@tawi/crypto'
import type { Vault } from '../data/vault'

/** Seals every record with K_local; the store and id are bound to the ciphertext. */
export const createLocalVault = (localKey: LocalKey): Vault => ({
  seal: async (store, id, plain) => encryptLocal(localKey, `${store}/${id}`, plain),
  open: async (store, id, sealed) => decryptLocal(localKey, `${store}/${id}`, sealed),
})
