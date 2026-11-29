// Trusted-relative recovery (crypto-design §5, brief 20): a random 32-byte secret SR derives the
// unlock key that wraps the UMK. SR is split with Shamir's scheme over GF(256) (the audited
// `shamir-secret-sharing` package) and each share is sealed to one trustee's X25519 key.
import { combine, split } from 'shamir-secret-sharing'
import { Reader, Writer, assertBytes, concat, toBase64Url } from './codec'
import { fail } from './errors'
import { Format, KdfContext, label, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import { type Identity, identityBoxSecret } from './identity'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  boxPublicKey,
  equalBytes,
  hash,
  kdf,
  openSealed,
  seal,
  zero,
} from './primitives'
import { randomBytes } from './random'
import { type UnlockKey, unlockKeyFromBytes } from './umk'
import { type VerifiedIdentity, assertVerified } from './verified-identity'
import { WORDLIST } from './wordlist'

export const MIN_THRESHOLD = 2
export const MAX_SHARES = 255
export const REQUEST_WORD_COUNT = 6
const SET_ID_BYTES = 16
const SHARE_BYTES = KEY_BYTES + 1

export interface SocialRecoverySetup {
  // Wraps the UMK (wrapped_umk_sr). Dispose after wrapping.
  unlockKey: UnlockKey
  // Names this set of shares (recovery_shares.set_id). Also carried inside each share.
  setId: string
  shares: { trusteeId: string; sealedShare: Uint8Array }[]
}

interface ShareRecord {
  accountId: string
  setId: Uint8Array
  threshold: number
  shareCount: number
  share: Uint8Array
}

function encodeShare(record: ShareRecord): Uint8Array {
  return writePrefix(new Writer(), Format.recoveryShare)
    .id(record.accountId, 'accountId')
    .fixed(record.setId, SET_ID_BYTES)
    .u8(record.threshold)
    .u8(record.shareCount)
    .fixed(record.share, SHARE_BYTES)
    .finish()
}

function decodeShare(plaintext: Uint8Array): ShareRecord {
  const reader = new Reader(plaintext)
  readPrefix(reader, Format.recoveryShare)
  const accountId = reader.id()
  const setId = reader.fixed(SET_ID_BYTES)
  const threshold = reader.u8()
  const shareCount = reader.u8()
  const share = reader.fixed(SHARE_BYTES)
  reader.end()
  if (threshold < MIN_THRESHOLD || threshold > shareCount || share[KEY_BYTES] === 0) {
    fail('malformed', 'bad share parameters')
  }
  return { accountId, setId, threshold, shareCount, share }
}

function socialUnlockKey(secret: Uint8Array): UnlockKey {
  return unlockKeyFromBytes('social', kdf(secret, 1, KdfContext.social))
}

// The default in the brief is 3 of 5. Any 2 <= threshold <= trustees.length <= 255 is accepted.
export async function createSocialRecovery(options: {
  accountId: string
  threshold: number
  trustees: readonly VerifiedIdentity[]
}): Promise<SocialRecoverySetup> {
  const { accountId, threshold, trustees } = options
  if (!Number.isInteger(threshold) || threshold < MIN_THRESHOLD || threshold > trustees.length) {
    fail('invalid-argument', 'threshold')
  }
  if (trustees.length > MAX_SHARES) fail('invalid-argument', 'too many trustees')
  for (const [i, trustee] of trustees.entries()) {
    assertVerified(trustee)
    if (trustee.accountId === accountId) fail('invalid-argument', 'the owner cannot be a trustee')
    for (const other of trustees.slice(0, i)) {
      const sameBoxKey = equalBytes(other.boxPublicKey, trustee.boxPublicKey)
      if (sameBoxKey || other.accountId === trustee.accountId) {
        fail('invalid-argument', 'duplicate trustee')
      }
    }
  }
  const secret = randomBytes(KEY_BYTES)
  const setId = randomBytes(SET_ID_BYTES)
  try {
    const rawShares = await split(secret, trustees.length, threshold)
    const shares = trustees.map((trustee, i) => {
      const plaintext = encodeShare({
        accountId,
        setId,
        threshold,
        shareCount: trustees.length,
        share: rawShares[i]!,
      })
      const sealedShare = seal(plaintext, trustee.boxPublicKey)
      zero(plaintext, rawShares[i]!)
      return { trusteeId: trustee.accountId, sealedShare }
    })
    return { unlockKey: socialUnlockKey(secret), setId: toBase64Url(setId), shares }
  } finally {
    zero(secret)
  }
}

