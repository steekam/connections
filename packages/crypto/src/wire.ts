// Server-safe helpers: parse envelope headers and device certificates, and build the exact bytes
// their Ed25519 signatures cover, so the Worker can verify with WebCrypto. No libsodium, no
// secrets; exported as `@tawi/crypto/wire`.
import { Reader } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, readPrefix, signingMessage } from './formats'
import {
  ENVELOPE_KINDS,
  type EnvelopeKind,
  GENESIS_PREV_HASH,
  type MemberRole,
  type ParsedLogEntry,
  logEntryHash,
  parseLogEntry,
  sameBytes,
} from './log-wire'

export {
  type ChainPosition,
  type Cutoff,
  type EnvelopeKind,
  type KeyScope,
  type LogEntryFields,
  type LogEvent,
  type MemberRole,
  type ParsedLogEntry,
  type PushRejection,
  CHAIN_START,
  ENVELOPE_KIND_CODES,
  GENESIS_PREV_HASH,
  MAX_CUTOFFS,
  MAX_LOG_ENTRY_BYTES,
  checkEnvelopePush,
  checkVaultPush,
  envelopeDigest,
  envelopeScope,
  logEntryHash,
  mayWrite,
  parseLogEntry,
} from './log-wire'

export {
  type RotationRejection,
  type StoredEnvelope,
  type StoredSnapshot,
  TRUSTEE_CANCELLATIONS,
  UPDATE_RETENTION_MS,
  checkRotation,
  prunableUpdates,
  recoveryCancelled,
} from './server-rules'

// The bytes any Ed25519 signature covers, including those made with sign() (for example over
// membership log events): signingMessage(purpose, message).
export { signingMessage }

export const ENVELOPE_NONCE_BYTES = 24
export const ENVELOPE_SIGNATURE_BYTES = 64
const AEAD_TAG_BYTES = 16

export interface EnvelopeHeader {
  kind: EnvelopeKind
  streamId: string
  deviceId: string
  epoch: number
  counter: number
  // envelopeDigest of the previous envelope of the same (kind, stream, device); zeros for the first.
  prevHash: Uint8Array
  nonce: Uint8Array
}

export interface ParsedEnvelope {
  header: EnvelopeHeader
  // Bytes authenticated as AEAD associated data: everything up to and including the nonce.
  headerBytes: Uint8Array
  ciphertext: Uint8Array
  signature: Uint8Array
}

export function parseEnvelope(envelope: Uint8Array): ParsedEnvelope {
  const reader = new Reader(envelope)
  readPrefix(reader, Format.envelope)
  const kind = ENVELOPE_KINDS.get(reader.u8())
  if (kind === undefined) return fail('malformed', 'unknown envelope kind')
  if (reader.u8() !== 0) fail('malformed', 'reserved flags set')
  const streamId = reader.id()
  const deviceId = reader.id()
  const epoch = reader.u32()
  const counter = reader.u64()
  const prevHash = reader.fixed(32)
  const nonce = reader.fixed(ENVELOPE_NONCE_BYTES)
  if ((kind === 'vault') !== (epoch === 0)) fail('malformed', 'bad epoch for kind')
  if (counter === 0) fail('malformed', 'counter starts at 1')
  if ((counter === 1) !== prevHash.every((byte) => byte === 0)) {
    fail('malformed', 'only the first envelope has no previous one')
  }
  const headerBytes = envelope.slice(0, reader.position)
  if (reader.remaining < AEAD_TAG_BYTES + ENVELOPE_SIGNATURE_BYTES) fail('malformed', 'truncated')
  const ciphertext = reader.fixed(reader.remaining - ENVELOPE_SIGNATURE_BYTES)
  const signature = reader.rest()
  return {
    header: { kind, streamId, deviceId, epoch, counter, prevHash, nonce },
    headerBytes,
    ciphertext,
    signature,
  }
}

export function parseEnvelopeHeader(envelope: Uint8Array): EnvelopeHeader {
  return parseEnvelope(envelope).header
}

// The message the device signature covers: tawi:envelope:v1 || 0x00 || header || ciphertext.
export function envelopeSigningMessage(envelope: Uint8Array): Uint8Array {
  if (envelope.length < ENVELOPE_SIGNATURE_BYTES) fail('malformed', 'truncated')
  parseEnvelope(envelope)
  return signingMessage(
    ReservedSignPurpose.envelope,
    envelope.slice(0, envelope.length - ENVELOPE_SIGNATURE_BYTES),
  )
}

export function envelopeSignature(envelope: Uint8Array): Uint8Array {
  return parseEnvelope(envelope).signature
}

export interface DeviceCertificateInfo {
  accountId: string
  deviceId: string
  devicePublicKey: Uint8Array
  createdAt: number
  // Verify with the account's identity signing key over `signingMessage`.
  signingMessage: Uint8Array
  signature: Uint8Array
}

