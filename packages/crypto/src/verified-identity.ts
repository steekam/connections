// Another account's public keys, with proof of where they came from. There is no key directory
// (crypto-design §1 decision 6): the only sources are the verified membership log, a verified invite
// binding, a QR code scanned in person and a safety code compared aloud. Functions that seal secrets
// to someone else take a VerifiedIdentity, so public keys handed over by the server do not
// type-check.
//
// What a log says about someone is only as good as that tree's owners, so an identity from a log
// carries the tree it came from and counts for that tree alone.
import {
  Reader,
  Writer,
  assertBytes,
  fromBase32,
  fromBase64Url,
  toBase32,
  toBase64Url,
} from './codec'
import { fail } from './errors'
import { INTERNAL } from './handles'
import { type PublicIdentity, identityFingerprint, safetyCode } from './identity'
import { type SignedRedemption, isSignedRedemption } from './invite-signature'
import { PUBLIC_KEY_BYTES, equalBytes } from './primitives'
import { IDENTITY_CHECK_PREFIX, IDENTITY_QR_PREFIX, qrPayload } from './qr'
import { checkRecoveryWords } from './recovery-kit'
import { WORDLIST } from './wordlist'

export type IdentitySource =
  | 'membership-log'
  | 'invite'
  | 'qr'
  | 'safety-code'
  // A newcomer's keys from the server, checked by the code they read out. The account id is only
  // the word of whoever held the link, so this does not count as a confirmed identity.
  | 'newcomer-code'
  // The account's own new keys, while it records them.
  | 'own'

export class VerifiedIdentity {
  readonly #signPublicKey: Uint8Array
  readonly #boxPublicKey: Uint8Array

  constructor(
    token: typeof INTERNAL,
    readonly source: IdentitySource,
    readonly accountId: string,
    signPublicKey: Uint8Array,
    boxPublicKey: Uint8Array,
    // The one tree these keys count for. Set for `membership-log` and `newcomer-code` only.
    readonly treeId?: string,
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

function assertHeard(keys: PublicIdentity, heard: string): void {
  const digits = (text: string): string => text.replace(/[\s-]/g, '')
  if (digits(heard) !== digits(safetyCode(keys.signPublicKey, keys.boxPublicKey))) {
    fail('mismatch', 'safety code')
  }
}

// For an identity learned from a tree or an invite: the other person reads out the safety code on
// their own profile and this one is typed in. There is no "they match" button to tap.
export function confirmSafetyCode(identity: VerifiedIdentity, heard: string): VerifiedIdentity {
  assertVerified(identity)
  // The code says nothing about its account id, so typing it again changes nothing.
  if (identity.source === 'newcomer-code') fail('unconfirmed-identity')
  assertHeard(identity, heard)
  return new VerifiedIdentity(
    INTERNAL,
    'safety-code',
    identity.accountId,
    identity.signPublicKey,
    identity.boxPublicKey,
  )
}

// For an owner without the link secret, who cannot check the newcomer's binding MAC: the keys come
// from the server and count only if the holder of the invite's link signed them and they give the
// code the newcomer reads out. Never show that owner the code of the server's keys; they type what
// they hear.
export function verifyNewcomerCode(
  newcomer: { accountId: string } & PublicIdentity,
  treeId: string,
  signed: SignedRedemption,
  heard: string,
): VerifiedIdentity {
  if (!isSignedRedemption(newcomer, signed)) fail('bad-signature', 'invite redemption')
  assertHeard(newcomer, heard)
  return new VerifiedIdentity(
    INTERNAL,
    'newcomer-code',
    newcomer.accountId,
    newcomer.signPublicKey,
    newcomer.boxPublicKey,
    treeId,
  )
}

// Whether these keys were checked with the person themselves, not taken from a tree or the server.
export function assertConfirmed(identity: VerifiedIdentity): void {
  assertVerified(identity)
  if (identity.source !== 'qr' && identity.source !== 'safety-code') {
    fail('unconfirmed-identity')
  }
}

// An identity from a tree's log says nothing about another tree.
export function assertForTree(identity: VerifiedIdentity, treeId: string): void {
  assertVerified(identity)
  if (identity.treeId !== undefined && identity.treeId !== treeId) {
    fail('wrong-context', 'identity from another tree')
  }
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

// A confirmed identity, kept on the phone that confirmed it (sealed by the phone's local key).
// Choosing trustees takes days, and a later change of trustees needs the others again, so the
// confirmation has to outlive the screen. Only `qr` and `safety-code` identities can be kept, and
// only those come back.
export interface ConfirmedIdentityRecord {
  accountId: string
  signPublicKey: string
  boxPublicKey: string
  source: 'qr' | 'safety-code'
}

export function exportConfirmedIdentity(identity: VerifiedIdentity): ConfirmedIdentityRecord {
  assertConfirmed(identity)
  return {
    accountId: identity.accountId,
    signPublicKey: toBase64Url(identity.signPublicKey),
    boxPublicKey: toBase64Url(identity.boxPublicKey),
    source: identity.source as 'qr' | 'safety-code',
  }
}

export function importConfirmedIdentity(record: ConfirmedIdentityRecord): VerifiedIdentity {
  if (record.source !== 'qr' && record.source !== 'safety-code') {
    fail('unconfirmed-identity')
  }
  return new VerifiedIdentity(
    INTERNAL,
    record.source,
    record.accountId,
    fromBase64Url(record.signPublicKey),
    fromBase64Url(record.boxPublicKey),
  )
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
