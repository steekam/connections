// Account identity keys (Ed25519 + X25519), per-device signing keys, device certificates,
// the key bundle that stores identity secrets under the user master key, and safety codes.
import { Reader, Writer, assertBytes, concat } from './codec'
import { fail } from './errors'
import {
  Format,
  KdfContext,
  ReservedSignPurpose,
  label,
  readPrefix,
  signingMessage,
  writePrefix,
} from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import {
  KEY_BYTES,
  NONCE_BYTES,
  PUBLIC_KEY_BYTES,
  aeadDecrypt,
  aeadEncrypt,
  boxPublicKey,
  hash,
  kdf,
  signDetached,
  signKeyPairFromSeed,
  verifyDetached,
  zero,
} from './primitives'
import { randomBytes } from './random'
import { type MasterKeyRotationRequest, masterKeyRotationMessage } from './server-rules'
import {
  KeyWrapKind,
  type LocalKey,
  type UserMasterKey,
  localKeyBytes,
  umkBytes,
  unwrapKey,
  wrapKey,
} from './umk'
import { parseDeviceCertificate } from './wire'

export class Identity extends SecretHandle {
  readonly kind = 'identity'

  constructor(
    token: typeof INTERNAL,
    readonly signPublicKey: Uint8Array,
    readonly boxPublicKey: Uint8Array,
    signSeed: Uint8Array,
    signSecretKey: Uint8Array,
    boxSecretKey: Uint8Array,
  ) {
    super(token, [signSeed, signSecretKey, boxSecretKey])
  }
}

const IDENTITY_SIGN_SEED = 0
const IDENTITY_SIGN_SECRET = 1
const IDENTITY_BOX_SECRET = 2

export function signAsIdentity(identity: Identity, purpose: string, payload: Uint8Array) {
  return signDetached(signingMessage(purpose, payload), reveal(identity, IDENTITY_SIGN_SECRET))
}

export function identitySignSecret(identity: Identity): Uint8Array {
  return reveal(identity, IDENTITY_SIGN_SECRET)
}

export function identityBoxSecret(identity: Identity): Uint8Array {
  return reveal(identity, IDENTITY_BOX_SECRET)
}

function identityFromSeeds(signSeed: Uint8Array, boxSecretKey: Uint8Array): Identity {
  const sign = signKeyPairFromSeed(signSeed)
  return new Identity(
    INTERNAL,
    sign.publicKey,
    boxPublicKey(boxSecretKey),
    signSeed,
    sign.secretKey,
    boxSecretKey,
  )
}

export function generateIdentity(): Identity {
  return identityFromSeeds(randomBytes(KEY_BYTES), randomBytes(KEY_BYTES))
}

export class DeviceKey extends SecretHandle {
  readonly kind = 'device-key'

  constructor(
    token: typeof INTERNAL,
    readonly publicKey: Uint8Array,
    seed: Uint8Array,
    secretKey: Uint8Array,
  ) {
    super(token, [seed, secretKey])
  }
}

export function deviceKeyFromSeed(seed: Uint8Array): DeviceKey {
  const pair = signKeyPairFromSeed(seed)
  return new DeviceKey(INTERNAL, pair.publicKey, seed, pair.secretKey)
}

export function deviceKeySeed(key: DeviceKey): Uint8Array {
  return reveal(key, 0)
}

export function generateDeviceKey(): DeviceKey {
  return deviceKeyFromSeed(randomBytes(KEY_BYTES))
}

export function signAsDevice(key: DeviceKey, purpose: string, payload: Uint8Array): Uint8Array {
  return signDetached(signingMessage(purpose, payload), reveal(key, 1))
}

const PURPOSE_PATTERN = /^[a-z0-9-]{1,32}$/
const RESERVED_PURPOSES: ReadonlySet<string> = new Set(Object.values(ReservedSignPurpose))

function assertPurpose(purpose: string): void {
  if (!PURPOSE_PATTERN.test(purpose)) fail('invalid-argument', 'purpose must match [a-z0-9-]{1,32}')
  if (RESERVED_PURPOSES.has(purpose)) fail('invalid-argument', 'purpose is reserved')
}

