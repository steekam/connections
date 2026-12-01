/**
 * A family with real keys and a real membership log, and devices that sync through the fake
 * server. For tests of this package and of the Durable Object (WP-09).
 */
import {
  createLogEntry,
  generateDetailsKey,
  generateDeviceKey,
  generateIdentity,
  generateTreeKey,
  identityQrText,
  issueDeviceCertificate,
  keyringOf,
  logHeadOf,
  planRotation,
  replayMembershipLog,
  verifyScannedIdentity,
  type DeviceKey,
  type Identity,
  type LogHead,
  type MemberRole,
  type NewLogEvent,
  type RotationChange,
  type TreeKeyring,
} from '@tawi/crypto'
import { newId, type Step, type TreeState } from '@tawi/domain'
import { Result } from 'effect'
import {
  openReplica,
  type Membership,
  type MembershipSource,
  type ReplicaEvent,
  type ReplicaOptions,
} from '../engine/replica'
import { createSession, type Session } from '../engine/session'
import { memoryStore, type SyncStore } from '../engine/store'
import { readTree, writeTreeChange } from '../mapping'
import type { FakeServer } from './server'
import type { StreamName } from '@tawi/crypto/wire'

const AT = 1_795_000_000_000

export type Person = { accountId: string; identity: Identity }

export type PhoneKeys = { deviceId: string; deviceKey: DeviceKey; certificate: Uint8Array }

export const person = (): Person => ({ accountId: newId('account'), identity: generateIdentity() })

export const phoneFor = (who: Person): PhoneKeys => {
  const deviceId = newId('device')
  const deviceKey = generateDeviceKey()
  const certificate = issueDeviceCertificate(who.identity, {
    accountId: who.accountId,
    deviceId,
    devicePublicKey: deviceKey.publicKey,
    createdAt: AT,
  })
  return { deviceId, deviceKey, certificate }
}

const card = (who: Person) => verifyScannedIdentity(identityQrText(who.accountId, who.identity))

/** A tree as its first owner writes it, on a fake server. */
export const createFamily = async (server: FakeServer, treeId: string, owner = person()) => {
  const ownerPhone = phoneFor(owner)
  let keys: TreeKeyring = keyringOf(generateTreeKey(treeId))
  let details: TreeKeyring = keyringOf(generateDetailsKey(treeId))
  let head: LogHead | undefined
  server.register(ownerPhone.certificate)

  const append = async (event: NewLogEvent): Promise<void> => {
    const entry = createLogEntry({
      treeId,
      after: head,
      deviceKey: ownerPhone.deviceKey,
      certificate: ownerPhone.certificate,
      at: AT,
      event,
    })
    head = await logHeadOf(entry)
    server.append(entry)
  }
  await append({
    type: 'tree-created',
    accountId: owner.accountId,
    owner: owner.identity,
    treeKey: keys.current,
    detailsKey: details.current,
  })

  const view = (who: Person, entries: readonly Uint8Array[], first: LogHead) =>
    replayMembershipLog(entries, {
      treeId,
      anchor: { type: 'known', head: first },
      me: { accountId: who.accountId, identities: [who.identity] },
    })

  /** What one person's phone fetches: the log, and the keys they are entitled to. */
  const source = async (who: Person): Promise<MembershipSource> => {
    const first = await logHeadOf(server.entries[0]!)
    let current: Membership | undefined
    let ring = keys
    let detailsRing: TreeKeyring | undefined
    const refresh = async (): Promise<Membership> => {
      const replayed = await view(who, [...server.entries], first)
      const member = replayed.member(who.accountId)
      // Someone removed is given no new keys, and keeps the ones they had.
      if (member) {
        ring = keys
        detailsRing = member.details ? details : undefined
      }
      current = {
        view: replayed,
        keys: ring,
        ...(detailsRing ? { detailsKeys: detailsRing } : {}),
        certificates: [...server.certificates.values()],
      }
      return current
    }
    await refresh()
    return { current: () => current!, refresh }
  }

  return {
    treeId,
    owner,
    ownerPhone,
    source,
    get head(): LogHead {
      return head!
    },
    get keys() {
      return { main: keys, details }
    },
    async add(who: Person, role: MemberRole, withDetails = role !== 'viewer'): Promise<void> {
      await append({
        type: 'member-added',
        member: card(who),
        role,
        details: withDetails,
        treeKey: keys.current,
        detailsKey: details.current,
      })
    },
    /** A change that takes nothing away is one entry and no rotation. */
    async promote(who: Person, role: MemberRole, withDetails: boolean): Promise<void> {
      await append({ type: 'role-changed', accountId: who.accountId, role, details: withDetails })
    },
    /** What the owner's phone does for a removal or demotion, after catching up. */
    async rotate(
      changes: RotationChange[],
      owners: Awaited<ReturnType<typeof createDevice>>,
      /** For an owner who has seen that streams are left out and chooses to drop them. */
      drop?: { dropped: StreamName[] },
    ): Promise<string | undefined> {
      const { replayGuard, seenSeq } = owners.replica.rotationInputs()
      const current = await owners.membership.refresh()
      const planned = await planRotation({
        view: current.view,
        keys,
        detailsKeys: details,
        changes,
        replayGuard,
        signer: { deviceKey: owners.phone.deviceKey, certificate: owners.phone.certificate },
        at: AT,
      })
      const before = { keys, details }
      keys = planned.keys
      details = planned.detailsKeys
      const refusal = server.rotate(planned, drop ? server.seq : seenSeq, drop?.dropped)
      if (refusal) ({ keys, details } = before)
      else head = await logHeadOf(planned.logEntries.at(-1)!)
      return refusal
    },
  }
}

