// The tree membership log (crypto-design §6): signed, hash-chained entries that say who belongs,
// with which keys and rights, which tree key is which, and how far each device had written when a
// key was retired. Clients decide everything about envelopes from this, never from server tables.
import { assertId, concat, toBase64Url } from './codec'
import { fail } from './errors'
import { INTERNAL } from './handles'
import {
  type DeviceKey,
  type Identity,
  type PublicIdentity,
  safetyCode,
  signAsDevice,
  verifyDeviceCertificate,
} from './identity'
import { ReservedSignPurpose } from './formats'
import {
  CHAIN_START,
  type ChainPosition,
  type Cutoff,
  type EnvelopeKind,
  GENESIS_PREV_HASH,
  type KeyScope,
  type LogEvent,
  type MemberRole,
  ROLE_CODES,
  encodeLogBody,
  logEntryHash,
  parseLogEntry,
} from './log-wire'
import { equalBytes, verifyDetached } from './primitives'
import { type TreeKey, treeKeyCommitment } from './tree-keys'
import { VerifiedIdentity, assertForTree } from './verified-identity'
import { parseDeviceCertificate } from './wire'

export interface LogHead {
  seq: number
  hash: Uint8Array
}

export async function logHeadOf(entry: Uint8Array): Promise<LogHead> {
  return { seq: parseLogEntry(entry).seq, hash: await logEntryHash(entry) }
}

// --- Writing ----------------------------------------------------------------------------------

// What an owner can append. Events that bring in keys take only a VerifiedIdentity or the owner's
// own Identity, and commitments are computed from the keys themselves.
export type NewLogEvent =
  | {
      type: 'tree-created'
      accountId: string
      owner: Identity
      treeKey: TreeKey
      detailsKey: TreeKey
    }
  | {
      type: 'member-added'
      member: VerifiedIdentity
      role: MemberRole
      // Whether they get the details key (living people's restricted fields).
      details: boolean
      treeKey: TreeKey
      detailsKey: TreeKey
    }
  | { type: 'role-changed'; accountId: string; role: MemberRole; details: boolean }
  | { type: 'member-removed'; accountId: string }
  | { type: 'key-rotated'; treeKey: TreeKey; detailsKey: TreeKey; cutoffs: readonly Cutoff[] }
  | { type: 'device-revoked'; accountId: string; deviceId: string; devicePublicKey: Uint8Array }
  // From a fresh scan of the person's new identity QR, never from a server update.
  | { type: 'identity-changed'; identity: VerifiedIdentity }
  // The signing owner's own new identity.
  | { type: 'identity-changed'; accountId: string; own: Identity }

function commitments(treeId: string, treeKey: TreeKey, detailsKey: TreeKey) {
  if (
    treeKey.treeId !== treeId ||
    detailsKey.treeId !== treeId ||
    treeKey.scope !== 'main' ||
    detailsKey.scope !== 'details' ||
    treeKey.epoch !== detailsKey.epoch
  ) {
    fail('invalid-argument', 'keys must be the main and details keys of one tree and epoch')
  }
  return {
    commitment: treeKeyCommitment(treeKey),
    detailsCommitment: treeKeyCommitment(detailsKey),
  }
}

function subjectOf(identity: VerifiedIdentity, treeId: string) {
  // Otherwise another tree's owners could choose someone's keys in this one.
  assertForTree(identity, treeId)
  const { accountId, signPublicKey, boxPublicKey } = identity
  return { accountId, signPublicKey, boxPublicKey }
}

function toEvent(treeId: string, input: NewLogEvent): LogEvent {
  switch (input.type) {
    case 'tree-created': {
      const { signPublicKey, boxPublicKey } = input.owner
      if (input.treeKey.epoch !== 1) fail('invalid-argument', 'a tree starts at epoch 1')
      return {
        type: input.type,
        accountId: input.accountId,
        signPublicKey,
        boxPublicKey,
        ...commitments(treeId, input.treeKey, input.detailsKey),
      }
    }
    case 'member-added':
      return {
        type: input.type,
        ...subjectOf(input.member, treeId),
        role: input.role,
        details: input.details,
        epoch: input.treeKey.epoch,
        ...commitments(treeId, input.treeKey, input.detailsKey),
      }
    case 'key-rotated':
      return {
        type: input.type,
        epoch: input.treeKey.epoch,
        cutoffs: [...input.cutoffs],
        ...commitments(treeId, input.treeKey, input.detailsKey),
      }
    case 'identity-changed': {
      if (!('own' in input)) return { type: input.type, ...subjectOf(input.identity, treeId) }
      const { signPublicKey, boxPublicKey } = input.own
      return { type: input.type, accountId: input.accountId, signPublicKey, boxPublicKey }
    }
    default:
      return input
  }
}

