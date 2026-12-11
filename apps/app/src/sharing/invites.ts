/** Sharing: publishing the tree, inviting, approving and removing (owners only in the pilot). */
import type { AccountId, InviteId, TreeId as ApiTreeId } from '@tawi/api-contract'
import {
  createInvite,
  createLogEntry,
  init,
  inviteBindingMac,
  inviteSignPublicKey,
  openInvitePayload,
  parseInviteFragment,
  planRotation,
  safetyCode,
  signRedemption,
  unlockInvite,
  verifyInviteBinding,
  verifyNewcomerCode,
  wrapTreeKey,
  type InviteeKeys,
  type LinkedTree,
  type MembershipView,
  type VerifiedIdentity,
} from '@tawi/crypto'
import type { StreamName } from '@tawi/crypto/wire'
import { newId } from '@tawi/domain'
import { ensureSession, myIdentity, signer } from '../account/account'
import { api, refusal } from '../account/api'
import {
  createMembershipSource,
  createOwnMembership,
  loadMembership,
  saveMembership,
} from '../data/membership'
import { action } from '../support/telemetry'
import { encodeRecord } from '../data/sync-codec'
import type { PendingInvite, PendingJoin } from '../data/tree-repo'
import {
  currentDevice,
  db,
  deviceRecord,
  family,
  familyVault,
  moveToNewTreeId,
  saved,
  updateDevice,
} from '../state/family'
import { inviteOf, type InviteClosed, type InviteRecord, type Redemption } from './invite-record'
import {
  caughtUp,
  engine,
  fetchMembership,
  members,
  setMemberName,
  startSync,
  stopSync,
} from './live'

export type Role = PendingInvite['role']

const INVITE_MS = 7 * 24 * 60 * 60 * 1000

const apiTree = (treeId: string) => treeId as unknown as ApiTreeId
const apiInvite = (id: string) => id as unknown as InviteId
const apiAccount = (id: string) => id as unknown as AccountId

const accountWraps = (
  recipientId: string,
  wraps: { scope: 'main' | 'details'; wrappedKey: Uint8Array }[],
) => wraps.map((wrap) => ({ recipientKind: 'account' as const, recipientId, ...wrap }))

/**
 * The first upload: the tree gets its keys and its membership log on the server, with the account
 * as its only member, and what is already in it waits to be sent. Safe to repeat after a failure.
 */
export const publishFamily = async (): Promise<void> => {
  if (currentDevice()!.shared) return
  await action('upload', upload, 'first_upload')
}

const upload = async (): Promise<void> => {
  const device = currentDevice()!
  await init()
  await ensureSession()
  await saved()
  const treeId = device.treeId!
  const vault = familyVault()
  const me = signer()
  let stored = await loadMembership(db, vault, treeId)
  if (!stored) {
    const identity = myIdentity()
    stored = await createOwnMembership({
      treeId,
      accountId: me.accountId,
      identity,
      deviceKey: me.deviceKey,
      certificate: me.certificate,
    })
    identity.dispose()
    // Kept before it is sent, so that a retry sends the same first entry.
    await saveMembership(db, vault, treeId, stored)
  }
  const { main, details } = stored.keys
  try {
    await api((c) =>
      c.trees.create({
        payload: {
          id: apiTree(treeId),
          logEntry: stored.entries[0]!,
          keyWraps: accountWraps(me.accountId, [
            { scope: 'main', wrappedKey: main },
            { scope: 'details', wrappedKey: details! },
          ]),
        },
      }),
    )
  } catch (error) {
    if (refusal(error) !== 'Conflict') throw error
    // Another account holds this id. One of this account's own families must not be copied.
    const mine = await api((c) => c.trees.list())
    if (mine.some((tree) => tree.id === apiTree(treeId))) throw error
    await moveToNewTreeId()
    return upload()
  }
  // The engine queues the whole tree as it opens (`queueWholeTree`).
  updateDevice({ shared: true, firstSend: true })
  await saved()
  // The phone reloads the record asynchronously, so the engine starts after it.
  await new Promise((resolve) => setTimeout(resolve, 0))
  await startSync()
}

