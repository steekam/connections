// Another account's public keys, with proof of where they came from. There is no key directory
// (crypto-design §1 decision 6): the only sources are the verified membership log, a verified invite
// binding and a QR code scanned in person. Functions that seal secrets to someone else take a
// VerifiedIdentity, so public keys handed over by the server do not type-check.
import { Reader, Writer, assertBytes, fromBase32, toBase32 } from './codec'
import { fail } from './errors'
import { INTERNAL } from './handles'
import { identityFingerprint } from './identity'
import { PUBLIC_KEY_BYTES, equalBytes } from './primitives'
import { IDENTITY_CHECK_PREFIX, IDENTITY_QR_PREFIX, qrPayload } from './qr'
import { checkRecoveryWords } from './recovery-kit'
import { WORDLIST } from './wordlist'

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

// --- Checking an identity heard from someone else --------------------------------------------
// A trustee tells the person recovering which identity is theirs, over a channel the server does
// not control. The full fingerprint travels as a QR code or a message; read aloud, eight words
// carry its first 88 bits. This checks keys received later; it does not create a VerifiedIdentity.

export const IDENTITY_CHECK_WORDS = 8
const WORD_BYTES = (IDENTITY_CHECK_WORDS * 11) / 8
const FINGERPRINT_BYTES = 32

export class IdentityCheck {
  constructor(
    token: typeof INTERNAL,
    private readonly prefix: Uint8Array,
    // Known from a QR code or message, not from spoken words.
    readonly accountId?: string,
  ) {
    if (token !== INTERNAL) fail('invalid-argument')
  }

  matches(fingerprint: Uint8Array): boolean {
    return equalBytes(fingerprint.slice(0, this.prefix.length), this.prefix)
  }
}

export function identityCheckText(accountId: string, fingerprint: Uint8Array): string {
  const payload = new Writer()
    .id(accountId, 'accountId')
    .fixed(fingerprint, FINGERPRINT_BYTES)
    .finish()
  return IDENTITY_CHECK_PREFIX + toBase32(payload)
}

export function identityCheckFromText(text: string): IdentityCheck {
  const reader = new Reader(fromBase32(qrPayload(text, IDENTITY_CHECK_PREFIX)))
  const accountId = reader.id()
  const fingerprint = reader.fixed(FINGERPRINT_BYTES)
  reader.end()
  return new IdentityCheck(INTERNAL, fingerprint, accountId)
}

export function identityCheckWords(fingerprint: Uint8Array): string[] {
  assertBytes(fingerprint, FINGERPRINT_BYTES, 'fingerprint')
  return Array.from({ length: IDENTITY_CHECK_WORDS }, (_, i) => {
    let index = 0
    for (let bit = i * 11; bit < i * 11 + 11; bit++) {
      index = (index << 1) | ((fingerprint[bit >>> 3]! >>> (7 - (bit & 7))) & 1)
    }
    return WORDLIST[index]!
  })
}

export function identityCheckFromWords(input: string | readonly string[]): IdentityCheck {
  const words = checkRecoveryWords(input).words.map((entry) => entry.word)
  if (words.length !== IDENTITY_CHECK_WORDS || words.includes(null)) {
    fail('malformed', 'expected 8 known words')
  }
  const prefix = new Uint8Array(WORD_BYTES)
  words.forEach((word, i) => {
    const index = WORDLIST.indexOf(word!)
    for (let b = 0; b < 11; b++) {
      const bit = i * 11 + b
      if ((index >>> (10 - b)) & 1) prefix[bit >>> 3]! |= 0x80 >>> (bit & 7)
    }
  })
  return new IdentityCheck(INTERNAL, prefix)
}
