/**
 * The account's vault on the server: each tree's newest verified log head, sealed with a key the
 * server never has. A phone that signs in by password, passkey or recovery page reads its anchors
 * from here; a phone that verifies a newer head writes it back. Only the open tree's heads move
 * forward, and the server can show an older record but never forge one.
 */
import {
  emptyAccountVault,
  openAccountVault,
  sameAccountVault,
  sealAccountVault,
  withOpenTree,
  withTreeHead,
  withTreeMe,
  type AccountVault,
  type LogHead,
} from '@tawi/crypto'
import { ensureSession, vaultKey } from '../account/account'
import { api, refusal } from '../account/api'
import { deviceRecord, updateDevice } from '../state/family'
import { reportVaultRollbackRefused } from '../support/telemetry'

/** The server showed an older vault than this phone has already seen. */
export class VaultRolledBack extends Error {
  constructor() {
    super('vault-rolled-back')
  }
}

const refusedRollback = (): VaultRolledBack => {
  reportVaultRollbackRefused()
  return new VaultRolledBack()
}

export type ServerVault = { version: number; vault: AccountVault }

/** Version 0 and an empty vault when the server holds none yet. */
export const readServerVault = async (): Promise<ServerVault> => {
  await ensureSession()
  const record = await api((client) => client.vault.get())
  if (!record) return { version: 0, vault: emptyAccountVault() }
  const key = vaultKey()
  try {
    const opened = openAccountVault(key, record.sealed)
    // The version is inside the ciphertext, so the server cannot show a record under a new number.
    if (opened.version !== record.version) throw refusedRollback()
    if (opened.version < (deviceRecord()?.vaultVersion ?? 0)) throw refusedRollback()
    return opened
  } finally {
    key.dispose()
  }
}

const remember = (version: number): void => {
  if (version > (deviceRecord()?.vaultVersion ?? 0)) updateDevice({ vaultVersion: version })
}

const MAX_TRIES = 5

/**
 * Applies `change` to the newest vault and stores it. A second phone that wrote first makes this
 * read and merge again. Nothing is written when nothing changed.
 */
export const updateServerVault = async (
  change: (vault: AccountVault) => AccountVault,
): Promise<AccountVault> => {
  for (let attempt = 0; ; attempt++) {
    const current = await readServerVault()
    remember(current.version)
    const next = change(current.vault)
    if (current.version > 0 && sameAccountVault(next, current.vault)) return current.vault
    const version = current.version + 1
    const key = vaultKey()
    const sealed = (() => {
      try {
        return sealAccountVault(key, version, next)
      } finally {
        key.dispose()
      }
    })()
    try {
      await api((client) =>
        client.vault.put({ payload: { expectedVersion: current.version, sealed } }),
      )
      remember(version)
      return next
    } catch (error) {
      if (refusal(error) !== 'Conflict' || attempt >= MAX_TRIES) throw error
    }
  }
}

type Pending = { treeId: string; head?: LogHead; me?: string }

let pending: Pending | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> = Promise.resolve()

const flush = async (): Promise<void> => {
  const next = pending
  pending = undefined
  if (!next) return
  try {
    await updateServerVault((vault) => {
      const kept = next.head ? withTreeHead(vault, next.treeId, next.head) : vault
      return withOpenTree(next.me ? withTreeMe(kept, next.treeId, next.me) : kept, next.treeId)
    })
  } catch (error) {
    // Offline, or the server is busy: the next verified head, or the next unlock, tries again.
    console.warn(error)
  }
}

/**
 * Remembers on the server that this phone verified `head` of `treeId` and has it open. Quick
 * bursts of changes become one write.
 */
export const recordHead = (treeId: string, head?: LogHead, me?: string): void => {
  const same = pending?.treeId === treeId ? pending : undefined
  const kept = head ?? same?.head
  const who = me ?? same?.me
  pending = { treeId, ...(kept ? { head: kept } : {}), ...(who ? { me: who } : {}) }
  clearTimeout(timer)
  timer = setTimeout(() => {
    running = running.then(flush)
  }, 1500)
}

/** Resolves once every head handed to `recordHead` has been tried. */
export const vaultSettled = async (): Promise<void> => {
  if (pending) {
    clearTimeout(timer)
    running = running.then(flush)
  }
  await running
}
