import { Schema } from 'effect'

const crockford = /^[0-9A-HJKMNP-TV-Z]{26}$/

// Random 128-bit ids in Crockford base32, created on the client (data-schema.md §1).
export const Id = Schema.String.check(
  Schema.isPattern(crockford, { message: 'expected a 26-character base32 id' }),
)

export const AccountId = Id.pipe(Schema.brand('AccountId'))
export type AccountId = typeof AccountId.Type
export const DeviceId = Id.pipe(Schema.brand('DeviceId'))
export type DeviceId = typeof DeviceId.Type
export const TreeId = Id.pipe(Schema.brand('TreeId'))
export type TreeId = typeof TreeId.Type
export const GroupId = Id.pipe(Schema.brand('GroupId'))
export type GroupId = typeof GroupId.Type
export const InviteId = Id.pipe(Schema.brand('InviteId'))
export type InviteId = typeof InviteId.Type
export const FormLinkId = Id.pipe(Schema.brand('FormLinkId'))
export type FormLinkId = typeof FormLinkId.Type
export const BlobId = Id.pipe(Schema.brand('BlobId'))
export type BlobId = typeof BlobId.Type
export const RecoveryRequestId = Id.pipe(Schema.brand('RecoveryRequestId'))
export type RecoveryRequestId = typeof RecoveryRequestId.Type

/** Binary fields travel as unpadded base64url strings. */
export const Bytes = (min: number, max: number) =>
  Schema.Uint8ArrayFromBase64Url.check(
    Schema.makeFilter((bytes: Uint8Array) => bytes.length >= min && bytes.length <= max, {
      message: min === max ? `expected ${min} bytes` : `expected ${min} to ${max} bytes`,
    }),
  )

export const PublicKey = Bytes(32, 32)
export const Signature = Bytes(64, 64)
export const Salt = Bytes(16, 16)
export const Digest = Bytes(32, 32)
/**
 * The secret half of a password or recovery-kit derivation. The client sends it to sign in; the
 * server stores only SHA-256(authKey) and compares in constant time. Never store it, and never
 * accept the stored value in its place.
 */
export const AuthKey = Bytes(32, 32)
/** The signed fields and the identity signature (`issueDeviceCertificate` in @tawi/crypto). */
export const DeviceCertificate = Bytes(64, 256)

// Argon2id limits, the same ones @tawi/crypto enforces.
export const KdfOpslimit = Schema.Int.check(Schema.isBetween({ minimum: 3, maximum: 16 }))
export const KdfMemlimit = Schema.Int.check(
  Schema.isBetween({ minimum: 64 * 1024 * 1024, maximum: 512 * 1024 * 1024 }),
  Schema.isMultipleOf(1024),
)
/** Ciphertext the server stores but cannot read. Clients pad it to a size bucket. */
export const Ciphertext = Bytes(1, 64 * 1024)

export const Epoch = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
export const Seq = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
/** Milliseconds since the Unix epoch. */
export const Timestamp = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const TreeRole = Schema.Literals(['owner', 'editor', 'viewer'])
export type TreeRole = typeof TreeRole.Type
export const GroupRole = Schema.Literals(['admin', 'member'])
export type GroupRole = typeof GroupRole.Type

export const sessionCookie = '__Host-tawi_session'
export const enrolmentCookie = '__Host-tawi_enrol'
export { requestHeader } from './names'
