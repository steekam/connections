// Trusted-relative recovery (crypto-design §5, brief 20 and 29): a random 32-byte secret SR derives
// the unlock key that wraps the UMK. SR is split with Shamir's scheme over GF(256) (the audited
// `shamir-secret-sharing` package) and each share goes to one trustee.
//
// The server is not trusted. A sealed box does not say who made it, so:
// - the owner signs every share record, and the trustee checks it against an identity confirmed
//   with the owner (a QR scan or safety codes);
// - share sets are numbered, so that an old one cannot be slipped back over a newer one;
// - the trustee types the words they hear from the requester, and waits the owner's delay on their
//   own clock;
// - the requester gets the owner's fingerprint from a trustee over a channel the server does not
//   control, and gets keys back only if they match it.
import { combine, split } from 'shamir-secret-sharing'
import { Reader, Writer, assertBytes, concat, fromBase64Url, toBase64Url } from './codec'
import { CryptoError, fail } from './errors'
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
  type Identity,
  type PublicIdentity,
  identityBoxSecret,
  identityFingerprint,
  openKeyBundle,
  identitySignSecret,
  signAsIdentity,
} from './identity'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  SIGNATURE_BYTES,
  boxPublicKey,
  equalBytes,
  hash,
  kdf,
  openSealed,
  seal,
  sha256,
  signDetached,
  verifyDetached,
  zero,
} from './primitives'
import { randomBytes } from './random'
import { recoveryApprovalMessage } from './recovery-approval'
import { checkRecoveryWords } from './recovery-kit'
import { type UnlockKey, type UserMasterKey, unlockKeyFromBytes, unwrapUserMasterKey } from './umk'
import {
  type IdentityCheck,
  type VerifiedIdentity,
  assertConfirmed,
  identityCheckText,
  identityCheckWords,
} from './verified-identity'
import { WORDLIST } from './wordlist'

// Fixed here, so that neither the server nor the shares can lower it (trusted-recovery.md).
// Two of three is the default; the app offers up to three of five. At least three people, so that
// one lost account does not end recovery.
export const MIN_THRESHOLD = 2
export const DEFAULT_THRESHOLD = 2
export const MIN_TRUSTEES = 3
export const MAX_TRUSTEES = 5
// The most the layout can hold: the share's x-coordinate is one byte.
export const MAX_SHARES = 255
export const DEFAULT_RECOVERY_DELAY_SECONDS = 24 * 60 * 60
export const REQUEST_WORD_COUNT = 6
export const MIN_IDENTITY_CHECKS = 2
const SET_ID_BYTES = 16
const SHARE_BYTES = KEY_BYTES + 1

export interface SocialRecoverySetup {
  // Wraps the UMK (recovery_sets.wrapped_umk). Dispose after wrapping.
  unlockKey: UnlockKey
  // Names this set of shares. Also carried inside each signed share.
  setId: string
  generation: number
  shares: { trusteeId: string; sealedShare: Uint8Array }[]
}

interface ShareRecord {
  accountId: string
  setId: Uint8Array
  generation: number
  threshold: number
  shareCount: number
  delaySeconds: number
  ownerSignPublicKey: Uint8Array
  ownerBoxPublicKey: Uint8Array
  trusteeFingerprint: Uint8Array
  share: Uint8Array
}

function encodeShare(record: ShareRecord): Uint8Array {
  return writePrefix(new Writer(), Format.recoveryShare)
    .id(record.accountId, 'accountId')
    .fixed(record.setId, SET_ID_BYTES)
    .u32(record.generation)
    .u8(record.threshold)
    .u8(record.shareCount)
    .u32(record.delaySeconds)
    .fixed(record.ownerSignPublicKey, PUBLIC_KEY_BYTES)
    .fixed(record.ownerBoxPublicKey, PUBLIC_KEY_BYTES)
    .fixed(record.trusteeFingerprint, KEY_BYTES)
    .fixed(record.share, SHARE_BYTES)
    .finish()
}

