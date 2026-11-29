// The membership log's byte format (FORMATS.md §4) and the rules about who may write which kind of
// envelope. Pure code, re-exported by `@tawi/crypto/wire`: the Worker parses entries and checks the
// chain with it, and verifies signatures with WebCrypto. No libsodium, no secrets.
import { Reader, Writer, concat } from './codec'
import { fail } from './errors'
import {
  Format,
  ReservedSignPurpose,
  label,
  readPrefix,
  signingMessage,
  writePrefix,
} from './formats'

export type MemberRole = 'viewer' | 'editor' | 'owner'
export type KeyScope = 'main' | 'details'

export type EnvelopeKind =
  | 'update'
  | 'snapshot'
  | 'inbox'
  | 'vault'
  | 'details-update'
  | 'details-snapshot'
  | 'details-inbox'

export const ENVELOPE_KIND_CODES: Record<EnvelopeKind, number> = {
  update: 1,
  snapshot: 2,
  inbox: 3,
  vault: 4,
  'details-update': 5,
  'details-snapshot': 6,
  'details-inbox': 7,
}

export const ENVELOPE_KINDS = new Map<number, EnvelopeKind>(
  Object.entries(ENVELOPE_KIND_CODES).map(([kind, code]) => [code, kind as EnvelopeKind]),
)

// Which key encrypts an envelope of this kind.
export function envelopeScope(kind: EnvelopeKind): KeyScope {
  return kind.startsWith('details-') ? 'details' : 'main'
}

export const ROLE_CODES: Record<MemberRole, number> = { viewer: 1, editor: 2, owner: 3 }

const ROLES = new Map<number, MemberRole>([
  [1, 'viewer'],
  [2, 'editor'],
  [3, 'owner'],
])

// Whether a member may write this kind to a tree. Clients and the sync server apply the same rule.
export function mayWrite(role: MemberRole, details: boolean, kind: EnvelopeKind): boolean {
  if (kind === 'vault') return false
  if (envelopeScope(kind) === 'details' && !details) return false
  return kind === 'inbox' || kind === 'details-inbox' || role !== 'viewer'
}

// ---------------------------------------------------------------------------------------------

export const STREAM_KIND_TREE = 1
const HASH_BYTES = 32
const SIGNATURE_BYTES = 64
const MAX_CERTIFICATE_BYTES = 256
export const MAX_CUTOFFS = 4096
// Room for MAX_CUTOFFS cutoffs of 73 bytes and the rest of the entry. @tawi/api-contract accepts
// the same size.
export const MAX_LOG_ENTRY_BYTES = 320 * 1024

export const GENESIS_PREV_HASH: Uint8Array = new Uint8Array(HASH_BYTES)

// A place in one device's stream of one kind: the counter of an envelope and its hash.
export interface ChainPosition {
  counter: number
  hash: Uint8Array
}

// Before the first envelope: counter 1 carries this hash as `prevHash`.
export const CHAIN_START: Readonly<ChainPosition> = Object.freeze({
  counter: 0,
  hash: new Uint8Array(HASH_BYTES),
})

// The last envelope accepted from this device for this kind in the epoch being closed.
export interface Cutoff extends ChainPosition {
  // The device's signing key, which no two devices share.
  devicePublicKey: Uint8Array
  kind: EnvelopeKind
}

interface Subject {
  accountId: string
  signPublicKey: Uint8Array
  boxPublicKey: Uint8Array
}

interface Commitments {
  commitment: Uint8Array
  detailsCommitment: Uint8Array
}

export type LogEvent =
  | ({ type: 'tree-created' } & Subject & Commitments)
  | ({ type: 'member-added'; role: MemberRole; details: boolean; epoch: number } & Subject &
      Commitments)
  | { type: 'role-changed'; accountId: string; role: MemberRole; details: boolean }
  | { type: 'member-removed'; accountId: string }
  | ({ type: 'key-rotated'; epoch: number; cutoffs: Cutoff[] } & Commitments)
  | { type: 'device-revoked'; accountId: string; deviceId: string; devicePublicKey: Uint8Array }
  | ({ type: 'identity-changed' } & Subject)

const EVENT_CODES: Record<LogEvent['type'], number> = {
  'tree-created': 1,
  'member-added': 2,
  'role-changed': 3,
  'member-removed': 4,
  'key-rotated': 5,
  'device-revoked': 6,
  'identity-changed': 7,
}

function writeSubject(writer: Writer, subject: Subject): void {
  writer
    .id(subject.accountId, 'accountId')
    .fixed(subject.signPublicKey, HASH_BYTES)
    .fixed(subject.boxPublicKey, HASH_BYTES)
}

function readSubject(reader: Reader): Subject {
  return {
    accountId: reader.id(),
    signPublicKey: reader.fixed(HASH_BYTES),
    boxPublicKey: reader.fixed(HASH_BYTES),
  }
}

