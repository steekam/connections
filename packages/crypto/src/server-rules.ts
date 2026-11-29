// What the sync server checks beyond a single push (data-schema §2.4 and §2.6). Pure code, no
// libsodium and no secrets: re-exported by `@tawi/crypto/wire`. WP-09 builds the Durable Object on
// these.
import { Writer, toBase64Url } from './codec'
import { ReservedSignPurpose, signingMessage } from './formats'
import {
  type Cutoff,
  type EnvelopeKind,
  type MemberRole,
  parseLogEntry,
  sameBytes,
} from './log-wire'

export type RotationRejection = 'unseen-envelopes' | 'unknown-cutoff' | 'omitted-stream'

export interface StreamName {
  devicePublicKey: Uint8Array
  kind: EnvelopeKind
}

const streamId = ({ devicePublicKey, kind }: StreamName): string =>
  `${toBase64Url(devicePublicKey)}/${kind}`

// The streams a rotation would leave work behind in, without saying so (review 3, H1): readers
// refuse everything past a cutoff, and everything of a stream that has none. `heads` is the newest
// stored envelope of every stream that has one in the epoch being closed.
export function omittedStreams(
  rotation: { cutoffs: readonly Cutoff[]; dropped: readonly StreamName[] },
  heads: readonly Cutoff[],
): StreamName[] {
  const cutoffs = new Map(rotation.cutoffs.map((cutoff) => [streamId(cutoff), cutoff]))
  const dropped = new Set(rotation.dropped.map(streamId))
  return heads
    .filter((head) => {
      const cutoff = cutoffs.get(streamId(head))
      const kept = cutoff?.counter === head.counter && sameBytes(cutoff.hash, head.hash)
      return !kept && !dropped.has(streamId(head))
    })
    .map(({ devicePublicKey, kind }) => ({ devicePublicKey, kind }))
}

// Before the Durable Object applies a rotation. The caller holds pushes back from this check until
// the rotation is committed or refused.
export function checkRotation(
  rotation: {
    // The last sequence number the rotating owner had processed.
    seenSeq: number
    // From the `key rotated` entry.
    cutoffs: readonly Cutoff[]
    // Streams the owner was shown and chose to leave behind, wholly or past the cutoff: for
    // example one holding an envelope nobody can read, which would otherwise block a removal.
    dropped: readonly StreamName[]
  },
  stored: {
    // The last sequence number the server has assigned in this tree.
    lastSeq: number
    // The epoch being closed.
    epoch: number
    // The newest stored envelope of every stream that has one in that epoch.
    heads: readonly Cutoff[]
    // The stored envelope with this counter, if any.
    envelopeAt(
      devicePublicKey: Uint8Array,
      kind: EnvelopeKind,
      counter: number,
    ): { epoch: number; hash: Uint8Array } | undefined
  },
): RotationRejection | undefined {
  // Anything accepted after the owner last looked would be cut off without anyone seeing it.
  if (rotation.seenSeq !== stored.lastSeq) return 'unseen-envelopes'
  // A cutoff that names no stored envelope would make readers hold that stream for good.
  for (const { devicePublicKey, kind, counter, hash } of rotation.cutoffs) {
    const envelope = stored.envelopeAt(devicePublicKey, kind, counter)
    if (envelope?.epoch !== stored.epoch || !sameBytes(envelope.hash, hash)) return 'unknown-cutoff'
  }
  if (omittedStreams(rotation, stored.heads).length > 0) return 'omitted-stream'
  return undefined
}

// --- A member being removed cannot delay their removal (review 3, L4) --------------------------

// How long a hold lasts when the rotation that placed it was refused.
export const ROTATION_HOLD_MS = 2 * 60 * 1000

export interface RotationHolds {
  accountIds: string[]
  devicePublicKeys: Uint8Array[]
}

// Whom a rotation request takes something from. The Durable Object refuses their pushes from the
// moment it has the request, before it compares `seenSeq`, so that they cannot keep moving it.
// Pass only entries whose signer the Worker has verified to be an owner (checkLogAppend and the
// signatures), or anyone could hold anyone.
export function rotationHolds(logEntries: readonly Uint8Array[]): RotationHolds {
  const holds: RotationHolds = { accountIds: [], devicePublicKeys: [] }
  for (const { event } of logEntries.map(parseLogEntry)) {
    if (event.type === 'member-removed' || event.type === 'role-changed') {
      holds.accountIds.push(event.accountId)
    } else if (event.type === 'device-revoked') {
      holds.devicePublicKeys.push(event.devicePublicKey)
    }
  }
  return holds
}

export function heldByRotation(
  holds: RotationHolds,
  pusher: { accountId: string; devicePublicKey: Uint8Array },
): boolean {
  return (
    holds.accountIds.includes(pusher.accountId) ||
    holds.devicePublicKeys.some((key) => sameBytes(key, pusher.devicePublicKey))
  )
}

// --- Registering devices and certificates (review 3, M1) ---------------------------------------

export type RegistrationRejection =
  | 'not-your-account'
  | 'device-taken'
  | 'key-taken'
  | 'revoked'
  | 'unknown-device'

export interface RegisteredDevice {
  accountId: string
  deviceId: string
  devicePublicKey: Uint8Array
  revoked: boolean
}