// --- Recovery --------------------------------------------------------------------------------

// The new device's ephemeral X25519 key pair for one recovery request.
export class RecoveryRequest extends SecretHandle {
  readonly kind = 'recovery-request'

  constructor(
    token: typeof INTERNAL,
    readonly publicKey: Uint8Array,
    secretKey: Uint8Array,
  ) {
    super(token, [secretKey])
  }
}

export function createRecoveryRequest(): RecoveryRequest {
  const secretKey = randomBytes(KEY_BYTES)
  return new RecoveryRequest(INTERNAL, boxPublicKey(secretKey), secretKey)
}

// Six words the requester reads to a trustee (crypto-design §5). 66 bits from BLAKE2b of the
// request's public key: a server cannot find a key of its own with the same words.
export function recoveryRequestWords(requestPublicKey: Uint8Array): string[] {
  assertBytes(requestPublicKey, PUBLIC_KEY_BYTES, 'requestPublicKey')
  const digest = hash(32, concat(label('recovery-request-words'), requestPublicKey))
  const words: string[] = []
  for (let i = 0; i < REQUEST_WORD_COUNT; i++) {
    let index = 0
    for (let bit = i * 11; bit < i * 11 + 11; bit++) {
      index = (index << 1) | ((digest[bit >>> 3]! >>> (7 - (bit & 7))) & 1)
    }
    words.push(WORDLIST[index]!)
  }
  return words
}

// Trustee side: open my share and seal it to the requester's ephemeral key. Call only after the
// voice check of recoveryRequestWords and the owner-chosen delay have passed.
export function resealShareForRequest(
  trustee: Identity,
  sealedShare: Uint8Array,
  request: { accountId: string; requestPublicKey: Uint8Array },
): Uint8Array {
  assertBytes(request.requestPublicKey, PUBLIC_KEY_BYTES, 'requestPublicKey')
  const plaintext = openSealed(sealedShare, trustee.boxPublicKey, identityBoxSecret(trustee))
  try {
    const record = decodeShare(plaintext)
    if (record.accountId !== request.accountId) fail('wrong-context', 'account')
    return seal(plaintext, request.requestPublicKey)
  } finally {
    zero(plaintext)
  }
}

// Requester side: open the resealed shares, check they belong to one set, and rebuild the
// unlock key. A wrong or forged share yields a wrong key, which then fails to unwrap the UMK.
export async function combineRecoveryShares(
  request: RecoveryRequest,
  accountId: string,
  resealedShares: readonly Uint8Array[],
): Promise<UnlockKey> {
  const records: ShareRecord[] = []
  try {
    for (const sealed of resealedShares) {
      const plaintext = openSealed(sealed, request.publicKey, reveal(request))
      records.push(decodeShare(plaintext))
      zero(plaintext)
    }
    const first = records[0]
    if (first === undefined) return fail('not-enough-shares')
    const xs = new Set<number>()
    for (const record of records) {
      if (
        record.accountId !== accountId ||
        !equalBytes(record.setId, first.setId) ||
        record.threshold !== first.threshold ||
        record.shareCount !== first.shareCount
      ) {
        fail('wrong-context', 'shares from different sets')
      }
      const x = record.share[KEY_BYTES]!
      if (xs.has(x)) fail('invalid-argument', 'duplicate share')
      xs.add(x)
    }
    if (records.length < first.threshold) fail('not-enough-shares')
    const secret = await combine(records.map((record) => record.share))
    try {
      return socialUnlockKey(secret)
    } finally {
      zero(secret)
    }
  } finally {
    for (const record of records) zero(record.share)
  }
}
