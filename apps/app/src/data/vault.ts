/**
 * The seam for @tawi/crypto. Everything the app writes to IndexedDB passes through a Vault,
 * which seals it with K_local (docs/architecture/crypto-design.md, 3.5). The real one comes
 * from account/local-vault.ts after unlock.
 */
export type VaultStore = 'docs' | 'updates' | 'keyring' | 'search' | 'blobs' | 'device' | 'sync'

export type Vault = {
  /** `store` and `id` are bound to the ciphertext, so a record cannot be moved elsewhere. */
  seal: (store: VaultStore, id: string, plain: Uint8Array) => Promise<Uint8Array>
  open: (store: VaultStore, id: string, sealed: Uint8Array) => Promise<Uint8Array>
}

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked.')
    this.name = 'VaultLockedError'
  }
}

const locked = async (): Promise<never> => {
  throw new VaultLockedError()
}

/** Refuses everything, so nothing can be stored unencrypted by accident. */
export const lockedVault: Vault = { seal: locked, open: locked }