// General device signature, for example over membership log events. The purpose label is part of
// the signed bytes, so a signature for one purpose never verifies for another.
export function sign(key: DeviceKey, purpose: string, message: Uint8Array): Uint8Array {
  assertPurpose(purpose)
  return signAsDevice(key, purpose, message)
}

export function verify(
  publicKey: Uint8Array,
  purpose: string,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  assertPurpose(purpose)
  return verifyDetached(signature, signingMessage(purpose, message), publicKey)
}

// ---------------------------------------------------------------------------------------------
// Key bundle: identity secrets encrypted under kdf(UMK, 4, "bundle__"), bound to the account id
// and to a version that rises on every master key rotation. Replacing the identity keeps the old
// secrets until every tree records the new one (a tree's keys stay wrapped to the old box key, and
// its log still names the old signing key), and keeps the old public keys for good, so that a log
// replay can tell the account's own earlier keys from someone else's.

export interface PublicIdentity {
  signPublicKey: Uint8Array
  boxPublicKey: Uint8Array
}

export interface IdentityHistory {
  // Replaced identities that some tree still records, newest first.
  previous: readonly Identity[]
  // Replaced identities that no tree records any more: public keys only.
  retired: readonly PublicIdentity[]
}

const MAX_KEPT_IDENTITIES = 255
const NO_HISTORY: IdentityHistory = { previous: [], retired: [] }

export function sealKeyBundle(
  umk: UserMasterKey,
  identity: Identity,
  accountId: string,
  version: number,
  history: IdentityHistory = NO_HISTORY,
): Uint8Array {
  if (version < 1) fail('invalid-argument', 'version')
  const header = writePrefix(new Writer(), Format.keyBundle)
    .id(accountId, 'accountId')
    .u32(version)
    .finish()
  const held = [identity, ...history.previous]
  if (held.length > MAX_KEPT_IDENTITIES || history.retired.length > MAX_KEPT_IDENTITIES) {
    fail('invalid-argument', 'too many identities')
  }
  const writer = new Writer().u8(held.length)
  for (const one of held) {
    writer.fixed(reveal(one, IDENTITY_SIGN_SEED), KEY_BYTES)
    writer.fixed(reveal(one, IDENTITY_BOX_SECRET), KEY_BYTES)
  }
  writer.u8(history.retired.length)
  for (const one of history.retired) {
    writer.fixed(one.signPublicKey, PUBLIC_KEY_BYTES).fixed(one.boxPublicKey, PUBLIC_KEY_BYTES)
  }
  const plaintext = writer.finish()
  const key = kdf(umkBytes(umk), 4, KdfContext.bundle)
  const { nonce, ciphertext } = aeadEncrypt(key, plaintext, header)
  zero(key, plaintext)
  return concat(header, nonce, ciphertext)
}

export interface OpenedKeyBundle {
  identity: Identity
  previous: Identity[]
  retired: PublicIdentity[]
  version: number
}

function decodeIdentities(plaintext: Uint8Array): Omit<OpenedKeyBundle, 'version'> {
  const reader = new Reader(plaintext)
  const count = reader.u8()
  if (count === 0) fail('malformed', 'no identity')
  const held = Array.from({ length: count }, () =>
    identityFromSeeds(reader.fixed(KEY_BYTES), reader.fixed(KEY_BYTES)),
  )
  const retired = Array.from({ length: reader.u8() }, () => ({
    signPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
    boxPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
  }))
  reader.end()
  const [identity, ...previous] = held as [Identity, ...Identity[]]
  return { identity, previous, retired }
}

// `minVersion` is the highest version this device has seen, so that a server cannot bring back an
// identity that was rotated away. The caller also compares the public keys with the ones it knows.
export function openKeyBundle(
  umk: UserMasterKey,
  bundle: Uint8Array,
  accountId: string,
  minVersion = 1,
): OpenedKeyBundle {
  const reader = new Reader(bundle)
  readPrefix(reader, Format.keyBundle)
  if (reader.id() !== accountId) fail('wrong-context')
  const version = reader.u32()
  if (version < minVersion) fail('stale')
  const header = bundle.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const ciphertext = reader.rest()
  const key = kdf(umkBytes(umk), 4, KdfContext.bundle)
  try {
    const plaintext = aeadDecrypt(key, nonce, ciphertext, header)
    try {
      return { ...decodeIdentities(plaintext), version }
    } finally {
      zero(plaintext)
    }
  } finally {
    zero(key)
  }
}

