/**
 * The sync engine's `MembershipSource` on this phone: the tree's membership log, certificates and
 * wrapped tree keys, sealed. The server's part (new entries, new key wraps) comes in as
 * arguments, so sharing only has to fetch them.
 */
import {
  createLogEntry,
  generateDetailsKey,
  generateTreeKey,
  identityQrText,
  keyringOf,
  logHeadOf,
  openKeyring,
  replayMembershipLog,
  sealKeyring,
  unwrapTreeKey,
  verifyScannedIdentity,
  wrapTreeKey,
  type DeviceKey,
  type Identity,
  type LogAnchor,
  type LogHead,
  type MembershipView,
  type TreeKeyring,
} from '@tawi/crypto'
import type { Membership, MembershipSource } from '@tawi/sync/engine'
import type { TawiDb } from './db'
import { decodeRecord, encodeRecord } from './sync-codec'
import type { Vault } from './vault'

type Scope = 'main' | 'details'

/** This account's wraps of the current tree keys, and the sealed older keys. */
export type TreeKeys = {
  epoch: number
  main: Uint8Array
  details?: Uint8Array
  keyrings?: { main?: Uint8Array; details?: Uint8Array }
}

export type StoredMembership = {
  entries: Uint8Array[]
  certificates: Uint8Array[]
  anchor: LogAnchor
  keys: TreeKeys
}

type Me = { accountId: string; identities: Identity[] }

const key = (treeId: string): [string, string, string] => [treeId, 'membership', 'log']
const slot = (treeId: string) => key(treeId).join('/')

export const saveMembership = async (
  db: TawiDb,
  vault: Vault,
  treeId: string,
  stored: StoredMembership,
): Promise<void> => {
  const sealed = await vault.seal('sync', slot(treeId), encodeRecord(stored))
  await db.sync.put({ treeId, kind: 'membership', key: 'log', at: 0, sealed })
}

export const loadMembership = async (
  db: TawiDb,
  vault: Vault,
  treeId: string,
): Promise<StoredMembership | undefined> => {
  const row = await db.sync.get(key(treeId))
  return row && decodeRecord(await vault.open('sync', slot(treeId), row.sealed))
}

/**
 * The first log entry and key wraps of a tree this account owns alone: what `POST /api/trees`
 * takes when the tree is first shared.
 */
export const createOwnMembership = async (options: {
  treeId: string
  accountId: string
  identity: Identity
  deviceKey: DeviceKey
  certificate: Uint8Array
  at?: number
}): Promise<StoredMembership> => {
  const { treeId, accountId, identity, deviceKey, certificate, at = Date.now() } = options
  const treeKey = generateTreeKey(treeId)
  const detailsKey = generateDetailsKey(treeId)
  const entry = createLogEntry({
    treeId,
    after: undefined,
    deviceKey,
    certificate,
    at,
    event: { type: 'tree-created', accountId, owner: identity, treeKey, detailsKey },
  })
  const me = verifyScannedIdentity(identityQrText(accountId, identity))
  return {
    entries: [entry],
    certificates: [certificate],
    anchor: { type: 'created-by-me', head: await logHeadOf(entry) },
    keys: {
      epoch: 1,
      main: wrapTreeKey(treeKey, me),
      details: wrapTreeKey(detailsKey, me),
      keyrings: {
        main: sealKeyring(keyringOf(treeKey)),
        details: sealKeyring(keyringOf(detailsKey)),
      },
    },
  }
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i])

/** Adds what is not there yet: the same entry may come both from the socket and from a request. */
const merge = (known: Uint8Array[], more: readonly Uint8Array[]): Uint8Array[] => {
  const all = [...known]
  for (const item of more) if (!all.some((other) => same(item, other))) all.push(item)
  return all
}

const ring = (
  view: MembershipView,
  me: Me,
  keys: TreeKeys,
  scope: Scope,
): TreeKeyring | undefined => {
  const wrapped = keys[scope]
  const commitment = view.commitment(keys.epoch, scope)
  if (!wrapped || !commitment) return undefined
  const current = unwrapTreeKey(me.identities[0]!, wrapped, {
    treeId: view.treeId,
    epoch: keys.epoch,
    scope,
    commitment,
  })
  const sealed = keys.keyrings?.[scope]
  return sealed ? openKeyring(current, sealed, view) : keyringOf(current)
}

export const createMembershipSource = async (options: {
  db: TawiDb
  vault: Vault
  treeId: string
  me: Me
  /** Asks the server for what is new. Left out until the tree is shared. */
  fetch?: (stored: StoredMembership) => Promise<{
    entries: readonly Uint8Array[]
    certificates: readonly Uint8Array[]
    keys?: TreeKeys
  }>
  /** Told each newest head this phone has verified, to keep it in the account's vault. */
  onHead?: (head: LogHead) => void
}): Promise<MembershipSource> => {
  const { db, vault, treeId, me, fetch, onHead } = options
  let stored = await loadMembership(db, vault, treeId)
  if (!stored) throw new Error('no membership for this tree')
  let current: Membership | undefined

  const replay = async (next: StoredMembership): Promise<Membership> => {
    const view = await replayMembershipLog(next.entries, {
      treeId,
      anchor: next.anchor,
      me,
    })
    const member = view.member(me.accountId)
    // Someone removed is given no new keys, and keeps the ones they had.
    const keys = member || !current ? ring(view, me, next.keys, 'main')! : current.keys
    const detailsKeys = member
      ? member.details
        ? ring(view, me, next.keys, 'details')
        : undefined
      : current?.detailsKeys
    return {
      view,
      keys,
      ...(detailsKeys ? { detailsKeys } : {}),
      certificates: next.certificates,
    }
  }

  current = await replay(stored)
  onHead?.(current.view.head)

  return {
    current: () => current!,
    async refresh(update) {
      const fetched = fetch && (!update || update.entries.length > 0) && (await fetch(stored!))
      const entries = merge(stored!.entries, [
        ...(update?.entries ?? []),
        ...((fetched && fetched.entries) || []),
      ])
      const certificates = merge(stored!.certificates, [
        ...(update?.certificates ?? []),
        ...((fetched && fetched.certificates) || []),
      ])
      const next: StoredMembership = {
        ...stored!,
        entries,
        certificates,
        keys: (fetched && fetched.keys) || stored!.keys,
      }
      current = await replay(next)
      // The newest head seen becomes the anchor: a shorter log is refused from now on.
      stored = {
        ...next,
        anchor:
          next.anchor.type === 'created-by-me'
            ? { type: 'created-by-me', head: current.view.head }
            : { type: 'known', head: current.view.head },
      }
      await saveMembership(db, vault, treeId, stored)
      onHead?.(current.view.head)
      return current
    },
  }
}
