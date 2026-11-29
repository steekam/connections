// Another account's public keys, with proof of where they came from. There is no key directory
// (crypto-design §1 decision 6): the only sources are the verified membership log, a verified invite
// binding and a QR code scanned in person. Functions that seal secrets to someone else take a
// VerifiedIdentity, so public keys handed over by the server do not type-check.
import { Reader, Writer, assertBytes, fromBase32, toBase32 } from './codec'
import { fail } from './errors'
import { INTERNAL } from './handles'
import { identityFingerprint } from './identity'
import { PUBLIC_KEY_BYTES, equalBytes } from './primitives'
import { IDENTITY_QR_PREFIX, qrPayload } from './qr'

export type IdentitySource = 'membership-log' | 'invite' | 'qr'

export class VerifiedIdentity {
  readonly #signPublicKey: Uint8Array
  readonly #boxPublicKey: Uint8Array

  constructor(
    token: typeof INTERNAL,
    readonly source: IdentitySource,
    readonly accountId: string,
    signPublicKey: Uint8Array,
    boxPublicKey: Uint8Array,
  ) {
    if (token !== INTERNAL) fail('invalid-argument', 'identities are verified by @tawi/crypto only')
    assertBytes(signPublicKey, PUBLIC_KEY_BYTES, 'signPublicKey')
    assertBytes(boxPublicKey, PUBLIC_KEY_BYTES, 'boxPublicKey')
    this.#signPublicKey = new Uint8Array(signPublicKey)
    this.#boxPublicKey = new Uint8Array(boxPublicKey)
    Object.freeze(this)
  }

  // Copies, so that a caller cannot change the keys after they were verified.
  get signPublicKey(): Uint8Array {
    return new Uint8Array(this.#signPublicKey)
  }

  get boxPublicKey(): Uint8Array {
    return new Uint8Array(this.#boxPublicKey)
  }

  get fingerprint(): Uint8Array {
    return identityFingerprint(this.#signPublicKey, this.#boxPublicKey)
  }

  sameKeys(other: { signPublicKey: Uint8Array; boxPublicKey: Uint8Array }): boolean {
    return (
      equalBytes(this.#signPublicKey, other.signPublicKey) &&
      equalBytes(this.#boxPublicKey, other.boxPublicKey)
    )
  }

  static is(value: unknown): value is VerifiedIdentity {
    return typeof value === 'object' && value !== null && #signPublicKey in value
  }
}

// Casts can get past the type, so every function that seals to an identity checks at run time too.
export function assertVerified(identity: VerifiedIdentity): void {
  if (!VerifiedIdentity.is(identity)) fail('invalid-argument', 'identity is not verified')
}

// The QR code a person shows from their own profile, to be scanned face to face. It carries both
// public keys in full, so the scanner needs nothing from the server.
export function identityQrText(
  accountId: string,
  identity: { signPublicKey: Uint8Array; boxPublicKey: Uint8Array },
): string {
  const payload = new Writer()
    .id(accountId, 'accountId')
    .fixed(identity.signPublicKey, PUBLIC_KEY_BYTES)
    .fixed(identity.boxPublicKey, PUBLIC_KEY_BYTES)
    .finish()
  return IDENTITY_QR_PREFIX + toBase32(payload)
}

// Pass only what the live camera just read. A QR text received through the server, a link or a
// picture proves nothing about who made it.
export function verifyScannedIdentity(text: string): VerifiedIdentity {
  const reader = new Reader(fromBase32(qrPayload(text, IDENTITY_QR_PREFIX)))
  const accountId = reader.id()
  const signPublicKey = reader.fixed(PUBLIC_KEY_BYTES)
  const boxPublicKey = reader.fixed(PUBLIC_KEY_BYTES)
  reader.end()
  return new VerifiedIdentity(INTERNAL, 'qr', accountId, signPublicKey, boxPublicKey)
}
