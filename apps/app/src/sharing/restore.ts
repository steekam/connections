/**
 * A phone that signed in by password, passkey or recovery page has no old phone to ask: every
 * family it brings back comes from the server, and each one is checked against the head this
 * account's vault holds for it (or, for a family this account created, against its own first log
 * entry). A log that does not hold that head is a fork and is refused, never shown.
 */
import {
  emptyAccountVault,
  init,
  vaultAnchor,
  type AccountVault,
  type LogAnchor,
} from '@tawi/crypto'
import type { TreeId as ApiTreeId } from '@tawi/api-contract'
import { ensureSession, myIdentity, signer } from '../account/account'
import { api, refusal } from '../account/api'
import { createMembershipSource, saveMembership } from '../data/membership'
import { db, familyVault, saved, updateDevice } from '../state/family'
import { fetchMembership, startSync } from './live'
import { readServerVault } from './server-vault'

export type BroughtBack = {
  /** The family this phone now shows, if any. */
  opened: boolean
  /** Families on the server this phone refused: their log does not match what the account saw. */
  refused: number
  /** Families it could not check: another person's, with no head kept in the vault. */
  unchecked: number
}

/** First as the creator (entry 0 must be mine, and the log must hold the head), then as a member. */
const anchorsFor = (vault: AccountVault, treeId: string): LogAnchor[] =>
  [vaultAnchor(vault, treeId, true), vaultAnchor(vault, treeId, false)].filter(
    (anchor): anchor is LogAnchor => anchor !== undefined,
  )

const heldVault = async (): Promise<AccountVault> => {
  try {
    return (await readServerVault()).vault
  } catch (error) {
    // Without the vault only a family this account created can be checked.
    console.warn(error)
    return emptyAccountVault()
  }
}

/** Opens every family the server holds for this account that checks out; shows one of them. */
export const bringFamilyBack = async (): Promise<BroughtBack> => {
  await init()
  await ensureSession()
  const trees = await api((client) => client.trees.list())
  const result: BroughtBack = { opened: false, refused: 0, unchecked: 0 }
  if (trees.length === 0) return result
  const vault = await heldVault()
  const me = signer()
  const identity = myIdentity()
  const store = familyVault()
  const kept: string[] = []

  const ordered = [...trees].sort(
    (a, b) =>
      Number(b.id === vault.open) - Number(a.id === vault.open) || a.createdAt - b.createdAt,
  )
  for (const { id } of ordered) {
    const treeId = id as string
    const anchors = anchorsFor(vault, treeId)
    const hasHead = vault.trees.some((tree) => tree.treeId === treeId)
    let fetched: Awaited<ReturnType<typeof fetchMembership>>
    try {
      fetched = await fetchMembership(id as ApiTreeId, -1)
    } catch (error) {
      if (refusal(error) === 'NotFound') continue
      throw error
    }
    let verified = false
    for (const anchor of anchors) {
      await saveMembership(db, store, treeId, {
        ...fetched,
        entries: [...fetched.entries],
        anchor,
      })
      try {
        await createMembershipSource({
          db,
          vault: store,
          treeId,
          me: { accountId: me.accountId, identities: [identity] },
        })
        verified = true
        break
      } catch (error) {
        console.warn(error)
        await db.sync.delete([treeId, 'membership', 'log'])
      }
    }
    if (verified) kept.push(treeId)
    // Another person's family, with no head kept for it, cannot be told from a server's own.
    else if (hasHead) result.refused += 1
    else result.unchecked += 1
  }
  identity.dispose()

  const open = kept.find((id) => id === vault.open) ?? kept[0]
  if (open === undefined) return result
  const meId = vault.trees.find((tree) => tree.treeId === open)?.me
  updateDevice({ treeId: open as never, shared: true, ...(meId ? { meId: meId as never } : {}) })
  await saved()
  // The record's signal settles before the engine reads it.
  await new Promise((resolve) => setTimeout(resolve, 0))
  await startSync()
  result.opened = true
  return result
}