// Parses `body ‖ signature` and checks the signature against the key inside. The caller must still
// check that this key is the owner it expects.
function decodeSignedShare(signed: Uint8Array): ShareRecord {
  if (signed.length < SIGNATURE_BYTES) fail('malformed', 'truncated')
  const body = signed.slice(0, signed.length - SIGNATURE_BYTES)
  const reader = new Reader(body)
  readPrefix(reader, Format.recoveryShare)
  const record: ShareRecord = {
    accountId: reader.id(),
    setId: reader.fixed(SET_ID_BYTES),
    generation: reader.u32(),
    threshold: reader.u8(),
    shareCount: reader.u8(),
    delaySeconds: reader.u32(),
    ownerSignPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
    ownerBoxPublicKey: reader.fixed(PUBLIC_KEY_BYTES),
    trusteeFingerprint: reader.fixed(KEY_BYTES),
    share: reader.fixed(SHARE_BYTES),
  }
  reader.end()
  const signature = signed.subarray(body.length)
  const message = signingMessage(ReservedSignPurpose.recoveryShare, body)
  if (!verifyDetached(signature, message, record.ownerSignPublicKey)) fail('bad-signature')
  const { generation, threshold, shareCount, share } = record
  const badCount = !allowedSetShape(threshold, shareCount)
  if (generation === 0 || badCount || share[KEY_BYTES] === 0) {
    fail('malformed', 'bad share parameters')
  }
  return record
}

// Whether `threshold` of `count` people is a set this app makes and accepts.
export function allowedSetShape(threshold: number, count: number): boolean {
  return (
    Number.isInteger(threshold) &&
    Number.isInteger(count) &&
    count >= MIN_TRUSTEES &&
    count <= MAX_TRUSTEES &&
    threshold >= MIN_THRESHOLD &&
    threshold <= count
  )
}

function socialUnlockKey(secret: Uint8Array): UnlockKey {
  return unlockKeyFromBytes('social', kdf(secret, 1, KdfContext.social))
}

// Call this again, and delete the old wrap, after every recovery and every change of trustees: a
// new secret and set id make the old shares useless. Rotate the master key too (rotate.ts).
export async function createSocialRecovery(options: {
  accountId: string
  // Signs each share record.
  owner: Identity
  // One more than the owner's last set (kept in the vault), starting at 1. Trustees refuse to
  // replace a set with an older one.
  generation: number
  threshold: number
  delaySeconds: number
  trustees: readonly VerifiedIdentity[]
}): Promise<SocialRecoverySetup> {
  const { accountId, owner, generation, threshold, delaySeconds, trustees } = options
  if (!Number.isInteger(generation) || generation < 1 || generation > 0xffffffff) {
    fail('invalid-argument', 'generation')
  }
  if (!allowedSetShape(threshold, trustees.length)) fail('invalid-argument', 'threshold')
  if (!Number.isInteger(delaySeconds) || delaySeconds < 0 || delaySeconds > 0xffffffff) {
    fail('invalid-argument', 'delaySeconds')
  }
  for (const [i, trustee] of trustees.entries()) {
    // Never keys taken on a tree's or the server's word.
    assertConfirmed(trustee)
    if (trustee.accountId === accountId || equalBytes(trustee.boxPublicKey, owner.boxPublicKey)) {
      fail('invalid-argument', 'the owner cannot be a trustee')
    }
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
      const body = encodeShare({
        accountId,
        setId,
        generation,
        threshold,
        shareCount: trustees.length,
        delaySeconds,
        ownerSignPublicKey: owner.signPublicKey,
        ownerBoxPublicKey: owner.boxPublicKey,
        trusteeFingerprint: trustee.fingerprint,
        share: rawShares[i]!,
      })
      const signature = signAsIdentity(owner, ReservedSignPurpose.recoveryShare, body)
      const signed = concat(body, signature)
      const sealedShare = seal(signed, trustee.boxPublicKey)
      zero(body, signed, rawShares[i]!)
      return { trusteeId: trustee.accountId, sealedShare }
    })
    return { unlockKey: socialUnlockKey(secret), setId: toBase64Url(setId), generation, shares }
  } finally {
    zero(secret)
  }
}

// --- The trustee -----------------------------------------------------------------------------

// What a trustee keeps in their vault after checking a share. Nothing here is secret.
export interface HeldRecoveryShare {
  accountId: string
  setId: string
  generation: number
  threshold: number
  shareCount: number
  delaySeconds: number
  // base64url of the owner's identity fingerprint.
  ownerFingerprint: string
}

function openTrusteeShare(trustee: Identity, sealedShare: Uint8Array) {
  const signed = openSealed(sealedShare, trustee.boxPublicKey, identityBoxSecret(trustee))
  const record = decodeSignedShare(signed)
  const mine = identityFingerprint(trustee.signPublicKey, trustee.boxPublicKey)
  if (!equalBytes(record.trusteeFingerprint, mine)) fail('wrong-context', 'another trustee')
  return { signed, record }
}

