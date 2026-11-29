/**
 * The seam for @tawi/crypto. Everything the app writes to IndexedDB passes through a Vault,
 * which seals it with K_local (docs/architecture/crypto-design.md, 3.5). WP-08 supplies the
 * real one after unlock; no other code changes.
 */
export type VaultStore = 'docs' | 'updates' | 'keyring' | 'search' | 'blobs' | 'device'

export type Vault = {
  /** `store` and `id` are bound to the ciphertext, so a record cannot be moved elsewhere. */
  seal: (store: VaultStore, id: string, plain: Uint8Array) => Promise<Uint8Array>
  open: (store: VaultStore, id: string, sealed: Uint8Array) => Promise<Uint8Array>
}

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked: unlock is not built yet (WP-08).')
    this.name = 'VaultLockedError'
  }
}

const locked = async (): Promise<never> => {
  throw new VaultLockedError()
}

/** Refuses everything, so nothing can be stored unencrypted by accident. */
export const lockedVault: Vault = { seal: locked, open: locked }

/**
 * WP-12 stores trees as they are, so that the editor works before unlock exists. Nothing here
 * is encrypted: no real family may use a build until WP-11 replaces `deviceVault`.
 */
export const plaintextVault: Vault = {
  seal: async (_store, _id, plain) => plain,
  open: async (_store, _id, sealed) => sealed,
}

/** The one place the app chooses its vault. */
export const deviceVault: Vault = plaintextVault