// ---------------------------------------------------------------------------------------------
// Goes with `PUT /accounts/me/master-key`. Sign with the identity the account has now, also when
// the request brings a new one: a session alone must not be able to replace an account's keys.
export function signMasterKeyRotation(
  current: Identity,
  accountId: string,
  request: MasterKeyRotationRequest,
): Uint8Array {
  return signDetached(
    masterKeyRotationMessage(accountId, request),
    reveal(current, IDENTITY_SIGN_SECRET),
  )
}

// Device certificate: the identity key vouches for a device signing key.

export interface DeviceCertificateFields {
  accountId: string
  deviceId: string
  devicePublicKey: Uint8Array
  createdAt: number
}

function encodeCertificateBody(fields: DeviceCertificateFields): Uint8Array {
  assertBytes(fields.devicePublicKey, PUBLIC_KEY_BYTES, 'devicePublicKey')
  return writePrefix(new Writer(), Format.deviceCertificate)
    .id(fields.accountId, 'accountId')
    .id(fields.deviceId, 'deviceId')
    .fixed(fields.devicePublicKey, PUBLIC_KEY_BYTES)
    .u64(fields.createdAt)
    .finish()
}

export function issueDeviceCertificate(
  identity: Identity,
  fields: DeviceCertificateFields,
): Uint8Array {
  const body = encodeCertificateBody(fields)
  return concat(body, signAsIdentity(identity, ReservedSignPurpose.deviceCertificate, body))
}

export function verifyDeviceCertificate(
  certificate: Uint8Array,
  identitySignPublicKey: Uint8Array,
): DeviceCertificateFields {
  const parsed = parseDeviceCertificate(certificate)
  if (!verifyDetached(parsed.signature, parsed.signingMessage, identitySignPublicKey)) {
    fail('bad-signature')
  }
  const { accountId, deviceId, devicePublicKey, createdAt } = parsed
  return { accountId, deviceId, devicePublicKey, createdAt }
}

// ---------------------------------------------------------------------------------------------
// Device key at rest: wrapped under the device-local key.

export function wrapDeviceKey(
  localKey: LocalKey,
  deviceKey: DeviceKey,
  deviceId: string,
): Uint8Array {
  return wrapKey(localKeyBytes(localKey), KeyWrapKind.deviceKey, deviceId, deviceKeySeed(deviceKey))
}

export function unwrapDeviceKey(
  localKey: LocalKey,
  wrapped: Uint8Array,
  deviceId: string,
): DeviceKey {
  return deviceKeyFromSeed(
    unwrapKey(localKeyBytes(localKey), KeyWrapKind.deviceKey, deviceId, wrapped),
  )
}

// ---------------------------------------------------------------------------------------------
// Safety code: 30 decimal digits (about 99 bits) in six groups of five, shown on a profile and
// compared aloud. In person, scan the identity QR code instead (verified-identity.ts).

export function safetyCode(signPublicKey: Uint8Array, boxPublicKey: Uint8Array): string {
  assertBytes(signPublicKey, PUBLIC_KEY_BYTES, 'signPublicKey')
  assertBytes(boxPublicKey, PUBLIC_KEY_BYTES, 'boxPublicKey')
  const digest = hash(32, concat(label('safety-code'), signPublicKey, boxPublicKey))
  const groups: string[] = []
  // Five bytes per group; the bias of a 40-bit value modulo 100000 is below 1 in 10 million.
  for (let offset = 0; offset < 30; offset += 5) {
    let value = 0
    for (let i = 0; i < 5; i++) value = value * 256 + digest[offset + i]!
    groups.push((value % 100_000).toString().padStart(5, '0'))
  }
  return groups.join(' ')
}

// Public-key fingerprint, compared in full by QR codes and used inside other formats.
export function identityFingerprint(
  signPublicKey: Uint8Array,
  boxPublicKey: Uint8Array,
): Uint8Array {
  assertBytes(signPublicKey, PUBLIC_KEY_BYTES, 'signPublicKey')
  assertBytes(boxPublicKey, PUBLIC_KEY_BYTES, 'boxPublicKey')
  return hash(32, concat(label('identity-fingerprint'), signPublicKey, boxPublicKey))
}