// Parses a device certificate WITHOUT checking its signature.
export function parseDeviceCertificate(certificate: Uint8Array): DeviceCertificateInfo {
  if (certificate.length < ENVELOPE_SIGNATURE_BYTES) fail('malformed', 'truncated')
  const body = certificate.slice(0, certificate.length - ENVELOPE_SIGNATURE_BYTES)
  const reader = new Reader(body)
  readPrefix(reader, Format.deviceCertificate)
  const accountId = reader.id()
  const deviceId = reader.id()
  const devicePublicKey = reader.fixed(32)
  const createdAt = reader.u64()
  reader.end()
  return {
    accountId,
    deviceId,
    devicePublicKey,
    createdAt,
    signingMessage: signingMessage(ReservedSignPurpose.deviceCertificate, body),
    signature: certificate.slice(certificate.length - ENVELOPE_SIGNATURE_BYTES),
  }
}

// Server side of device registration: parses the certificate and checks that it names the account,
// device and key in the request. The caller must still verify `signature` over `signingMessage`
// with the account's identity signing key (WebCrypto Ed25519).
export function parseDeviceCertificateFor(
  certificate: Uint8Array,
  expected: { accountId: string; deviceId: string; devicePublicKey: Uint8Array },
): DeviceCertificateInfo {
  const info = parseDeviceCertificate(certificate)
  if (
    info.accountId !== expected.accountId ||
    info.deviceId !== expected.deviceId ||
    info.devicePublicKey.length !== expected.devicePublicKey.length ||
    info.devicePublicKey.some((byte, i) => byte !== expected.devicePublicKey[i])
  ) {
    fail('wrong-context', 'certificate')
  }
  return info
}

// --- Appending to the membership log (data-schema §4) ----------------------------------------

export interface LogMember {
  // The identity the log records, which may be older than the account's current one.
  signPublicKey: Uint8Array
  role: MemberRole
  details: boolean
}

// Who is in a tree and with which identity, from entries the server has already accepted. It
// verifies nothing.
export function logMembers(entries: readonly Uint8Array[]): Map<string, LogMember> {
  return logState(entries.map(parseLogEntry)).members
}

function logState(entries: readonly ParsedLogEntry[]) {
  const members = new Map<string, LogMember>()
  const revoked = new Set<string>()
  for (const { event } of entries) {
    switch (event.type) {
      case 'tree-created':
        members.set(event.accountId, {
          signPublicKey: event.signPublicKey,
          role: 'owner',
          details: true,
        })
        break
      case 'member-added':
        members.set(event.accountId, event)
        break
      case 'role-changed':
        members.set(event.accountId, {
          ...members.get(event.accountId)!,
          role: event.role,
          details: event.details,
        })
        break
      case 'member-removed':
        members.delete(event.accountId)
        break
      case 'identity-changed':
        members.set(event.accountId, {
          ...members.get(event.accountId)!,
          signPublicKey: event.signPublicKey,
        })
        break
      case 'device-revoked':
        revoked.add(`${event.accountId}/${event.deviceId}`)
        revoked.add(event.devicePublicKey.join())
        break
      case 'key-rotated':
        break
    }
  }
  return { members, revoked }
}

export interface SignatureCheck {
  publicKey: Uint8Array
  message: Uint8Array
  signature: Uint8Array
}

export type AppendRejection = 'wrong-stream' | 'position' | 'not-an-owner' | 'revoked'

// The Worker's checks on a log entry to append. The signer's certificate is checked against the
// identity the LOG records for them, not the account's current one: an owner records their own new
// identity with the old certificate. Every returned signature must then verify (WebCrypto Ed25519).
export async function checkLogAppend(
  treeId: string,
  previous: readonly Uint8Array[],
  entry: Uint8Array,
): Promise<{ rejection: AppendRejection } | { verify: SignatureCheck[] }> {
  const parsed = parseLogEntry(entry)
  const { event } = parsed
  if (parsed.treeId !== treeId) return { rejection: 'wrong-stream' }
  const last = previous.at(-1)
  const prevHash = last === undefined ? GENESIS_PREV_HASH : await logEntryHash(last)
  const first = event.type === 'tree-created'
  if (
    parsed.seq !== previous.length ||
    first !== (last === undefined) ||
    !sameBytes(parsed.prevHash, prevHash)
  ) {
    return { rejection: 'position' }
  }
  const certificate = parseDeviceCertificate(parsed.certificate)
  const { members, revoked } = logState(previous.map(parseLogEntry))
  const signer =
    event.type === 'tree-created'
      ? event.accountId === certificate.accountId
        ? { signPublicKey: event.signPublicKey, role: 'owner' }
        : undefined
      : members.get(certificate.accountId)
  if (signer?.role !== 'owner') return { rejection: 'not-an-owner' }
  if (
    revoked.has(`${certificate.accountId}/${certificate.deviceId}`) ||
    revoked.has(certificate.devicePublicKey.join())
  ) {
    return { rejection: 'revoked' }
  }
  return {
    verify: [
      {
        publicKey: signer.signPublicKey,
        message: certificate.signingMessage,
        signature: certificate.signature,
      },
      {
        publicKey: certificate.devicePublicKey,
        message: parsed.signingMessage,
        signature: parsed.signature,
      },
    ],
  }
}
