/**
 * Keeps the shared tree in step while Tawi is open: one sync client per tree, in one tab only
 * (Web Locks). The engine's documents become the open tree.
 */
import type { TreeId as ApiTreeId } from '@tawi/api-contract'
import type { MemberRole } from '@tawi/crypto/wire'
import { settleDetails } from '@tawi/sync'
import {
  createSyncClient,
  openReplica,
  type MembershipSource,
  type Replica,
  type SyncClient,
  type SyncStatus,
  type Warning,
} from '@tawi/sync/engine'
import { createSignal } from 'solid-js'
import { ensureSession, myIdentity, signer } from '../account/account'
import { api, refusal } from '../account/api'
import { createMembershipSource, type StoredMembership } from '../data/membership'
import { createSyncStore } from '../data/sync-store'
import { attachShared, db, deviceRecord, familyVault, reloadShared, saved } from '../state/family'
import { setMemberCount, setSaveStatus, setWriting } from '../state/save-status'
import { reportSyncFailure } from '../support/telemetry'
import { recordHead } from './server-vault'
import { webSocketTransport } from './transport'

export type Member = {
  accountId: string
  role: MemberRole
  details: boolean
  name?: string
  me: boolean
}

const [members, setMembers] = createSignal<Member[]>([])
const [warnings, setWarnings] = createSignal<Warning[]>([])
/** Another tab holds the tree, so this one only shows what is stored. */
const [otherTab, setOtherTab] = createSignal(false)
export { members, otherTab, warnings }

type Live = {
  replica: Replica
  membership: MembershipSource
  client: SyncClient
  status: () => SyncStatus
}

let live: Live | undefined
let starting: Promise<void> | undefined
let release: (() => void) | undefined
let timer: ReturnType<typeof setInterval> | undefined

/** The names members go by, kept in the tree itself: the server knows none. */
const NAMES = 'memberNames'

export const memberName = (accountId: string): string | undefined =>
  live?.replica.docs.main.getMap<string>(NAMES).get(accountId)

export const setMemberName = (accountId: string, name: string): void => {
  if (name && memberName(accountId) !== name) {
    live?.replica.docs.main.getMap<string>(NAMES).set(accountId, name)
  }
}

/** What the server has about this tree that is new: entries, certificates and key wraps. */
export const fetchMembership = async (treeId: ApiTreeId, after: number) => {
  const params = { treeId }
  const [entries, devices, tree] = await Promise.all([
    api((c) => c.trees.membershipLog({ params, query: { after } })),
    api((c) => c.trees.devices({ params })),
    api((c) => c.trees.get({ params })),
  ])
  const wrap = (scope: 'main' | 'details') =>
    tree.keyWraps.find((w) => w.scope === scope)?.wrappedKey
  const details = wrap('details')
  const { main: ring, details: detailsRing } = tree.sealedKeyrings
  return {
    entries,
    certificates: devices.map((device) => device.certificate),
    keys: {
      epoch: tree.currentEpoch,
      main: wrap('main')!,
      ...(details ? { details } : {}),
      keyrings: {
        ...(ring ? { main: ring } : {}),
        ...(detailsRing ? { details: detailsRing } : {}),
      },
    },
  }
}

const serverFetch = (treeId: ApiTreeId) => async (stored: StoredMembership) => {
  await ensureSession()
  try {
    return await fetchMembership(treeId, stored.entries.length - 1)
  } catch (error) {
    // Taken out of the tree: the log that says so came over the socket, and no new keys come.
    if (refusal(error) === 'NotFound') return { entries: [], certificates: [] }
    throw error
  }
}

/** Told when another tab turns out to hold the tree. */
let busy: (() => void) | undefined

const acquire = (name: string): Promise<void> =>
  new Promise((acquired) => {
    const hold = () =>
      new Promise<void>((done) => {
        release = done
        acquired()
      })
    void navigator.locks.request(name, { ifAvailable: true }, (lock) => {
      if (lock) return hold()
      setOtherTab(true)
      busy?.()
      void navigator.locks.request(name, () => {
        setOtherTab(false)
        return hold()
      })
      return undefined
    })
  })

let listed = ''

const listMembers = (membership: MembershipSource, accountId: string): void => {
  const next: Member[] = membership
    .current()
    .view.members()
    .map((member) => ({
      accountId: member.accountId,
      role: member.role,
      details: member.details,
      name: memberName(member.accountId),
      me: member.accountId === accountId,
    }))
  // Only when something changed: a new list would rebuild rows someone is working in.
  const signature = JSON.stringify(next)
  if (signature === listed) return
  listed = signature
  setMembers(next)
  setMemberCount(next.length)
}

