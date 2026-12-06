// Server-safe helpers: parse envelope headers and device certificates, and build the exact bytes
// their Ed25519 signatures cover, so the Worker can verify with WebCrypto. No libsodium, no
// secrets; exported as `@tawi/crypto/wire`.
import { Reader } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, readPrefix, signingMessage } from './formats'
import {
  type LogRejection,
  type LogRules,
  PILOT_LOG_RULES,
  applyLogEntry,
  checkLogEntry,
  newLogState,
} from './log-state'
import {
  ENVELOPE_KINDS,
  type EnvelopeKind,
  type MemberRole,
  logEntryHash,
  parseLogEntry,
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

export { type LogRejection, type LogRules, PILOT_LOG_RULES } from './log-state'

export {
  type MasterKeyRotationRequest,
  type RegisteredDevice,
  type RegistrationRejection,
  type RotationHolds,
  type RotationRejection,
  type StoredEnvelope,
  type StoredSnapshot,
  type StreamName,
  ROTATION_HOLD_MS,
  TRUSTEE_CANCELLATIONS,
  UPDATE_RETENTION_MS,
  checkDeviceRegistration,
  checkRotation,
  heldByRotation,
  masterKeyRotationMessage,
  mayCreateInvite,
  omittedStreams,
  prunableUpdates,
  recoveryCancelled,
  rotationHolds,
} from './server-rules'

// The bytes any Ed25519 signature covers, including those made with sign() (for example over
// membership log events): signingMessage(purpose, message).
export { signingMessage }

export { recoveryApprovalMessage } from './recovery-approval'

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

// Everything accepted before is applied whatever the rules are now.
const ACCEPTED: LogRules = { identityChange: true }

// Who is in a tree and with which identity, from entries the server has already accepted. It
// verifies nothing.
export function logMembers(entries: readonly Uint8Array[]): Map<string, LogMember> {
  const state = newLogState(entries.length === 0 ? '' : parseLogEntry(entries[0]!).treeId)
  for (const entry of entries) {
    const parsed = parseLogEntry(entry)
    applyLogEntry(state, parsed, parseDeviceCertificate(parsed.certificate), ACCEPTED)
  }
  return state.members
}

export interface SignatureCheck {
  publicKey: Uint8Array
  message: Uint8Array
  signature: Uint8Array
}

export type AppendRejection = LogRejection

// The Worker's checks on the log entries of one request: all of them are stored, or none. It runs
// the same rules as every reader (review 3, M3), so it never stores an entry that would make the
// log unreadable. Every returned signature must then verify (WebCrypto Ed25519) before anything is
// written, and the write must compare-and-set on the log position.
export async function checkLogAppend(
  treeId: string,
  previous: readonly Uint8Array[],
  entries: readonly Uint8Array[],
  rules: Readonly<LogRules> = PILOT_LOG_RULES,
): Promise<{ rejection: AppendRejection; detail: string } | { verify: SignatureCheck[] }> {
  const state = newLogState(treeId)
  const verify: SignatureCheck[] = []
  for (const [index, entry] of [...previous, ...entries].entries()) {
    const parsed = parseLogEntry(entry)
    const certificate = parseDeviceCertificate(parsed.certificate)
    const appended = index >= previous.length
    if (appended) {
      const right = checkLogEntry(state, parsed, certificate)
      if ('rejection' in right) return right
      verify.push(
        {
          publicKey: right.identityKey,
          message: certificate.signingMessage,
          signature: certificate.signature,
        },
        {
          publicKey: certificate.devicePublicKey,
          message: parsed.signingMessage,
          signature: parsed.signature,
        },
      )
    }
    const refusal = applyLogEntry(state, parsed, certificate, appended ? rules : ACCEPTED)
    if (appended && refusal !== undefined) return refusal
    state.head = { seq: parsed.seq, hash: await logEntryHash(entry) }
  }
  if (state.rotationPending)
    return { rejection: 'rule', detail: 'a removal without its key rotation' }
  return { verify }
}
