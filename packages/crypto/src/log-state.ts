// The rules of the membership log (crypto-design §6), as one state machine that readers
// (membership.ts) and the sync server (`checkLogAppend` in wire.ts) both run, so that the server
// stores nothing a reader would refuse (review 3, M3). Pure code: no libsodium, no secrets. It
// checks no signature; callers verify the signer's certificate and the entry.
import { toBase64Url } from './codec'
import {
  type Cutoff,
  type EnvelopeKind,
  GENESIS_PREV_HASH,
  type LogEvent,
  type MemberRole,
  type ParsedLogEntry,
  ROLE_CODES,
  sameBytes,
} from './log-wire'

export interface LogRules {
  // Whether `identity changed` entries are allowed. Off in the pilot: to give someone new keys,
  // an owner removes them and invites them again.
  identityChange: boolean
}

export const PILOT_LOG_RULES: Readonly<LogRules> = Object.freeze({ identityChange: false })

export interface LogHead {
  seq: number
  hash: Uint8Array
}

export interface EpochGrant {
  // The most the account held during the epoch. Every reduction starts a new epoch.
  role: MemberRole
  details: boolean
  // The identity signing key in force during the epoch.
  signPublicKey: Uint8Array
}

export interface MemberState {
  role: MemberRole
  details: boolean
  signPublicKey: Uint8Array
  boxPublicKey: Uint8Array
}

export interface LogState {
  treeId: string
  head: LogHead
  epoch: number
  members: Map<string, MemberState>
  // Per epoch, the grant of each account that held one.
  grants: Map<number, Map<string, EpochGrant>>
  commitments: Map<number, { main: Uint8Array; details: Uint8Array }>
  // Per closed epoch, the last accepted envelope by `${device key}/${kind}`.
  cutoffs: Map<number, Map<string, Cutoff>>
  // The newest cutoff counter of each stream, over all epochs.
  closedCounters: Map<string, number>
  // First epoch from which a device (by key, and by account and device id) writes nothing.
  revoked: Map<string, number>
  // Changes that took something away and still wait for their key rotation. A log that ends like
  // this is incomplete.
  rotationPending: boolean
}

export const newLogState = (treeId: string): LogState => ({
  treeId,
  head: { seq: -1, hash: GENESIS_PREV_HASH },
  epoch: 1,
  members: new Map(),
  grants: new Map(),
  commitments: new Map(),
  cutoffs: new Map(),
  closedCounters: new Map(),
  revoked: new Map(),
  rotationPending: false,
})

export const streamSlot = (devicePublicKey: Uint8Array, kind: EnvelopeKind): string =>
  `${toBase64Url(devicePublicKey)}/${kind}`

export const deviceSlot = (accountId: string, deviceId: string): string =>
  `${accountId}/${deviceId}`

export type LogRejection = 'wrong-stream' | 'position' | 'not-an-owner' | 'revoked' | 'rule'

export interface LogRefusal {
  rejection: LogRejection
  detail: string
}

const no = (rejection: LogRejection, detail: string): LogRefusal => ({ rejection, detail })

// What the certificate inside an entry names (parseDeviceCertificate).
export interface EntrySigner {
  accountId: string
  deviceId: string
  devicePublicKey: Uint8Array
}

// Whether the entry is next in this log and signed by someone who may sign it. Returns the
// identity key the signer's certificate must verify under.
export function checkLogEntry(
  state: LogState,
  parsed: ParsedLogEntry,
  signer: EntrySigner,
): LogRefusal | { identityKey: Uint8Array } {
  const { event } = parsed
  if (parsed.treeId !== state.treeId) return no('wrong-stream', 'entry of another tree')
  if (parsed.seq !== state.head.seq + 1) return no('position', 'sequence')
  if (!sameBytes(parsed.prevHash, state.head.hash)) return no('position', 'broken chain')
  if ((parsed.seq === 0) !== (event.type === 'tree-created')) {
    return no('position', 'tree-created must come first, once')
  }
  let identityKey: Uint8Array
  if (event.type === 'tree-created') {
    if (event.accountId !== signer.accountId) return no('not-an-owner', 'signer certificate')
    identityKey = event.signPublicKey
  } else {
    // The identity the LOG records for the signer, not the account's current one.
    const member = state.members.get(signer.accountId)
    if (member?.role !== 'owner') return no('not-an-owner', 'signer is not an owner')
    identityKey = member.signPublicKey
  }
  if (
    state.revoked.has(toBase64Url(signer.devicePublicKey)) ||
    state.revoked.has(deviceSlot(signer.accountId, signer.deviceId))
  ) {
    return no('revoked', 'signer device is revoked')
  }
  return { identityKey }
}

function grantNow(state: LogState, accountId: string, member: MemberState): void {
  const epoch = state.grants.get(state.epoch)!
  const held = epoch.get(accountId)
  const role =
    held !== undefined && ROLE_CODES[held.role] > ROLE_CODES[member.role] ? held.role : member.role
  epoch.set(accountId, {
    role,
    details: member.details || held?.details === true,
    signPublicKey: held?.signPublicKey ?? member.signPublicKey,
  })
}