function held(record: ShareRecord): HeldRecoveryShare {
  const { accountId, setId, generation, threshold, shareCount, delaySeconds } = record
  return {
    accountId,
    setId: toBase64Url(setId),
    generation,
    threshold,
    shareCount,
    delaySeconds,
    ownerFingerprint: toBase64Url(
      identityFingerprint(record.ownerSignPublicKey, record.ownerBoxPublicKey),
    ),
  }
}

// When a share arrives. `owner` is an identity the trustee has confirmed with the owner (a QR scan
// or safety codes), so a share the server made up is refused. `current` is what the trustee holds
// for this person already (undefined for a first share): only a newer set may replace it.
export function acceptRecoveryShare(
  trustee: Identity,
  sealedShare: Uint8Array,
  owner: VerifiedIdentity,
  current: HeldRecoveryShare | undefined,
): HeldRecoveryShare {
  assertConfirmed(owner)
  const { signed, record } = openTrusteeShare(trustee, sealedShare)
  zero(signed)
  const keys = {
    signPublicKey: record.ownerSignPublicKey,
    boxPublicKey: record.ownerBoxPublicKey,
  }
  if (record.accountId !== owner.accountId || !owner.sameKeys(keys)) {
    fail('mismatch', 'not signed by this person')
  }
  const accepted = held(record)
  if (current !== undefined && current.accountId === accepted.accountId) {
    // The same share again is fine.
    const older = accepted.generation < current.generation
    const rival = accepted.generation === current.generation && accepted.setId !== current.setId
    if (older || rival) fail('stale', 'an older set of shares')
  }
  return accepted
}

// What the trustee reads out or sends to the person recovering, over a channel the server does not
// control: a QR code in person, a message by WhatsApp or SMS, or the eight words.
export function recoveryIdentityCheck(share: HeldRecoveryShare): {
  text: string
  words: string[]
} {
  const fingerprint = fromFingerprint(share.ownerFingerprint)
  return {
    text: identityCheckText(share.accountId, fingerprint),
    words: identityCheckWords(fingerprint),
  }
}

function fromFingerprint(text: string): Uint8Array {
  const reader = new Reader(fromBase64Url(text))
  const fingerprint = reader.fixed(KEY_BYTES)
  reader.end()
  return fingerprint
}

// The first time the trustee's app saw a request. It keeps this in the vault and starts the
// owner's delay from it, on its own clock: the server's dates count for nothing.
export interface RecoverySighting {
  requestHash: string
  firstSeenAt: number
}

function requestHash(requestPublicKey: Uint8Array): string {
  assertBytes(requestPublicKey, PUBLIC_KEY_BYTES, 'requestPublicKey')
  return toBase64Url(hash(32, concat(label('recovery-sighting'), requestPublicKey)))
}

export function observeRecoveryRequest(
  requestPublicKey: Uint8Array,
  now: number,
): RecoverySighting {
  return { requestHash: requestHash(requestPublicKey), firstSeenAt: now }
}

// Trustee side: seal the owner-signed share to the requester's key. It refuses unless the words the
// trustee typed are those of this request key and the owner's delay has passed.
export function resealShareForRequest(
  trustee: Identity,
  options: {
    share: HeldRecoveryShare
    sealedShare: Uint8Array
    requestPublicKey: Uint8Array
    // What the trustee heard from the requester, typed or picked. Never prefilled by the app.
    heardWords: string | readonly string[]
    sighting: RecoverySighting
    now: number
    // The owner's "this is me" for this request, from `signOwnerApproval`. It replaces the wait.
    ownerApproval?: Uint8Array
  },
): Uint8Array {
  const { share, sealedShare, requestPublicKey, sighting, now, ownerApproval } = options
  if (sighting.requestHash !== requestHash(requestPublicKey)) {
    fail('wrong-context', 'sighting of another request')
  }
  const heard = checkRecoveryWords(options.heardWords).words.map((entry) => entry.word)
  const expected = recoveryRequestWords(requestPublicKey)
  if (heard.length !== expected.length || heard.some((word, i) => word !== expected[i])) {
    fail('mismatch', 'request words')
  }
  const { signed, record } = openTrusteeShare(trustee, sealedShare)
  try {
    const opened = held(record)
    // The owner's own device said yes, signed by the key the share records: no need to wait.
    const confirmed =
      ownerApproval !== undefined &&
      verifyDetached(
        ownerApproval,
        recoveryApprovalMessage('owner', {
          accountId: record.accountId,
          signerAccountId: record.accountId,
          setId: toBase64Url(record.setId),
          requestPublicKey,
        }),
        record.ownerSignPublicKey,
      )
    const waited = now - sighting.firstSeenAt
    if (!confirmed && !(waited >= share.delaySeconds * 1000)) fail('too-early')
    if (
      opened.accountId !== share.accountId ||
      opened.setId !== share.setId ||
      opened.ownerFingerprint !== share.ownerFingerprint ||
      opened.delaySeconds !== share.delaySeconds
    ) {
      fail('mismatch', 'not the share that was accepted')
    }
    return seal(signed, requestPublicKey)
  } finally {
    zero(signed)
  }
}