function writeCommitments(writer: Writer, { commitment, detailsCommitment }: Commitments): void {
  writer.fixed(commitment, HASH_BYTES).fixed(detailsCommitment, HASH_BYTES)
}

function readCommitments(reader: Reader): Commitments {
  return {
    commitment: reader.fixed(HASH_BYTES),
    detailsCommitment: reader.fixed(HASH_BYTES),
  }
}

function writeGrant(writer: Writer, role: MemberRole, details: boolean): void {
  writer.u8(ROLE_CODES[role]).u8(details ? 1 : 0)
}

function readGrant(reader: Reader): { role: MemberRole; details: boolean } {
  const role = ROLES.get(reader.u8())
  const details = reader.u8()
  if (role === undefined || details > 1) return fail('malformed', 'bad role')
  return { role, details: details === 1 }
}

function writeEvent(writer: Writer, event: LogEvent): void {
  switch (event.type) {
    case 'tree-created':
      writeSubject(writer, event)
      writeCommitments(writer, event)
      break
    case 'member-added':
      writeSubject(writer, event)
      writeGrant(writer, event.role, event.details)
      writer.u32(event.epoch)
      writeCommitments(writer, event)
      break
    case 'role-changed':
      writer.id(event.accountId, 'accountId')
      writeGrant(writer, event.role, event.details)
      break
    case 'member-removed':
      writer.id(event.accountId, 'accountId')
      break
    case 'key-rotated':
      if (event.cutoffs.length > MAX_CUTOFFS) fail('invalid-argument', 'too many cutoffs')
      writer.u32(event.epoch)
      writeCommitments(writer, event)
      writer.u32(event.cutoffs.length)
      for (const cutoff of event.cutoffs) {
        writer
          .fixed(cutoff.devicePublicKey, HASH_BYTES)
          .u8(ENVELOPE_KIND_CODES[cutoff.kind])
          .u64(cutoff.counter)
          .fixed(cutoff.hash, HASH_BYTES)
      }
      break
    case 'device-revoked':
      writer
        .id(event.accountId, 'accountId')
        .id(event.deviceId, 'deviceId')
        .fixed(event.devicePublicKey, HASH_BYTES)
      break
    case 'identity-changed':
      writeSubject(writer, event)
      break
  }
}

function readEvent(reader: Reader, code: number): LogEvent {
  switch (code) {
    case 1:
      return { type: 'tree-created', ...readSubject(reader), ...readCommitments(reader) }
    case 2:
      return {
        type: 'member-added',
        ...readSubject(reader),
        ...readGrant(reader),
        epoch: reader.u32(),
        ...readCommitments(reader),
      }
    case 3:
      return { type: 'role-changed', accountId: reader.id(), ...readGrant(reader) }
    case 4:
      return { type: 'member-removed', accountId: reader.id() }
    case 5: {
      const epoch = reader.u32()
      const commitments = readCommitments(reader)
      const count = reader.u32()
      if (count > MAX_CUTOFFS) fail('malformed', 'too many cutoffs')
      const cutoffs: Cutoff[] = []
      for (let i = 0; i < count; i++) {
        const devicePublicKey = reader.fixed(HASH_BYTES)
        const kind = ENVELOPE_KINDS.get(reader.u8())
        if (kind === undefined || kind === 'vault') return fail('malformed', 'bad cutoff kind')
        cutoffs.push({ devicePublicKey, kind, counter: reader.u64(), hash: reader.fixed(32) })
      }
      return { type: 'key-rotated', epoch, ...commitments, cutoffs }
    }
    case 6:
      return {
        type: 'device-revoked',
        accountId: reader.id(),
        deviceId: reader.id(),
        devicePublicKey: reader.fixed(HASH_BYTES),
      }
    case 7:
      return { type: 'identity-changed', ...readSubject(reader) }
    default:
      return fail('malformed', 'unknown log entry type')
  }
}

export interface LogEntryFields {
  treeId: string
  seq: number
  // Hash of the previous entry (logEntryHash), or GENESIS_PREV_HASH.
  prevHash: Uint8Array
  // As claimed by the signer's device. Never authorise on it.
  at: number
  // The signer's device certificate.
  certificate: Uint8Array
  event: LogEvent
}

export function encodeLogBody(fields: LogEntryFields): Uint8Array {
  const writer = writePrefix(new Writer(), Format.logEntry)
    .u8(STREAM_KIND_TREE)
    .id(fields.treeId, 'treeId')
    .u64(fields.seq)
    .fixed(fields.prevHash, HASH_BYTES)
    .u8(EVENT_CODES[fields.event.type])
    .u64(fields.at)
    .bytes32(fields.certificate)
  writeEvent(writer, fields.event)
  return writer.finish()
}

export function logSigningMessage(body: Uint8Array): Uint8Array {
  return signingMessage(ReservedSignPurpose.membership, body)
}