const run = async (): Promise<void> => {
  const treeId = deviceRecord()!.treeId!
  const apiTreeId = treeId as unknown as ApiTreeId
  const vault = familyVault()
  const me = signer()
  await saved()
  await acquire(`tawi.sync.${treeId}`)

  const identity = myIdentity()
  const membership = await createMembershipSource({
    db,
    vault,
    treeId,
    me: { accountId: me.accountId, identities: [identity] },
    fetch: serverFetch(apiTreeId),
    onHead: (head) => recordHead(treeId, head, deviceRecord()?.meId),
  })
  const replica = await openReplica({
    treeId,
    device: me,
    membership,
    store: createSyncStore(db, vault, treeId),
  })

  let status: SyncStatus = 'connecting'
  let removed = false
  let settled = false
  let stopped = false

  const update = (): void => {
    const mine = membership.current().view.member(me.accountId)
    removed ||= mine === undefined
    listMembers(membership, me.accountId)
    setWarnings(replica.warnings())
    setWriting(false)
    setSaveStatus(
      removed
        ? 'removed'
        : status === 'offline'
          ? 'offline'
          : status === 'live' && replica.rotationInputs().complete
            ? 'everywhere'
            : 'sending',
    )
    // Once: stopping reports a status, which comes back here.
    if (removed && !stopped) {
      stopped = true
      void client.stop()
    }
  }

  const client = createSyncClient({
    replica,
    transport: webSocketTransport(treeId, {
      ensureSession,
      refused: () => {
        void api((c) => c.trees.list()).then(
          (trees) => {
            if (trees.some((tree) => tree.id === apiTreeId)) return
            removed = true
            update()
          },
          // Offline: the client tries again.
          () => {},
        )
      },
    }),
    flushWindow: '500 millis',
    onStatus: (next) => {
      status = next
      if (next === 'live') {
        if (!settled) {
          settled = true
          // Moves what an editor without details access could not (decisions, WP-06).
          settleDetails(replica.docs)
          setMemberName(me.accountId, deviceRecord()?.name ?? '')
        }
        reloadShared()
      }
      update()
    },
    onError: (error) => {
      console.error(error)
      reportSyncFailure('unknown')
    },
  })

  live = { replica, membership, client, status: () => status }
  attachShared(replica.docs, {
    mayEdit: () => {
      const role = membership.current().view.member(me.accountId)?.role
      return role !== 'viewer'
    },
  })
  replica.subscribe((event) => {
    if (event.type === 'applied') reloadShared()
    if (event.type === 'reopen') void restartSync()
    if (event.type === 'failed') {
      console.error(event.error)
      reportSyncFailure('storage')
    }
    if (event.type === 'warning' && event.warning.code === 'cannot-send' && !removed) {
      reportSyncFailure('refused')
    }
    if (event.type === 'local') setSaveStatus(status === 'offline' ? 'offline' : 'sending')
    else queueMicrotask(update)
  })
  client.start()
  timer = setInterval(update, 1000)
  update()
}

export const startSync = (): Promise<void> =>
  (starting ??= run().catch((error: unknown) => {
    starting = undefined
    console.error(error)
  }))

/** Resolves once the engine has stored every change. */
export const flushSync = async (): Promise<void> => {
  await live?.replica.idle()
}

/** Resolves once the engine holds the tree, or once it is clear that it cannot here. */
export const openShared = (): Promise<void> =>
  new Promise((resolve) => {
    busy = resolve
    void startSync().then(resolve)
  })

export const stopSync = async (): Promise<void> => {
  await starting
  starting = undefined
  clearInterval(timer)
  const running = live
  live = undefined
  await running?.client.stop()
  await running?.replica.close()
  release?.()
}

export const restartSync = async (): Promise<void> => {
  await stopSync()
  await startSync()
}

/** The running engine. Throws when the tree is open in another tab or not shared. */
export const engine = async (): Promise<Live> => {
  await startSync()
  if (!live) throw new Error('sync is not running')
  return live
}

/** Waits until the server has everything and this phone has seen everything. */
export const caughtUp = async (timeoutMs = 20_000): Promise<Live> => {
  const running = await engine()
  const until = Date.now() + timeoutMs
  for (;;) {
    await running.replica.flush()
    if (running.status() === 'live' && running.replica.rotationInputs().complete) return running
    if (Date.now() > until) throw new Error('sync-timeout')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

export const dismissWarnings = async (keys: string[]): Promise<void> => {
  for (const key of keys) await live?.replica.dismissWarning(key)
  setWarnings(live?.replica.warnings() ?? [])
}

/** After a warning about left-out or conflicting work: fetch everything again. */
export const fetchAgain = async (): Promise<void> => {
  await live?.replica.rebuild()
  await restartSync()
}