// The owner's phone, still signed in, says this request is the owner's own. Trustee apps then skip
// the wait; the server may release as soon as enough of them answer.
export function signOwnerApproval(
  owner: Identity,
  options: { accountId: string; setId: string; requestPublicKey: Uint8Array },
): Uint8Array {
  const { accountId, setId, requestPublicKey } = options
  const message = recoveryApprovalMessage('owner', {
    accountId,
    signerAccountId: accountId,
    setId,
    requestPublicKey,
  })
  return signDetached(message, identitySignSecret(owner))
}

export function verifyOwnerApproval(
  approval: Uint8Array,
  ownerSignPublicKey: Uint8Array,
  options: { accountId: string; setId: string; requestPublicKey: Uint8Array },
): boolean {
  const { accountId, setId, requestPublicKey } = options
  return verifyDetached(
    approval,
    recoveryApprovalMessage('owner', {
      accountId,
      signerAccountId: accountId,
      setId,
      requestPublicKey,
    }),
    ownerSignPublicKey,
  )
}

// Trustee side, in one step: the sealed share for the requester and the trustee's signed approval
// of this request. The server checks the signature with the trustee's account key; a signature for
// another request, set or trustee does not verify.
export function approveRecoveryRequest(
  trustee: Identity,
  trusteeAccountId: string,
  options: Parameters<typeof resealShareForRequest>[1],
): { resealedShare: Uint8Array; approval: Uint8Array } {
  const resealedShare = resealShareForRequest(trustee, options)
  const approval = signDetached(
    recoveryApprovalMessage('trustee', {
      accountId: options.share.accountId,
      signerAccountId: trusteeAccountId,
      setId: options.share.setId,
      requestPublicKey: options.requestPublicKey,
    }),
    identitySignSecret(trustee),
  )
  return { resealedShare, approval }
}

// --- The person recovering ----------------------------------------------------------------------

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

// The new phone waits up to a day, so the request key has to survive a reload. The caller keeps
// the bytes in storage only this phone can read and removes them when the request ends. The key
// opens nothing without enough trustees' answers and the identity checks (trusted-recovery.md).
export function recoveryRequestSecret(request: RecoveryRequest): Uint8Array {
  return reveal(request).slice()
}

export function recoveryRequestFromSecret(secretKey: Uint8Array): RecoveryRequest {
  assertBytes(secretKey, KEY_BYTES, 'secretKey')
  return new RecoveryRequest(INTERNAL, boxPublicKey(secretKey), secretKey.slice())
}

// What the requester sends to collect the responses. Only the holder of the request's secret key can
// derive it, and the server stores SHA-256(proof), so knowing a request id gets nothing.
export function recoveryRequestProof(request: RecoveryRequest): Uint8Array {
  return kdf(reveal(request), 1, KdfContext.requestProof)
}