// For `enrol` and `certify`: nobody may certify or register another account's device, or its key
// under another id. The caller also verifies the certificate's signature and unique-indexes the
// device key, so that two requests at once cannot both take it.
export function checkDeviceRegistration(
  action: 'enrol' | 'certify',
  request: {
    sessionAccountId: string
    // From parseDeviceCertificate.
    certificate: { accountId: string; deviceId: string; devicePublicKey: Uint8Array }
  },
  registered: {
    // The device with the certificate's id, if any.
    byId: RegisteredDevice | undefined
    // The device with the certificate's key, if any.
    byKey: RegisteredDevice | undefined
  },
): RegistrationRejection | undefined {
  const { sessionAccountId, certificate } = request
  const { byId, byKey } = registered
  if (certificate.accountId !== sessionAccountId) return 'not-your-account'
  if (
    byKey !== undefined &&
    (byKey.accountId !== sessionAccountId || byKey.deviceId !== certificate.deviceId)
  ) {
    return 'key-taken'
  }
  if (
    byId !== undefined &&
    (byId.accountId !== sessionAccountId ||
      !sameBytes(byId.devicePublicKey, certificate.devicePublicKey))
  ) {
    return 'device-taken'
  }
  if (byId?.revoked === true || byKey?.revoked === true) return 'revoked'
  if (action === 'certify' && byId === undefined) return 'unknown-device'
  return undefined
}

// --- Invites -----------------------------------------------------------------------------------

// Pilot: only owners invite. Editor invites (brief 30) come after the pilot.
export function mayCreateInvite(role: MemberRole): boolean {
  return role === 'owner'
}

// --- Replacing the master key (review 3, M5) ---------------------------------------------------

export interface MasterKeyRotationRequest {
  keyBundleVer: number
  keyBundle: Uint8Array
  signPk: Uint8Array
  boxPk: Uint8Array
  deviceCertificate: Uint8Array
  password?: {
    kdfSalt: Uint8Array
    kdfOpslimit: number
    kdfMemlimit: number
    authKey: Uint8Array
    wrappedUmk: Uint8Array
  }
  passkeys: readonly { credentialId: Uint8Array; wrappedUmk: Uint8Array }[]
  recoveryKit?: { kitId: Uint8Array; authKey: Uint8Array; wrappedUmk: Uint8Array }
}

// What the signature by the identity key the account has NOW covers: every field of the request
// but the fresh proof (FORMATS.md §4). The Worker verifies it with `accounts.sign_pk`.
export function masterKeyRotationMessage(
  accountId: string,
  request: MasterKeyRotationRequest,
): Uint8Array {
  const { password, passkeys, recoveryKit } = request
  const writer = new Writer()
    .id(accountId, 'accountId')
    .u32(request.keyBundleVer)
    .bytes32(request.keyBundle)
    .bytes32(request.signPk)
    .bytes32(request.boxPk)
    .bytes32(request.deviceCertificate)
    .u8(password === undefined ? 0 : 1)
  if (password !== undefined) {
    writer
      .bytes32(password.kdfSalt)
      .u32(password.kdfOpslimit)
      .u64(password.kdfMemlimit)
      .bytes32(password.authKey)
      .bytes32(password.wrappedUmk)
  }
  writer.u32(passkeys.length)
  for (const { credentialId, wrappedUmk } of passkeys) {
    writer.bytes32(credentialId).bytes32(wrappedUmk)
  }
  writer.u8(recoveryKit === undefined ? 0 : 1)
  if (recoveryKit !== undefined) {
    writer.bytes32(recoveryKit.kitId).bytes32(recoveryKit.authKey).bytes32(recoveryKit.wrappedUmk)
  }
  return signingMessage(ReservedSignPurpose.masterKeyRotation, writer.finish())
}

export const TRUSTEE_CANCELLATIONS = 2

// Whether a trusted-relative recovery request is cancelled. Any device of the account stops it
// alone; trustees need two, so that one faulty or coerced trustee cannot block recovery for good.
export function recoveryCancelled(cancellations: {
  byAccountDevice: boolean
  // Trustees of the request's set who cancelled.
  trusteeIds: readonly string[]
}): boolean {
  const { byAccountDevice, trusteeIds } = cancellations
  return byAccountDevice || new Set(trusteeIds).size >= TRUSTEE_CANCELLATIONS
}

export interface StoredEnvelope {
  seq: number
  kind: EnvelopeKind
  // Any stable name for the signing device.
  device: string
  counter: number
}

export interface StoredSnapshot {
  kind: 'snapshot' | 'details-snapshot'
  coversSeq: number
  receivedAt: number
  // The account that pushed it was an owner when the server accepted it.
  byOwner: boolean
}

export const UPDATE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

// The updates the server may delete. Only an owner's snapshot lets anything go: an editor's could
// drop another member's words and have the originals pruned. The newest envelope of every stream
// stays, so that an owner can always record where each stream ends. Inbox items never go.
export function prunableUpdates(
  envelopes: readonly StoredEnvelope[],
  snapshots: readonly StoredSnapshot[],
  now: number,
): number[] {
  const bound = (kind: StoredSnapshot['kind']): number =>
    Math.max(
      0,
      ...snapshots
        .filter((s) => s.kind === kind && s.byOwner && now - s.receivedAt >= UPDATE_RETENTION_MS)
        .map((s) => s.coversSeq),
    )
  const bounds = new Map<EnvelopeKind, number>([
    ['update', bound('snapshot')],
    ['details-update', bound('details-snapshot')],
  ])
  const newest = new Map<string, number>()
  for (const { kind, device, counter } of envelopes) {
    const stream = `${device}/${kind}`
    newest.set(stream, Math.max(counter, newest.get(stream) ?? 0))
  }
  return envelopes
    .filter(
      ({ seq, kind, device, counter }) =>
        seq <= (bounds.get(kind) ?? 0) && counter < newest.get(`${device}/${kind}`)!,
    )
    .map(({ seq }) => seq)
}