// Signs one entry with the owner's device key. `after` is the head it follows (view.head, or
// logHeadOf the previous entry of the same batch).
export function createLogEntry(options: {
  treeId: string
  after: LogHead | undefined
  deviceKey: DeviceKey
  certificate: Uint8Array
  at: number
  event: NewLogEvent
}): Uint8Array {
  const { treeId, after, deviceKey, certificate, at, event } = options
  assertId(treeId, 'treeId')
  // `own` skips the verified-identity check, so it may only ever be about the signer.
  if ('own' in event && certificateAccount(certificate) !== event.accountId) {
    fail('invalid-argument', 'only the signer records their own identity this way')
  }
  const body = encodeLogBody({
    treeId,
    seq: after === undefined ? 0 : after.seq + 1,
    prevHash: after === undefined ? GENESIS_PREV_HASH : after.hash,
    at,
    certificate,
    event: toEvent(treeId, event),
  })
  return concat(body, signAsDevice(deviceKey, ReservedSignPurpose.membership, body))
}

// --- Reading ----------------------------------------------------------------------------------

export interface Member {
  accountId: string
  role: MemberRole
  details: boolean
  identity: VerifiedIdentity
}

export interface EpochGrant {
  // The most the account held during the epoch. Every reduction starts a new epoch.
  role: MemberRole
  details: boolean
  // The identity signing key in force during the epoch.
  signPublicKey: Uint8Array
}

interface MemberState {
  role: MemberRole
  details: boolean
  signPublicKey: Uint8Array
  boxPublicKey: Uint8Array
}

interface LogState {
  treeId: string
  head: LogHead
  epoch: number
  members: Map<string, MemberState>
  // Per epoch, the grant of each account that held one.
  grants: Map<number, Map<string, EpochGrant>>
  commitments: Map<number, { main: Uint8Array; details: Uint8Array }>
  // Per closed epoch, the last accepted envelope by `${device key}/${kind}`.
  cutoffs: Map<number, Map<string, Cutoff>>
  // First epoch from which a device (by key, and by account and device id) writes nothing.
  revoked: Map<string, number>
  hashes: Uint8Array[]
  // Every time an account's keys differed from the ones last recorded for it.
  identityChanges: IdentityChange[]
}

// Tell every member, and ask them to compare safety codes with this person again.
export interface IdentityChange {
  seq: number
  accountId: string
  // The owner who recorded it.
  byAccountId: string
  previousSafetyCode: string
  safetyCode: string
}

const streamSlot = (devicePublicKey: Uint8Array, kind: EnvelopeKind): string =>
  `${toBase64Url(devicePublicKey)}/${kind}`

const copyCutoff = (cutoff: Cutoff): Cutoff => ({
  ...cutoff,
  devicePublicKey: new Uint8Array(cutoff.devicePublicKey),
  hash: new Uint8Array(cutoff.hash),
})

const deviceSlot = (accountId: string, deviceId: string): string => `${accountId}/${deviceId}`

export class MembershipView {
  readonly #state: LogState

  constructor(token: typeof INTERNAL, state: LogState) {
    if (token !== INTERNAL) fail('invalid-argument', 'views are made by replayMembershipLog only')
    this.#state = state
  }

  get treeId(): string {
    return this.#state.treeId
  }

  // Remember it (in the vault): the next replay must extend it.
  get head(): LogHead {
    const { seq, hash } = this.#state.head
    return { seq, hash: new Uint8Array(hash) }
  }

  get epoch(): number {
    return this.#state.epoch
  }

