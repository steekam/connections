/**
 * Reaches a family that is not the open one: opens its sync engine for a moment, catches up, lets
 * the caller read or send, then closes. The open family keeps its own long-lived engine
 * (sharing/live.ts); this is a separate, short use of the same pieces. See docs/handover.md.
 */
import type { TreeId as ApiTreeId } from '@tawi/api-contract'
import type { MemberRole } from '@tawi/crypto/wire'
import {
  createSyncClient,
  openReplica,
  type MembershipSource,
  type Replica,
  type SyncStatus,
} from '@tawi/sync/engine'
import { ensureSession, myIdentity, signer } from '../account/account'
import { refusal } from '../account/api'
import { createMembershipSource, type StoredMembership } from '../data/membership'
import { createSyncStore } from '../data/sync-store'
import { fetchMembership } from '../sharing/live'
import { webSocketTransport } from '../sharing/transport'
import { db, familyVault } from '../state/family'

export type OtherFamily = {
  treeId: string
  replica: Replica
  membership: MembershipSource
  myRole: () => MemberRole | undefined
  accountId: string
}

const serverFetch = (treeId: string) => async (stored: StoredMembership) => {
  await ensureSession()
  try {
    return await fetchMembership(treeId as ApiTreeId, stored.entries.length - 1)
  } catch (error) {
    if (refusal(error) === 'NotFound') return { entries: [], certificates: [] }
    throw error
  }
}

const TIMEOUT = 25_000

export const withOtherFamily = async <T>(
  treeId: string,
  work: (family: OtherFamily, settle: () => Promise<void>) => Promise<T>,
): Promise<T> => {
  await ensureSession()
  const me = signer()
  return navigator.locks.request(`tawi.sync.${treeId}`, async () => {
    const membership = await createMembershipSource({
      db,
      vault: familyVault(),
      treeId,
      me: { accountId: me.accountId, identities: [myIdentity()] },
      fetch: serverFetch(treeId),
    })
    const replica = await openReplica({
      treeId,
      device: me,
      membership,
      store: createSyncStore(db, familyVault(), treeId),
    })
    let status: SyncStatus = 'connecting'
    const client = createSyncClient({
      replica,
      transport: webSocketTransport(treeId, { ensureSession, refused: () => {} }),
      flushWindow: '200 millis',
      onStatus: (next) => {
        status = next
      },
      onError: (error) => console.error(error),
    })
    client.start()
    /** Waits until the server has everything and nothing of ours is still waiting to be sent. */
    const settle = async (): Promise<void> => {
      const until = Date.now() + TIMEOUT
      for (;;) {
        await replica.flush()
        if (status === 'live' && replica.rotationInputs().complete) return
        if (Date.now() > until) throw new Error('sync-timeout')
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
    try {
      await settle()
      const family: OtherFamily = {
        treeId,
        replica,
        membership,
        accountId: me.accountId,
        myRole: () => membership.current().view.member(me.accountId)?.role,
      }
      const result = await work(family, settle)
      await settle()
      return result
    } finally {
      await client.stop()
      await replica.close()
    }
  })
}