const memberFrom = (
  event: Extract<LogEvent, { signPublicKey: Uint8Array }>,
  role: MemberRole,
  details: boolean,
): MemberState => ({
  role,
  details,
  signPublicKey: event.signPublicKey,
  boxPublicKey: event.boxPublicKey,
})

// Applies an entry that passed checkLogEntry, or says which rule it breaks; the state is then not
// to be used again. The caller moves `head`.
export function applyLogEntry(
  state: LogState,
  parsed: ParsedLogEntry,
  signer: EntrySigner,
  rules: Readonly<LogRules> = PILOT_LOG_RULES,
): LogRefusal | undefined {
  const { event } = parsed
  const bad = (detail: string): LogRefusal => no('rule', detail)
  if (state.rotationPending && event.type === 'member-added') {
    return bad('a key rotation must come first')
  }

  switch (event.type) {
    case 'tree-created': {
      const member = memberFrom(event, 'owner', true)
      state.members.set(event.accountId, member)
      state.commitments.set(1, { main: event.commitment, details: event.detailsCommitment })
      state.grants.set(1, new Map())
      grantNow(state, event.accountId, member)
      break
    }
    case 'member-added': {
      if (state.members.has(event.accountId)) return bad('already a member')
      if (event.role === 'owner' && !event.details) return bad('owners hold the details key')
      const current = state.commitments.get(state.epoch)!
      if (
        event.epoch !== state.epoch ||
        !sameBytes(event.commitment, current.main) ||
        !sameBytes(event.detailsCommitment, current.details)
      ) {
        return bad('commitment of another key')
      }
      const member = memberFrom(event, event.role, event.details)
      state.members.set(event.accountId, member)
      grantNow(state, event.accountId, member)
      break
    }
    case 'role-changed': {
      const member = state.members.get(event.accountId)
      if (member === undefined) return bad('not a member')
      if (event.role === 'owner' && !event.details) return bad('owners hold the details key')
      if (member.role === event.role && member.details === event.details) return bad('no change')
      const reduced =
        ROLE_CODES[event.role] < ROLE_CODES[member.role] || (member.details && !event.details)
      if (reduced && event.accountId === signer.accountId) return bad('another owner must do this')
      if (!reduced && state.rotationPending) return bad('a key rotation must come first')
      member.role = event.role
      member.details = event.details
      if (reduced) state.rotationPending = true
      else grantNow(state, event.accountId, member)
      break
    }
    case 'member-removed': {
      if (event.accountId === signer.accountId) return bad('another owner must do this')
      if (!state.members.delete(event.accountId)) return bad('not a member')
      state.rotationPending = true
      break
    }
    case 'device-revoked': {
      if (!state.members.has(event.accountId)) return bad('not a member')
      const target = deviceSlot(event.accountId, event.deviceId)
      if (
        sameBytes(event.devicePublicKey, signer.devicePublicKey) ||
        target === deviceSlot(signer.accountId, signer.deviceId)
      ) {
        return bad('a device cannot revoke itself')
      }
      // Refused as a signer at once, and as an author from the next epoch.
      for (const slot of [toBase64Url(event.devicePublicKey), target]) {
        if (!state.revoked.has(slot)) state.revoked.set(slot, state.epoch + 1)
      }
      state.rotationPending = true
      break
    }
    case 'identity-changed': {
      if (!rules.identityChange) return bad('identity change is not available')
      const member = state.members.get(event.accountId)
      if (member === undefined) return bad('not a member')
      if (sameBytes(member.signPublicKey, event.signPublicKey)) return bad('no change')
      member.signPublicKey = event.signPublicKey
      member.boxPublicKey = event.boxPublicKey
      state.rotationPending = true
      break
    }
    case 'key-rotated': {
      if (event.epoch !== state.epoch + 1) return bad('epochs are consecutive')
      const cutoffs = new Map<string, Cutoff>()
      for (const cutoff of event.cutoffs) {
        const slot = streamSlot(cutoff.devicePublicKey, cutoff.kind)
        if (cutoffs.has(slot)) return bad('duplicate cutoff')
        // A stream only moves forward.
        if (cutoff.counter <= (state.closedCounters.get(slot) ?? 0)) return bad('cutoff goes back')
        state.closedCounters.set(slot, cutoff.counter)
        cutoffs.set(slot, cutoff)
      }
      state.cutoffs.set(state.epoch, cutoffs)
      state.epoch = event.epoch
      state.commitments.set(event.epoch, {
        main: event.commitment,
        details: event.detailsCommitment,
      })
      state.grants.set(event.epoch, new Map())
      for (const [accountId, member] of state.members) grantNow(state, accountId, member)
      state.rotationPending = false
      break
    }
  }
  return undefined
}