export type Family = Awaited<ReturnType<typeof createFamily>>

/** One phone: a replica, its storage, and a connection driven by hand. */
export const createDevice = async (
  server: FakeServer,
  family: { treeId: string; source: (who: Person) => Promise<MembershipSource> },
  who: Person,
  options: {
    phone?: PhoneKeys
    store?: SyncStore
    replica?: Partial<ReplicaOptions>
  } = {},
) => {
  const phone = options.phone ?? phoneFor(who)
  server.register(phone.certificate)
  const store = options.store ?? memoryStore()
  const membership = await family.source(who)
  const events: ReplicaEvent[] = []
  const identity = { accountId: who.accountId, deviceId: phone.deviceId }
  const replica = await openReplica({
    treeId: family.treeId,
    device: { ...identity, deviceKey: phone.deviceKey },
    membership,
    store,
    onEvent: (event) => events.push(event),
    ...options.replica,
  })
  let session: Session | undefined
  let close: (() => void) | undefined

  const device = {
    who,
    phone,
    store,
    replica,
    membership,
    events,
    get online(): boolean {
      return session !== undefined
    },
    async connect(): Promise<void> {
      if (session) return
      const link = await server.transport(identity).connect({
        message: (message) => session?.receive(message),
        closed: () => {
          session = undefined
        },
      })
      session = createSession(replica, link.send)
      close = link.close
      session.hello()
    },
    disconnect(): void {
      close?.()
      session = undefined
    },
    state: (): TreeState => readTree(replica.docs).state,
    /** Makes a change as the app would. Throws if it is refused. */
    edit(step: Step): void {
      const before = readTree(replica.docs).state
      const result = step(before)
      if (Result.isFailure(result)) throw new Error(JSON.stringify(result.failure))
      const written = writeTreeChange(replica.docs, before, result.success)
      if (Result.isFailure(written)) throw new Error(written.failure.code)
    },
    /** Seals what changed and, when connected, starts sending it. */
    async flush(): Promise<void> {
      await replica.flush()
      await session?.push()
    },
  }
  return device
}

export type Device = Awaited<ReturnType<typeof createDevice>>

/** Everything sent, delivered and sent again until the family is quiet. */
export const sync = async (server: FakeServer, ...devices: Device[]): Promise<void> => {
  for (const device of devices) await device.connect()
  await server.settle()
  for (const device of devices) await device.flush()
  await server.settle()
}