/** How long a link waits for the other owners' phones to be able to learn of it. */
const SEND_MS = 10_000

/**
 * Posts to the other owners, and resolves once the server has it. Under the details key, which
 * every owner holds: those who may only look are not told who was invited.
 */
const tellOwners = async (record: InviteRecord): Promise<void> => {
  const body = encodeRecord(record)
  await (await engine()).replica.sendInbox(body, true)
  const until = Date.now() + SEND_MS
  for (;;) {
    // Asked for each time: a replica that closes leaves its outbox to the next one.
    const { replica } = await engine()
    const waits = replica
      .outbox()
      .some(
        (entry) =>
          entry.kind === 'details-inbox' && entry.body.every((byte, i) => byte === body[i]),
      )
    if (!waits) return
    if (Date.now() > until) throw new Error('sync-timeout')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** The other owners' phones stop offering whoever used this invite. Sent when there is internet. */
const closeInvite = async (inviteId: string): Promise<void> => {
  const closed: InviteClosed = { type: 'invite-closed', inviteId }
  await (await engine()).replica.sendInbox(encodeRecord(closed), true)
}

export type Invitation = { link: string; spokenCode?: string }

export const invitationOf = (invite: PendingInvite): Invitation => ({
  link: `${window.location.origin}/j#${invite.fragment}`,
  ...(invite.spokenCode ? { spokenCode: invite.spokenCode } : {}),
})

export const invite = async (input: {
  name: string
  role: Role
  withSpokenCode: boolean
}): Promise<PendingInvite> => {
  await publishFamily()
  await ensureSession()
  const { membership } = await engine()
  const me = signer()
  const identity = myIdentity()
  const treeId = deviceRecord()!.treeId!
  const id = newId('tree')
  const expiresAt = Date.now() + INVITE_MS
  const created = await createInvite({
    inviteId: id,
    mode: 'join',
    role: input.role,
    inviter: identity,
    inviterAccountId: me.accountId,
    treeId,
    inviterName: deviceRecord()!.name ?? '',
    treeTitleHint: family()?.state.meta.title ?? '',
    logHead: membership.current().view.head,
    withSpokenCode: input.withSpokenCode,
  })
  identity.dispose()
  await api((c) =>
    c.invites.create({
      payload: {
        id: apiInvite(id),
        targetKind: 'tree',
        targetId: treeId,
        role: input.role,
        proofHash: created.proofHash,
        sealedPayload: created.sealedPayload,
        mode: 'join',
        expiresAt,
      },
    }),
  )
  const record: InviteRecord = {
    type: 'invite',
    inviteId: id,
    role: input.role,
    name: input.name,
    expiresAt,
    publicKey: inviteSignPublicKey(created.keys),
  }
  created.keys.dispose()
  // The link works without this: this phone can let them in, and a queued record goes out later.
  const told = await tellOwners(record).then(
    () => true,
    (error: unknown) => {
      console.warn(error)
      return false
    },
  )
  const pending: PendingInvite = {
    id,
    fragment: created.fragment,
    ...(created.spokenCode ? { spokenCode: created.spokenCode } : {}),
    role: input.role,
    name: input.name,
    expiresAt,
    ...(told ? {} : { onlyHere: true }),
  }
  updateDevice({ invites: [...(deviceRecord()!.invites ?? []), pending] })
  return pending
}

const forget = (id: string): void =>
  updateDevice({ invites: (deviceRecord()!.invites ?? []).filter((i) => i.id !== id) })

export const cancelInvite = async (id: string): Promise<void> => {
  await ensureSession()
  await api((c) => c.invites.revoke({ params: { inviteId: apiInvite(id) } }))
  await closeInvite(id)
  forget(id)
}

/** Someone who used a link and waits for a yes. Their keys came with the link's own proof. */
export type Newcomer = {
  invite: PendingInvite
  identity: VerifiedIdentity
  safetyCode: string
}

export const newcomers = async (): Promise<Newcomer[]> => {
  const pending = (deviceRecord()?.invites ?? []).filter((i) => i.expiresAt > Date.now())
  if (pending.length === 0) return []
  await init()
  await ensureSession()
  const found: Newcomer[] = []
  for (const entry of pending) {
    const redemptions = await api((c) =>
      c.invites.redemptions({ params: { inviteId: apiInvite(entry.id) } }),
    )
    if (redemptions.length === 0) continue
    const keys = await unlockInvite(parseInviteFragment(entry.fragment), entry.spokenCode)
    for (const redemption of redemptions) {
      // Let in through another invite, say.
      if (members().some((member) => member.accountId === redemption.accountId)) continue
      const invitee = {
        accountId: redemption.accountId,
        signPublicKey: redemption.signPk,
        boxPublicKey: redemption.boxPk,
      }
      try {
        const identity = verifyInviteBinding(keys, invitee, redemption.bindingMac)
        found.push({
          invite: entry,
          identity,
          safetyCode: safetyCode(identity.signPublicKey, identity.boxPublicKey),
        })
      } catch (error) {
        // Keys that do not match the link are never offered for approval.
        console.warn(error)
      }
    }
    keys.dispose()
  }
  return found
}

/**
 * Someone waiting on a link that another phone made. `invited` is the owner's own record of that
 * invite; without it this phone cannot tell who they are and must not let them in.
 */
export type OthersNewcomer = Redemption & { invited: InviteRecord | undefined }

export const othersNewcomers = async (): Promise<OthersNewcomer[]> => {
  const { treeId, shared, invites = [] } = deviceRecord()!
  if (!treeId || !shared) return []
  await init()
  await ensureSession()
  const waiting = await api((c) => c.trees.newcomers({ params: { treeId: apiTree(treeId) } }))
  // This phone's own links are checked with the link secret, and only with it (`newcomers`).
  const mine = new Set(invites.map((i) => i.id))
  const rows = waiting.filter((row) => !mine.has(row.inviteId))
  if (rows.length === 0) return []
  const { replica, membership } = await engine()
  const { view } = membership.current()
  return rows.flatMap(({ inviteId, accountId, signPk, boxPk, role, signature }) => {
    const keys = { accountId, signPublicKey: signPk, boxPublicKey: boxPk }
    if (isMember(view, keys)) return []
    const redemption = { inviteId, role, keys, signature }
    return [{ ...redemption, invited: inviteOf(redemption, replica.inbox(), view) }]
  })
}

/** Lets them in if `heard`, the code they read out, is the one for their keys. Throws if not. */
export const approveByCode = async (newcomer: OthersNewcomer, heard: string): Promise<void> => {
  await init()
  await ensureSession()
  const { replica, membership } = await engine()
  // Checked again: the invite may have been cancelled since the card appeared.
  const { view } = await membership.refresh()
  const invited = inviteOf(newcomer, replica.inbox(), view)
  if (!invited) throw new Error('not-invited')
  const signed = {
    inviteId: invited.inviteId,
    invitePublicKey: invited.publicKey,
    signature: newcomer.signature!,
  }
  const identity = verifyNewcomerCode(newcomer.keys, view.treeId, signed, heard)
  await admit(invited.inviteId, invited.role, identity)
  setMemberName(identity.accountId, invited.name)
}

export const approve = async ({ invite: entry, identity }: Newcomer): Promise<void> => {
  await admit(entry.id, entry.role, identity)
  setMemberName(identity.accountId, entry.name)
  forget(entry.id)
}

/** The same keys under a second account would go on reading after the person is removed. */
const isMember = (view: MembershipView, keys: InviteeKeys): boolean =>
  view
    .members()
    .some((member) => member.accountId === keys.accountId || member.identity.sameKeys(keys))

const admit = async (inviteId: string, role: Role, identity: VerifiedIdentity): Promise<void> => {
  await ensureSession()
  const { membership } = await engine()
  const me = signer()
  const details = role !== 'viewer'
  const { view, keys, detailsKeys } = await membership.refresh()
  if (isMember(view, identity)) throw new Error('already-a-member')
  const logEntry = createLogEntry({
    treeId: view.treeId,
    after: view.head,
    deviceKey: me.deviceKey,
    certificate: me.certificate,
    at: Date.now(),
    event: {
      type: 'member-added',
      member: identity,
      role,
      details,
      treeKey: keys.current,
      detailsKey: detailsKeys!.current,
    },
  })
  await api((c) =>
    c.invites.decide({
      params: { inviteId: apiInvite(inviteId), accountId: apiAccount(identity.accountId) },
      payload: {
        decision: 'approved',
        logEntry,
        keyWraps: accountWraps(identity.accountId, [
          { scope: 'main', wrappedKey: wrapTreeKey(keys.current, identity) },
          ...(details
            ? [
                {
                  scope: 'details' as const,
                  wrappedKey: wrapTreeKey(detailsKeys!.current, identity),
                },
              ]
            : []),
        ]),
      },
    }),
  )
  await membership.refresh()
  // They are in already, whatever becomes of this.
  await closeInvite(inviteId).catch((error: unknown) => console.warn(error))
}

export const decline = async ({ invite: entry, identity }: Newcomer): Promise<void> => {
  await ensureSession()
  await closeInvite(entry.id)
  await api((c) =>
    c.invites.decide({
      params: { inviteId: apiInvite(entry.id), accountId: apiAccount(identity.accountId) },
      payload: { decision: 'declined' },
    }),
  )
  forget(entry.id)
}

export class LeftBehind extends Error {
  constructor(readonly streams: StreamName[]) {
    super('left-behind')
  }
}

const fromB64url = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

/** Takes someone out and changes the keys, in one step (data-schema §2.4.1). */
export const removeMember = async (
  accountId: string,
  dropped: StreamName[] = [],
): Promise<void> => {
  await ensureSession()
  const me = signer()
  const treeId = deviceRecord()!.treeId!
  for (let attempt = 0; ; attempt++) {
    const { replica, membership } = await caughtUp()
    const { replayGuard, seenSeq } = replica.rotationInputs()
    const { view, keys, detailsKeys } = await membership.refresh()
    const planned = await planRotation({
      view,
      keys,
      detailsKeys: detailsKeys!,
      changes: [{ type: 'member-removed', accountId }],
      replayGuard,
      signer: me,
      at: Date.now(),
    })
    try {
      await api((c) =>
        c.trees.rotateKey({
          params: { treeId: apiTree(treeId) },
          payload: {
            seenSeq,
            dropped: dropped.map((s) => ({ devicePk: s.devicePublicKey, kind: s.kind as never })),
            logEntries: planned.logEntries,
            keyWraps: planned.wraps.map((wrap) => ({
              recipientKind: 'account' as const,
              ...wrap,
            })),
            sealedKeyrings: planned.sealedKeyrings,
          },
        }),
      )
      await replica.membershipChanged({ entries: planned.logEntries, certificates: [] })
      return
    } catch (error) {
      if (refusal(error) === 'OmittedStreams') {
        const { streams } = error as unknown as {
          streams: { devicePk: string; kind: StreamName['kind'] }[]
        }
        throw new LeftBehind(
          streams.map((s) => ({ devicePublicKey: fromB64url(s.devicePk), kind: s.kind })),
        )
      }
      // Something arrived in between: take it in and try again.
      if (refusal(error) !== 'Conflict' || attempt >= 4) throw error
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }
}

// --- Joining -----------------------------------------------------------------------------------

export const needsSpokenCode = (fragment: string): boolean => fragment.startsWith('1c.')

/** Opens a link, once: who is asking, and what the newcomer will check the tree against. */
export const openInvite = async (fragment: string, spokenCode?: string): Promise<PendingJoin> => {
  await init()
  const link = parseInviteFragment(fragment)
  const keys = await unlockInvite(link, spokenCode)
  const answer = await api((c) =>
    c.invites.open({
      params: { inviteId: apiInvite(link.inviteId) },
      payload: { proof: keys.proof },
    }),
  )
  const payload = openInvitePayload(keys, answer.sealedPayload)
  keys.dispose()
  return {
    fragment,
    ...(spokenCode ? { spokenCode } : {}),
    inviterName: payload.inviterName,
    treeId: payload.treeId,
    head: { seq: payload.logHead.seq, hash: [...payload.logHead.hash] },
    inviter: {
      accountId: payload.inviterAccountId,
      signPublicKey: [...payload.inviterSignPublicKey],
    },
  }
}

/**
 * Sends this account's keys with the link's proof, and says where the answer stands. Asking again
 * is how a newcomer learns it. Once approved, the tree is set up on this phone.
 */
export const askToJoin = async (join: PendingJoin): Promise<'pending' | 'declined' | 'joined'> => {
  await init()
  await ensureSession()
  const link = parseInviteFragment(join.fragment)
  const keys = await unlockInvite(link, join.spokenCode)
  const me = signer()
  const identity = myIdentity()
  const invitee = {
    accountId: me.accountId,
    signPublicKey: identity.signPublicKey,
    boxPublicKey: identity.boxPublicKey,
  }
  const { status } = await api((c) =>
    c.invites.redeem({
      params: { inviteId: apiInvite(link.inviteId) },
      payload: {
        proof: keys.proof,
        bindingMac: inviteBindingMac(keys, invitee),
        signature: signRedemption(keys, invitee),
      },
    }),
  )
  keys.dispose()
  if (status !== 'approved') {
    identity.dispose()
    const waiting = status === 'pending' ? join : undefined
    if (deviceRecord()?.join?.fragment !== waiting?.fragment) updateDevice({ join: waiting })
    return status
  }
  const vault = familyVault()
  const { treeId } = join
  const fetched = await fetchMembership(apiTree(treeId), -1)
  await saveMembership(db, vault, treeId, {
    ...fetched,
    entries: [...fetched.entries],
    anchor: {
      type: 'invite',
      head: { seq: join.head.seq, hash: Uint8Array.from(join.head.hash) },
      inviter: {
        accountId: join.inviter.accountId,
        signPublicKey: Uint8Array.from(join.inviter.signPublicKey),
      },
    },
  })
  // Refuses a log that is not the inviter's, before anything is shown.
  await createMembershipSource({
    db,
    vault,
    treeId,
    me: { accountId: me.accountId, identities: [identity] },
  })
  const others = await (await import('../cross/actions')).holdOpenFamily(treeId)
  updateDevice({
    treeId: treeId as never,
    shared: true,
    join: undefined,
    ...(others ? { others } : {}),
  })
  await saved()
  // The record's signal settles before the engine reads it.
  await new Promise((resolve) => setTimeout(resolve, 0))
  // A family that was already syncing steps aside for the one just joined.
  if (others?.length) await stopSync()
  await startSync()
  void import('../cross/boot')
    .then((m) => m.bootCross())
    .catch((error: unknown) => console.warn(error))
  return 'joined'
}

/**
 * A second phone of an account that holds a shared family: opens the family the old phone handed
 * over. The tree keys come from the server, wrapped to the account's key; the old phone's log head
 * decides which membership log is believed. Returns false when the account is no longer in it.
 */
export const openLinkedTree = async (linked: LinkedTree): Promise<boolean> => {
  await init()
  await ensureSession()
  const vault = familyVault()
  const { treeId } = linked
  const me = signer()
  const identity = myIdentity()
  let fetched: Awaited<ReturnType<typeof fetchMembership>>
  try {
    fetched = await fetchMembership(apiTree(treeId), -1)
  } catch (error) {
    if (refusal(error) === 'NotFound') return false
    throw error
  }
  await saveMembership(db, vault, treeId, {
    ...fetched,
    entries: [...fetched.entries],
    anchor: { type: 'known', head: linked.head },
  })
  // Refuses a log that does not hold the old phone's head, before anything is shown.
  await createMembershipSource({
    db,
    vault,
    treeId,
    me: { accountId: me.accountId, identities: [identity] },
  })
  updateDevice({
    treeId: treeId as never,
    shared: true,
    ...(linked.meId ? { meId: linked.meId as never } : {}),
  })
  await saved()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await startSync()
  return true
}