  member(accountId: string): Member | undefined {
    const state = this.#state.members.get(accountId)
    if (state === undefined) return undefined
    const identity = new VerifiedIdentity(
      INTERNAL,
      'membership-log',
      accountId,
      state.signPublicKey,
      state.boxPublicKey,
      this.#state.treeId,
    )
    return { accountId, role: state.role, details: state.details, identity }
  }

  members(): Member[] {
    return [...this.#state.members.keys()].map((accountId) => this.member(accountId)!)
  }

  // Who the current key of a scope is wrapped to: the only recipient list to rotate to.
  recipients(scope: KeyScope): VerifiedIdentity[] {
    return this.members()
      .filter((member) => scope === 'main' || member.details)
      .map((member) => member.identity)
  }

  // The identity changes recorded after `since`, the head the app last showed them up to.
  identityChanges(since?: LogHead): IdentityChange[] {
    return this.#state.identityChanges
      .filter((change) => since === undefined || change.seq > since.seq)
      .map((change) => ({ ...change }))
  }

  // The getters below return copies, so that a caller cannot edit what the log said.
  commitment(epoch: number, scope: KeyScope): Uint8Array | undefined {
    const commitment = this.#state.commitments.get(epoch)?.[scope]
    return commitment && new Uint8Array(commitment)
  }

  grant(accountId: string, epoch: number): EpochGrant | undefined {
    const grant = this.#state.grants.get(epoch)?.get(accountId)
    return grant && { ...grant, signPublicKey: new Uint8Array(grant.signPublicKey) }
  }

  // The last envelope accepted from a device in a closed epoch. Undefined means nothing.
  cutoff(epoch: number, devicePublicKey: Uint8Array, kind: EnvelopeKind): Cutoff | undefined {
    const cutoff = this.#state.cutoffs.get(epoch)?.get(streamSlot(devicePublicKey, kind))
    return cutoff && copyCutoff(cutoff)
  }

  // Every cutoff of every closed epoch.
  cutoffs(): (Cutoff & { epoch: number })[] {
    return [...this.#state.cutoffs].flatMap(([epoch, cutoffs]) =>
      [...cutoffs.values()].map((cutoff) => ({ epoch, ...copyCutoff(cutoff) })),
    )
  }

  // Where a stream stood when the last epoch before `epoch` that it wrote in was closed. Everything
  // sealed in `epoch` comes after it.
  floor(epoch: number, devicePublicKey: Uint8Array, kind: EnvelopeKind): ChainPosition {
    const slot = streamSlot(devicePublicKey, kind)
    for (let closed = epoch - 1; closed >= 1; closed--) {
      const cutoff = this.#state.cutoffs.get(closed)?.get(slot)
      if (cutoff !== undefined) return copyCutoff(cutoff)
    }
    return { counter: CHAIN_START.counter, hash: new Uint8Array(32) }
  }

  isRevoked(
    device: { accountId: string; deviceId: string; devicePublicKey: Uint8Array },
    epoch: number,
  ): boolean {
    const { revoked } = this.#state
    return [
      revoked.get(toBase64Url(device.devicePublicKey)),
      revoked.get(deviceSlot(device.accountId, device.deviceId)),
    ].some((from) => from !== undefined && epoch >= from)
  }

  hashAt(seq: number): Uint8Array | undefined {
    const hash = this.#state.hashes[seq]
    return hash && new Uint8Array(hash)
  }
}

// Which of the account's identities a tree records, so that a device keeps using the old one there
// until the tree's log shows the new one. Undefined: not a member, or keys that are not theirs.
export function identityForTree<T extends PublicIdentity>(
  view: MembershipView,
  accountId: string,
  identities: readonly T[],
): T | undefined {
  const member = view.member(accountId)
  return member && identities.find((one) => member.identity.sameKeys(one))
}

// Splits replaced identities into those some tree still records and those no tree does. Pass the
// views of EVERY tree the account is in: a secret dropped too early locks the person out of a tree.
export function retireMovedIdentities(options: {
  accountId: string
  previous: readonly Identity[]
  retired: readonly PublicIdentity[]
  views: readonly MembershipView[]
}): { previous: Identity[]; retired: PublicIdentity[] } {
  const { accountId, previous, views } = options
  const needed = new Set(views.map((view) => identityForTree(view, accountId, previous)))
  return {
    previous: previous.filter((identity) => needed.has(identity)),
    retired: [
      ...options.retired,
      ...previous
        .filter((identity) => !needed.has(identity))
        .map(({ signPublicKey, boxPublicKey }) => ({ signPublicKey, boxPublicKey })),
    ],
  }
}

// Who is reading: the account and every identity it has had (the key bundle's current, previous
// and retired ones). A log that records any other keys for the account is refused outright, since
// whoever holds those keys receives the account's tree keys and can write under its name.
export interface LogReader {
  accountId: string
  identities: readonly PublicIdentity[]
}

// Why the reader believes this log is the tree's real one. A server can write a well-formed log of
// its own, so a log is never accepted on its own word.
export type LogAnchor =
  // The reader created the tree. After the first read, `head` is the one in the vault.
  | { type: 'created-by-me'; head?: LogHead }
  // The reader's vault holds the head it saw last (also how a second device gets its anchor), or
  // the reader came by a view-only link, whose encrypted payload carries the head.
  | { type: 'known'; head: LogHead }
  // First read after joining: the log must hold the head the inviter had seen, with the inviter in
  // it as an editor or owner, and add the reader after it. Both come from the invite payload. Only
  // owners can add, and the head fixes everything before it.
  | { type: 'invite'; head: LogHead; inviter: { accountId: string; signPublicKey: Uint8Array } }

const sameKeys = (a: PublicIdentity, b: PublicIdentity): boolean =>
  equalBytes(a.signPublicKey, b.signPublicKey) && equalBytes(a.boxPublicKey, b.boxPublicKey)

const bad = (detail: string): never => fail('bad-log', detail)

// Verifies every entry and returns what the log says. Throws `bad-log` (or `bad-signature`) if any
// rule is broken, `mismatch` if it records keys for the reader that were never theirs, and `fork`
// if it does not extend what the reader already trusts: keep the last good view and warn.
export async function replayMembershipLog(
  entries: readonly Uint8Array[],
  // `me` is null only for someone reading by a view-only link, who has no account.
  options: { treeId: string; anchor: LogAnchor; me: LogReader | null },
): Promise<MembershipView> {
  const { treeId, anchor, me } = options
  if (me === null && anchor.type !== 'known') fail('invalid-argument', 'who is reading?')
  if (entries.length === 0) bad('empty log')
  const state: LogState = {
    treeId,
    head: { seq: -1, hash: GENESIS_PREV_HASH },
    epoch: 1,
    members: new Map(),
    grants: new Map(),
    commitments: new Map(),
    cutoffs: new Map(),
    revoked: new Map(),
    hashes: [],
    identityChanges: [],
  }
  // The keys last recorded for each account, kept after removal.
  const recorded = new Map<string, PublicIdentity>()
  let creator: ({ accountId: string } & PublicIdentity) | undefined
  // The newest cutoff counter of each stream, over all epochs.
  const closedCounters = new Map<string, number>()
  // Changes that took something away and still wait for their key rotation.
  let rotationPending = false
  // The inviter was an editor or owner at the head they sent, and the reader was added after it.
  let inviterAtHead = false
  let addedAfterHead = false

  const grantNow = (accountId: string, member: MemberState): void => {
    const epoch = state.grants.get(state.epoch)!
    const held = epoch.get(accountId)
    const role =
      held !== undefined && ROLE_CODES[held.role] > ROLE_CODES[member.role]
        ? held.role
        : member.role
    epoch.set(accountId, {
      role,
      details: member.details || held?.details === true,
      signPublicKey: held?.signPublicKey ?? member.signPublicKey,
    })
  }

  // Called for every event that gives an account its keys.
  const recordKeys = (
    seq: number,
    byAccountId: string,
    subject: { accountId: string } & PublicIdentity,
  ): void => {
    const { accountId } = subject
    if (me?.accountId === accountId && !me.identities.some((one) => sameKeys(one, subject))) {
      fail('mismatch', 'the log records keys that are not mine')
    }
    const last = recorded.get(accountId)
    if (last !== undefined && !sameKeys(last, subject)) {
      state.identityChanges.push({
        seq,
        accountId,
        byAccountId,
        previousSafetyCode: safetyCode(last.signPublicKey, last.boxPublicKey),
        safetyCode: safetyCode(subject.signPublicKey, subject.boxPublicKey),
      })
    }
    recorded.set(accountId, subject)
  }

  for (const [index, entry] of entries.entries()) {
    const parsed = parseLogEntry(entry)
    const { event } = parsed
    if (parsed.treeId !== treeId) bad('entry of another tree')
    if (parsed.seq !== index) bad('sequence')
    if (!equalBytes(parsed.prevHash, state.head.hash)) bad('broken chain')
    if ((index === 0) !== (event.type === 'tree-created')) bad('tree-created must come first, once')

    // Who signed it, and with what right.
    let signerAccountId: string
    let signerIdentityKey: Uint8Array
    if (event.type === 'tree-created') {
      signerAccountId = event.accountId
      signerIdentityKey = event.signPublicKey
    } else {
      signerAccountId = certificateAccount(parsed.certificate)
      const signer = state.members.get(signerAccountId)
      if (signer?.role !== 'owner') return bad('signer is not an owner')
      signerIdentityKey = signer.signPublicKey
    }
    const certificate = verifyDeviceCertificate(parsed.certificate, signerIdentityKey)
    if (certificate.accountId !== signerAccountId) bad('signer certificate')
    const { devicePublicKey, deviceId } = certificate
    if (
      state.revoked.has(toBase64Url(devicePublicKey)) ||
      state.revoked.has(deviceSlot(signerAccountId, deviceId))
    ) {
      bad('signer device is revoked')
    }
    if (!verifyDetached(parsed.signature, parsed.signingMessage, devicePublicKey)) {
      fail('bad-signature', 'log entry')
    }

    if (rotationPending && (event.type === 'tree-created' || event.type === 'member-added')) {
      bad('a key rotation must come first')
    }

    switch (event.type) {
      case 'tree-created': {
        creator = event
        recordKeys(index, signerAccountId, event)
        const member: MemberState = {
          role: 'owner',
          details: true,
          signPublicKey: event.signPublicKey,
          boxPublicKey: event.boxPublicKey,
        }
        state.members.set(event.accountId, member)
        state.commitments.set(1, {
          main: event.commitment,
          details: event.detailsCommitment,
        })
        state.grants.set(1, new Map())
        grantNow(event.accountId, member)
        break
      }
      case 'member-added': {
        if (state.members.has(event.accountId)) bad('already a member')
        if (event.role === 'owner' && !event.details) bad('owners hold the details key')
        const current = state.commitments.get(state.epoch)!
        if (
          event.epoch !== state.epoch ||
          !equalBytes(event.commitment, current.main) ||
          !equalBytes(event.detailsCommitment, current.details)
        ) {
          bad('commitment of another key')
        }
        const member: MemberState = {
          role: event.role,
          details: event.details,
          signPublicKey: event.signPublicKey,
          boxPublicKey: event.boxPublicKey,
        }
        state.members.set(event.accountId, member)
        grantNow(event.accountId, member)
        recordKeys(index, signerAccountId, event)
        if (anchor.type === 'invite' && event.accountId === me?.accountId) {
          addedAfterHead ||= index > anchor.head.seq
        }
        break
      }
      case 'role-changed': {
        const member = state.members.get(event.accountId)
        if (member === undefined) return bad('not a member')
        if (event.role === 'owner' && !event.details) bad('owners hold the details key')
        if (member.role === event.role && member.details === event.details) bad('no change')
        const reduced =
          ROLE_CODES[event.role] < ROLE_CODES[member.role] || (member.details && !event.details)
        if (reduced && event.accountId === signerAccountId) bad('another owner must do this')
        if (!reduced && rotationPending) bad('a key rotation must come first')
        member.role = event.role
        member.details = event.details
        if (reduced) rotationPending = true
        else grantNow(event.accountId, member)
        break
      }
      case 'member-removed': {
        if (event.accountId === signerAccountId) bad('another owner must do this')
        if (!state.members.delete(event.accountId)) bad('not a member')
        rotationPending = true
        break
      }
      case 'device-revoked': {
        if (!state.members.has(event.accountId)) bad('not a member')
        if (equalBytes(event.devicePublicKey, devicePublicKey)) bad('a device cannot revoke itself')
        const target = deviceSlot(event.accountId, event.deviceId)
        if (target === deviceSlot(signerAccountId, deviceId)) bad('a device cannot revoke itself')
        // Refused as a signer at once, and as an author from the next epoch.
        for (const slot of [toBase64Url(event.devicePublicKey), target]) {
          if (!state.revoked.has(slot)) state.revoked.set(slot, state.epoch + 1)
        }
        rotationPending = true
        break
      }
      case 'identity-changed': {
        const member = state.members.get(event.accountId)
        if (member === undefined) return bad('not a member')
        if (equalBytes(member.signPublicKey, event.signPublicKey)) bad('no change')
        member.signPublicKey = event.signPublicKey
        member.boxPublicKey = event.boxPublicKey
        recordKeys(index, signerAccountId, event)
        rotationPending = true
        break
      }
      case 'key-rotated': {
        if (event.epoch !== state.epoch + 1) bad('epochs are consecutive')
        const cutoffs = new Map<string, Cutoff>()
        for (const cutoff of event.cutoffs) {
          const slot = streamSlot(cutoff.devicePublicKey, cutoff.kind)
          if (cutoffs.has(slot)) bad('duplicate cutoff')
          // A stream only moves forward.
          if (cutoff.counter <= (closedCounters.get(slot) ?? 0)) bad('cutoff goes back')
          closedCounters.set(slot, cutoff.counter)
          cutoffs.set(slot, cutoff)
        }
        state.cutoffs.set(state.epoch, cutoffs)
        state.epoch = event.epoch
        state.commitments.set(event.epoch, {
          main: event.commitment,
          details: event.detailsCommitment,
        })
        state.grants.set(event.epoch, new Map())
        for (const [accountId, member] of state.members) grantNow(accountId, member)
        rotationPending = false
        break
      }
    }
    state.head = { seq: index, hash: await logEntryHash(entry) }
    state.hashes.push(state.head.hash)
    if (anchor.type === 'invite' && index === anchor.head.seq) {
      const inviter = state.members.get(anchor.inviter.accountId)
      inviterAtHead =
        inviter !== undefined &&
        inviter.role !== 'viewer' &&
        equalBytes(inviter.signPublicKey, anchor.inviter.signPublicKey)
    }
  }

  // A log cut off between a removal and its rotation is incomplete, not a smaller log.
  if (rotationPending) bad('a removal without its key rotation')
  assertAnchor(state, anchor, { me, creator, invited: inviterAtHead && addedAfterHead })
  return new MembershipView(INTERNAL, state)
}

// The account that claims to have signed; verifyDeviceCertificate then checks the claim.
function certificateAccount(certificate: Uint8Array): string {
  return parseDeviceCertificate(certificate).accountId
}

function assertAnchor(
  state: LogState,
  anchor: LogAnchor,
  read: {
    me: LogReader | null
    // The subject of entry 0, who signed it.
    creator: ({ accountId: string } & PublicIdentity) | undefined
    invited: boolean
  },
): void {
  const holds = ({ seq, hash }: LogHead): void => {
    const at = state.hashes[seq]
    if (at === undefined || !equalBytes(at, hash)) fail('fork', 'the log lost or changed history')
  }
  switch (anchor.type) {
    case 'known':
      holds(anchor.head)
      break
    case 'created-by-me':
      // Entry 0 carries a signature under its subject's identity, so only the creator can have
      // made it. Being listed as an owner later proves nothing: anyone can add anyone. Its keys
      // were already checked against the reader's.
      if (read.creator?.accountId !== read.me?.accountId) fail('fork', 'not the tree I created')
      if (anchor.head !== undefined) holds(anchor.head)
      break
    case 'invite':
      holds(anchor.head)
      if (!read.invited) fail('fork', 'not the tree I was invited to')
      break
  }
}