export async function recoveryRequestProofHash(request: RecoveryRequest): Promise<Uint8Array> {
  return sha256(recoveryRequestProof(request))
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

export interface RecoveredAccount {
  userMasterKey: UserMasterKey
  identity: Identity
  // Replaced identities, as the key bundle keeps them.
  previous: Identity[]
  retired: PublicIdentity[]
  keyBundleVersion: number
  setId: string
  // The next set takes the one after.
  generation: number
  // Positions in `resealedShares` that were unreadable, forged or from another set.
  rejected: number[]
}

interface Candidate {
  index: number
  record: ShareRecord
}

// Requester side. Everything but `identityChecks` comes from the server and is checked against
// them: only share records signed by the identity every check names count, and the keys in the
// bundle must be that identity's. One bad share does not stop recovery while `threshold` good ones
// remain.
//
// The server knows the request key, so it can invent a whole recovery: one helper who lies, or one
// spoofed message, would then be enough (review 2, F3). Hence at least two checks that agree, from
// two helpers. The code cannot tell that they came from two people: the screen must ask the person
// to call a second helper, and must tell them to stop if their old trees do not appear.
//
// Afterwards: rotate the master key (rotateMasterKey) and make a new share set
// (createSocialRecovery).
export async function combineRecoveryShares(
  request: RecoveryRequest,
  options: {
    accountId: string
    // One from each of at least two helpers.
    identityChecks: readonly IdentityCheck[]
    resealedShares: readonly Uint8Array[]
    // The UMK wrapped under the social unlock key.
    wrappedUmk: Uint8Array
    keyBundle: Uint8Array
  },
): Promise<RecoveredAccount> {
  const { accountId, identityChecks, resealedShares, wrappedUmk, keyBundle } = options
  if (new Set(identityChecks).size < MIN_IDENTITY_CHECKS) {
    fail('invalid-argument', 'ask a second helper for the check code')
  }
  for (const check of identityChecks) {
    if (check.accountId !== undefined && check.accountId !== accountId) {
      fail('mismatch', 'the check is for another account')
    }
  }
  const matchesAll = (fingerprint: Uint8Array): boolean =>
    identityChecks.every((check) => check.matches(fingerprint))
  const sets = new Map<string, Candidate[]>()
  const rejected: number[] = []
  let otherIdentity = 0
  for (const [index, sealed] of resealedShares.entries()) {
    let record: ShareRecord
    try {
      const signed = openSealed(sealed, request.publicKey, reveal(request))
      record = decodeSignedShare(signed)
      zero(signed)
    } catch (error) {
      if (!(error instanceof CryptoError)) throw error
      rejected.push(index)
      continue
    }
    const fingerprint = identityFingerprint(record.ownerSignPublicKey, record.ownerBoxPublicKey)
    if (record.accountId !== accountId || !matchesAll(fingerprint)) {
      otherIdentity++
      rejected.push(index)
      zero(record.share)
      continue
    }
    // The owner signed these fields, so shares of one set always agree on them.
    const key = [
      toBase64Url(record.setId),
      record.generation,
      record.threshold,
      record.shareCount,
      toBase64Url(fingerprint),
    ].join('/')
    const set = sets.get(key) ?? []
    set.push({ index, record })
    sets.set(key, set)
  }

  const candidates = [...sets.values()]
    .map((set) => [...new Map(set.map((c) => [c.record.share[KEY_BYTES]!, c])).values()])
    .sort((a, b) => b[0]!.record.generation - a[0]!.record.generation || b.length - a.length)
  try {
    let enough = false
    for (const set of candidates) {
      const first = set[0]!.record
      if (set.length < Math.max(MIN_THRESHOLD, first.threshold)) continue
      enough = true
      const secret = await combine(set.map((candidate) => candidate.record.share))
      const unlockKey = socialUnlockKey(secret)
      zero(secret)
      let userMasterKey: UserMasterKey
      try {
        userMasterKey = unwrapUserMasterKey(unlockKey, wrappedUmk, accountId)
      } catch (error) {
        // The server may offer shares of an old set beside the current wrap.
        if (error instanceof CryptoError && error.code === 'decrypt-failed') continue
        throw error
      } finally {
        unlockKey.dispose()
      }
      const { identity, previous, retired, version } = openKeyBundle(
        userMasterKey,
        keyBundle,
        accountId,
      )
      // The records already match every check, so the bundle must hold exactly their keys.
      if (
        !equalBytes(identity.signPublicKey, first.ownerSignPublicKey) ||
        !equalBytes(identity.boxPublicKey, first.ownerBoxPublicKey)
      ) {
        for (const one of [identity, ...previous]) one.dispose()
        userMasterKey.dispose()
        fail('mismatch', 'the key bundle holds another identity')
      }
      const used = new Set(set.map((candidate) => candidate.index))
      for (const other of sets.values()) {
        for (const { index } of other) if (!used.has(index)) rejected.push(index)
      }
      return {
        userMasterKey,
        identity,
        previous,
        retired,
        keyBundleVersion: version,
        setId: toBase64Url(first.setId),
        generation: first.generation,
        rejected: rejected.sort((a, b) => a - b),
      }
    }
    if (enough) fail('decrypt-failed')
    // Shares signed by someone else are what a forged recovery looks like: say so.
    return fail(otherIdentity > 0 && sets.size === 0 ? 'mismatch' : 'not-enough-shares')
  } finally {
    for (const set of sets.values()) for (const { record } of set) zero(record.share)
  }
}