export interface ParsedLogEntry extends LogEntryFields {
  // Verify `signature` over this with the device key inside `certificate`, and the certificate with
  // the signer's account identity key.
  signingMessage: Uint8Array
  signature: Uint8Array
}

// Parses WITHOUT checking any signature or the chain.
export function parseLogEntry(entry: Uint8Array): ParsedLogEntry {
  if (entry.length < SIGNATURE_BYTES) fail('malformed', 'truncated')
  if (entry.length > MAX_LOG_ENTRY_BYTES) fail('malformed', 'entry too long')
  const body = entry.slice(0, entry.length - SIGNATURE_BYTES)
  const reader = new Reader(body)
  readPrefix(reader, Format.logEntry)
  if (reader.u8() !== STREAM_KIND_TREE) fail('unsupported-format', 'stream kind')
  const treeId = reader.id()
  const seq = reader.u64()
  const prevHash = reader.fixed(HASH_BYTES)
  const code = reader.u8()
  const at = reader.u64()
  const certificate = reader.bytes32(MAX_CERTIFICATE_BYTES)
  const event = readEvent(reader, code)
  reader.end()
  return {
    treeId,
    seq,
    prevHash,
    at,
    certificate,
    event,
    signingMessage: logSigningMessage(body),
    signature: entry.slice(entry.length - SIGNATURE_BYTES),
  }
}

// What the next entry carries as `prevHash`. It covers the previous signature too. SHA-256, because
// the Worker checks the chain with WebCrypto.
export async function logEntryHash(entry: Uint8Array): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new Uint8Array(concat(label('log-entry'), entry)),
  )
  return new Uint8Array(digest)
}

// For public values only: not constant time.
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

// What the next envelope of the same stream carries as `prevHash`, computed with WebCrypto for the
// Worker. SHA-512 cut to 32 bytes, because the client computes it synchronously with libsodium,
// whose standard build has SHA-512 and no SHA-256.
export async function envelopeDigest(envelope: Uint8Array): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-512',
    new Uint8Array(concat(label('envelope-hash'), envelope)),
  )
  return new Uint8Array(digest).slice(0, HASH_BYTES)
}

// ---------------------------------------------------------------------------------------------
// The sync server's checks on a pushed envelope, after it has verified the signature with the
// device key on file (crypto-design §6.3).

export type PushRejection =
  | 'rotating'
  | 'held'
  | 'uncertified'
  | 'wrong-stream'
  | 'wrong-device'
  | 'revoked'
  | 'role'
  | 'epoch-stale'
  | 'counter'
  | 'chain'

export function checkEnvelopePush(
  header: {
    kind: EnvelopeKind
    streamId: string
    deviceId: string
    epoch: number
    counter: number
    prevHash: Uint8Array
  },
  expected: {
    treeId: string
    sessionDeviceId: string
    deviceRevoked: boolean
    role: MemberRole
    details: boolean
    currentEpoch: number
    // The newest envelope stored for this (kind, device), or CHAIN_START. After a rotation the
    // server takes the log's cutoff as the newest of a stream that went past it.
    last: ChainPosition
    // A rotation is being applied (data-schema §2.4.1).
    rotating: boolean
    // A rotation that takes something from this account or device is under way or was just
    // refused (heldByRotation).
    held: boolean
    // The device has a certificate under the identity the log records for this account
    // (logMembers). Without one every reader would refuse the envelope.
    certified: boolean
  },
): PushRejection | undefined {
  if (expected.rotating) return 'rotating'
  if (expected.held) return 'held'
  if (header.streamId !== expected.treeId) return 'wrong-stream'
  if (header.deviceId !== expected.sessionDeviceId) return 'wrong-device'
  if (expected.deviceRevoked) return 'revoked'
  if (!expected.certified) return 'uncertified'
  if (!mayWrite(expected.role, expected.details, header.kind)) return 'role'
  if (header.epoch !== expected.currentEpoch) return 'epoch-stale'
  return checkFollows(header, expected.last)
}

function checkFollows(
  header: { counter: number; prevHash: Uint8Array },
  last: ChainPosition,
): 'counter' | 'chain' | undefined {
  if (header.counter !== last.counter + 1) return 'counter'
  if (!sameBytes(header.prevHash, last.hash)) return 'chain'
  return undefined
}

// The same for a record pushed to the account's own vault, which has no membership log.
export function checkVaultPush(
  header: {
    kind: EnvelopeKind
    streamId: string
    deviceId: string
    counter: number
    prevHash: Uint8Array
  },
  expected: {
    accountId: string
    sessionDeviceId: string
    deviceRevoked: boolean
    last: ChainPosition
  },
): PushRejection | undefined {
  if (header.kind !== 'vault' || header.streamId !== expected.accountId) return 'wrong-stream'
  if (header.deviceId !== expected.sessionDeviceId) return 'wrong-device'
  if (expected.deviceRevoked) return 'revoked'
  return checkFollows(header, expected.last)
}
