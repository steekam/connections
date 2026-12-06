// Recovery kit, trusted-relative (Shamir) recovery and adding a device by QR.
import { createHash } from 'node:crypto'
import fc from 'fast-check'
import { split } from 'shamir-secret-sharing'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  DEVICE_LINK_TTL_MS,
  type DeviceLinkRequest,
  type Reauthentication,
  createDeviceLinkRequest,
  deviceLinkProof,
  deviceLinkProofHash,
  deviceLinkQrText,
  openDeviceLink,
  parseDeviceLinkQrText,
  sealDeviceLink,
} from '../src/device-link'
import { Writer, concat } from '../src/codec'
import { INTERNAL, reveal } from '../src/handles'
import {
  generateIdentity,
  identityBoxSecret,
  identityFingerprint,
  sealKeyBundle,
  signAsIdentity,
  safetyCode,
} from '../src/identity'
import { openSealed, seal } from '../src/primitives'
import {
  RecoveryKit,
  checkRecoveryWords,
  generateRecoveryKit,
  recoveryKitFromQrText,
  recoveryKitFromWords,
  recoveryKitKeys,
  recoveryKitQrText,
  recoveryKitWords,
  suggestRecoveryWords,
} from '../src/recovery-kit'
import { init } from '../src/sodium'
import {
  acceptRecoveryShare,
  combineRecoveryShares,
  createRecoveryRequest,
  createSocialRecovery,
  observeRecoveryRequest,
  recoveryIdentityCheck,
  recoveryRequestProof,
  recoveryRequestProofHash,
  recoveryRequestWords,
  resealShareForRequest,
} from '../src/social-recovery'
import { generateUserMasterKey, wrapUserMasterKey } from '../src/umk'
import {
  type VerifiedIdentity,
  identityCheckFromText,
  identityCheckFromWords,
  identityCheckWords,
  verifyScannedIdentity,
} from '../src/verified-identity'
import { derivePasskeyUnlock } from '../src/unlock'
import {
  asyncErrorCode,
  combinations,
  errorCode,
  expectEveryBitFlipRejected,
  flipBit,
  hex,
  unhex,
  verified,
} from './helpers'

beforeAll(init)

describe('recovery kit', () => {
  // Official BIP39 vectors for 256-bit entropy (github.com/trezor/python-mnemonic, vectors.json).
  test.each([
    ['00', `${'abandon '.repeat(23)}art`],
    [
      '7f',
      'legal winner thank year wave sausage worth useful legal winner thank year wave sausage ' +
        'worth useful legal winner thank year wave sausage worth title',
    ],
    [
      '80',
      'letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount ' +
        'doctor acoustic avoid letter advice cage absurd amount doctor acoustic bless',
    ],
    ['ff', `${'zoo '.repeat(23)}vote`],
  ])('matches the BIP39 vector for entropy 0x%s…', async (byte, words) => {
    const kit = new RecoveryKit(INTERNAL, [unhex(byte.repeat(32))])
    expect((await recoveryKitWords(kit)).join(' ')).toBe(words)
    expect(hex(reveal(await recoveryKitFromWords(words)))).toBe(byte.repeat(32))
  })

  test('words and QR text restore the same keys', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ minLength: 32, maxLength: 32 }), async (entropy) => {
        const kit = new RecoveryKit(INTERNAL, [new Uint8Array(entropy)])
        const words = await recoveryKitWords(kit)
        expect(words).toHaveLength(24)
        // Typed the way a person might: numbered, capitals, punctuation, four letters only.
        const typed = words.map((w, i) => `${i + 1}. ${w.slice(0, 4).toUpperCase()},`).join('\n')
        expect(reveal(await recoveryKitFromWords(typed))).toEqual(reveal(kit))
        expect(reveal(await recoveryKitFromWords(words))).toEqual(reveal(kit))
        expect(reveal(recoveryKitFromQrText(recoveryKitQrText(kit)))).toEqual(reveal(kit))
      }),
      { numRuns: 50 },
    )
  })

  test('checksum and word-by-word feedback', async () => {
    expect(await asyncErrorCode(() => recoveryKitFromWords('abandon '.repeat(24)))).toBe(
      'bad-checksum',
    )
    expect(await asyncErrorCode(() => recoveryKitFromWords('abandon '.repeat(23)))).toBe(
      'malformed',
    )
    const check = checkRecoveryWords('abandon abandonx xyz lega')
    expect(check.words.map((entry) => entry.word)).toEqual(['abandon', null, null, 'legal'])
    expect(check.complete).toBe(false)
    expect(suggestRecoveryWords('aban')).toEqual(['abandon'])
    expect(suggestRecoveryWords('ab', 3)).toEqual(['abandon', 'ability', 'able'])
    expect(suggestRecoveryWords('')).toEqual([])
  })

  // The checksum is 8 bits, so a wrong word slips through about 1 time in 256.
  test('catches nearly every single wrong word', async () => {
    const words = `${'abandon '.repeat(23)}art`.split(' ')
    const replacements = ['ability', 'zoo', 'legal', 'wave', 'letter', 'cage', 'dog', 'cat']
    let accepted = 0
    for (let position = 0; position < 24; position++) {
      for (const replacement of replacements) {
        const changed = words.with(position, replacement)
        if ((await asyncErrorCode(() => recoveryKitFromWords(changed))) === 'accepted') accepted++
      }
    }
    expect(accepted).toBeLessThan(8)
  })

  test('derives distinct values and rejects bad QR text', () => {
    const kit = generateRecoveryKit()
    const keys = recoveryKitKeys(kit)
    expect(keys.kitId).toHaveLength(16)
    const values = [reveal(kit), keys.authKey, reveal(keys.unlockKey)].map(hex)
    expect(new Set(values).size).toBe(3)
    const text = recoveryKitQrText(kit)
    expect(text).toMatch(/^TAWI-RK1:[A-Z2-7]{52}$/)
    expect(errorCode(() => recoveryKitFromQrText('TAWI-DL1:AAAA'))).toBe('wrong-purpose')
    expect(errorCode(() => recoveryKitFromQrText(text.slice(0, -2)))).toBe('malformed')
    expect(errorCode(() => recoveryKitFromQrText(`${text.slice(0, -1)}1`))).toBe('malformed')
  })
})

const DELAY = 24 * 60 * 60
const FIRST_SEEN = 1_795_000_000_000
const LATER = FIRST_SEEN + DELAY * 1000

// An owner with trustees, a lost device, and a new device asking to recover.
async function recovery(threshold = 3, count = 5) {
  const umk = generateUserMasterKey()
  const owner = generateIdentity()
  const ownerCard = verified(owner, 'account-1')
  const keyBundle = sealKeyBundle(umk, owner, 'account-1', 1)
  const trustees = Array.from({ length: count }, (_, i) => ({
    accountId: `trustee-${i}`,
    identity: generateIdentity(),
  }))
  const social = await createSocialRecovery({
    accountId: 'account-1',
    owner,
    generation: 1,
    threshold,
    delaySeconds: DELAY,
    trustees: trustees.map((t) => verified(t.identity, t.accountId)),
  })
  const wrappedUmk = wrapUserMasterKey(social.unlockKey, umk, 'account-1')
  const held = trustees.map((t, i) =>
    acceptRecoveryShare(t.identity, social.shares[i]!.sealedShare, ownerCard, undefined),
  )
  const request = createRecoveryRequest()
  const reseal = (i: number, override: Partial<Parameters<typeof resealShareForRequest>[1]> = {}) =>
    resealShareForRequest(trustees[i]!.identity, {
      share: held[i]!,
      sealedShare: social.shares[i]!.sealedShare,
      requestPublicKey: request.publicKey,
      heardWords: recoveryRequestWords(request.publicKey),
      sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
      now: LATER,
      ...override,
    })
  const resealed = trustees.map((_, i) => reseal(i))
  // One check from each of two helpers.
  const identityCheck = identityCheckFromText(recoveryIdentityCheck(held[0]!).text)
  const second = identityCheckFromWords(recoveryIdentityCheck(held[1]!).words)
  const identityChecks = [identityCheck, second]
  const recover = (
    resealedShares: Uint8Array[],
    override: Partial<Parameters<typeof combineRecoveryShares>[1]> = {},
  ) =>
    combineRecoveryShares(request, {
      accountId: 'account-1',
      identityChecks,
      resealedShares,
      wrappedUmk,
      keyBundle,
      ...override,
    })
  return {
    umk,
    owner,
    ownerCard,
    keyBundle,
    trustees,
    social,
    wrappedUmk,
    held,
    request,
    reseal,
    resealed,
    identityCheck,
    identityChecks,
    recover,
  }
}

describe('trusted-relative recovery', () => {
  test('every 3 of 5 rebuilds the account, and so do 4 and 5', async () => {
    const { umk, owner, resealed, recover, social } = await recovery()
    const subsets = [3, 4, 5].flatMap((size) => combinations(resealed, size))
    expect(subsets).toHaveLength(16)
    for (const subset of subsets) {
      const result = await recover(subset.reverse())
      expect(reveal(result.userMasterKey)).toEqual(reveal(umk))
      expect(result.identity.signPublicKey).toEqual(owner.signPublicKey)
      expect(result).toMatchObject({ keyBundleVersion: 1, setId: social.setId, rejected: [] })
    }
  })

  test('the eight spoken words work like the full fingerprint', async () => {
    const { held, resealed, recover, umk } = await recovery()
    const { words } = recoveryIdentityCheck(held[1]!)
    expect(words).toHaveLength(8)
    // Typed the way a person might.
    const spoken = () => identityCheckFromWords(words.map((w) => w.slice(0, 4)).join(', '))
    const result = await recover(resealed, { identityChecks: [spoken(), spoken()] })
    expect(reveal(result.userMasterKey)).toEqual(reveal(umk))
    const other = identityCheckWords(generateIdentity().signPublicKey)
    expect(
      await asyncErrorCode(() =>
        recover(resealed, {
          identityChecks: [identityCheckFromWords(other), identityCheckFromWords(other)],
        }),
      ),
    ).toBe('mismatch')
    expect(errorCode(() => identityCheckFromWords(words.slice(1)))).toBe('malformed')
  })

  // Crypto review H1: the server knows the request key and can seal anything to it.
  test('a server cannot forge a recovery with trustees and keys of its own', async () => {
    const real = await recovery()
    const forged = await recovery()
    // The server's own identity, master key, shares and bundle, resealed to the real request.
    const shares = forged.trustees.map((t, i) =>
      resealShareForRequest(t.identity, {
        share: forged.held[i]!,
        sealedShare: forged.social.shares[i]!.sealedShare,
        requestPublicKey: real.request.publicKey,
        heardWords: recoveryRequestWords(real.request.publicKey),
        sighting: observeRecoveryRequest(real.request.publicKey, FIRST_SEEN),
        now: LATER,
      }),
    )
    const attempt = () =>
      combineRecoveryShares(real.request, {
        accountId: 'account-1',
        // What the trustees told the person, outside the server.
        identityChecks: real.identityChecks,
        resealedShares: shares,
        wrappedUmk: forged.wrappedUmk,
        keyBundle: forged.keyBundle,
      })
    expect(await asyncErrorCode(attempt)).toBe('mismatch')
  })

  // Review 2, F3: one helper who lies (or one spoofed message) and the server.
  test('one false check is not enough, with all the rest forged to match it', async () => {
    const real = await recovery()
    const forged = await recovery()
    const shares = forged.trustees.map((t, i) =>
      resealShareForRequest(t.identity, {
        share: forged.held[i]!,
        sealedShare: forged.social.shares[i]!.sealedShare,
        requestPublicKey: real.request.publicKey,
        heardWords: recoveryRequestWords(real.request.publicKey),
        sighting: observeRecoveryRequest(real.request.publicKey, FIRST_SEEN),
        now: LATER,
      }),
    )
    const attempt = (identityChecks: Parameters<typeof real.recover>[1] & object) =>
      asyncErrorCode(() =>
        combineRecoveryShares(real.request, {
          accountId: 'account-1',
          resealedShares: shares,
          wrappedUmk: forged.wrappedUmk,
          keyBundle: forged.keyBundle,
          identityChecks: real.identityChecks,
          ...identityChecks,
        }),
      )
    const lie = forged.identityCheck
    expect(await attempt({ identityChecks: [lie] })).toBe('invalid-argument')
    // The same check handed in twice is one check.
    expect(await attempt({ identityChecks: [lie, lie] })).toBe('invalid-argument')
    expect(await attempt({ identityChecks: [lie, real.identityCheck] })).toBe('mismatch')
    expect(await attempt({ identityChecks: [real.identityCheck, lie] })).toBe('mismatch')
    // Both helpers lying (or both conversations faked) still succeeds: the stated limit.
    expect(await attempt({ identityChecks: forged.identityChecks })).toBe('accepted')
  })

  // The share records and the key bundle are checked separately: each test breaks only one.
  test('shares signed by another identity are a forgery, even beside the true account', async () => {
    const real = await recovery()
    const forged = await recovery()
    const shares = [0, 1, 2].map((i) =>
      resealShareForRequest(forged.trustees[i]!.identity, {
        share: forged.held[i]!,
        sealedShare: forged.social.shares[i]!.sealedShare,
        requestPublicKey: real.request.publicKey,
        heardWords: recoveryRequestWords(real.request.publicKey),
        sighting: observeRecoveryRequest(real.request.publicKey, FIRST_SEEN),
        now: LATER,
      }),
    )
    expect(await asyncErrorCode(() => real.recover(shares))).toBe('mismatch')
  })

  test('a real share set cannot be paired with another key bundle or master key', async () => {
    const { resealed, recover, umk } = await recovery()
    const other = generateIdentity()
    expect(
      await asyncErrorCode(() =>
        recover(resealed, { keyBundle: sealKeyBundle(umk, other, 'account-1', 1) }),
      ),
    ).toBe('mismatch')
    const foreignWrap = wrapUserMasterKey((await recovery()).social.unlockKey, umk, 'account-1')
    expect(await asyncErrorCode(() => recover(resealed, { wrappedUmk: foreignWrap }))).toBe(
      'decrypt-failed',
    )
  })

  test('fewer than the threshold is refused, whatever the shares say', async () => {
    const { resealed, recover } = await recovery()
    for (const subset of [1, 2].flatMap((size) => combinations(resealed, size))) {
      expect(await asyncErrorCode(() => recover(subset))).toBe('not-enough-shares')
    }
    expect(await asyncErrorCode(() => recover([]))).toBe('not-enough-shares')
    // The same share three times is still one share.
    const [a] = resealed as [Uint8Array]
    expect(await asyncErrorCode(() => recover([a, a, a]))).toBe('not-enough-shares')
  })

  test('a share set that claims a threshold of 1 or a set of 6 is refused by trustee and requester', async () => {
    const { owner, ownerCard, trustees, request, recover, identityCheck } = await recovery()
    // Signed by the real owner key, as if an old or modified app had made it.
    const record = (x: number, threshold = 1, count = 5) => {
      const body = new Writer()
        .u8(0x0c)
        .u8(1)
        .id('account-1', 'accountId')
        .fixed(new Uint8Array(16), 16)
        .u32(1)
        .u8(threshold)
        .u8(count)
        .u32(0)
        .fixed(owner.signPublicKey, 32)
        .fixed(owner.boxPublicKey, 32)
        .fixed(verified(trustees[0]!.identity, 't').fingerprint, 32)
        .fixed(new Uint8Array(33).fill(x), 33)
        .finish()
      return concat(body, signAsIdentity(owner, 'recovery-share', body))
    }
    const card = identityFingerprint(owner.signPublicKey, owner.boxPublicKey)
    expect(identityCheck.matches(card)).toBe(true)
    const weak = [1, 2, 3].map((x) => seal(record(x), request.publicKey))
    expect(await asyncErrorCode(() => recover(weak))).toBe('not-enough-shares')
    const [trustee] = trustees
    for (const [threshold, count] of [
      [1, 5],
      [1, 3],
      [2, 6],
      [3, 2],
    ] as const) {
      const toTrustee = seal(record(1, threshold, count), trustee!.identity.boxPublicKey)
      expect(
        errorCode(() => acceptRecoveryShare(trustee!.identity, toTrustee, ownerCard, undefined)),
      ).toBe('malformed')
    }
    // The same record with an allowed shape is accepted: only the shape was wrong.
    const fine = seal(record(1, 2, 3), trustee!.identity.boxPublicKey)
    expect(
      errorCode(() => acceptRecoveryShare(trustee!.identity, fine, ownerCard, undefined)),
    ).toBe('accepted')
  })

  test('bad shares are named and do not stop recovery', async () => {
    const { resealed, recover, request, umk } = await recovery()
    const [a, b, c, d] = resealed as [Uint8Array, Uint8Array, Uint8Array, Uint8Array]
    const junk = seal(new Uint8Array(100), request.publicKey)
    const result = await recover([flipBit(a, 500), b, junk, c, d])
    expect(result.rejected).toEqual([0, 2])
    expect(reveal(result.userMasterKey)).toEqual(reveal(umk))
    // Altered plaintext resealed to the request: the owner's signature no longer verifies.
    const plain = openSealed(a, request.publicKey, reveal(request))
    const altered = seal(flipBit(plain, (plain.length - 64 - 5) * 8), request.publicKey)
    expect((await recover([altered, b, c, d])).rejected).toEqual([0])
  })

  test('every bit of a share record is covered by the owner signature or checked', async () => {
    const { resealed, recover, request } = await recovery(3, 3)
    const [a, b, c] = resealed as [Uint8Array, Uint8Array, Uint8Array]
    const plain = openSealed(a, request.publicKey, reveal(request))
    for (let byte = 0; byte < plain.length; byte++) {
      const altered = seal(flipBit(plain, byte * 8), request.publicKey)
      expect(await asyncErrorCode(() => recover([altered, b, c]))).toBe('not-enough-shares')
    }
  })

  test('an older share set beside the current one does not confuse recovery', async () => {
    const { owner, trustees, resealed, recover, request } = await recovery()
    const older = await createSocialRecovery({
      accountId: 'account-1',
      owner,
      generation: 2,
      threshold: 3,
      delaySeconds: 0,
      trustees: trustees.map((t) => verified(t.identity, t.accountId)),
    })
    const card = verified(owner, 'account-1')
    const old = trustees.map((t, i) => {
      const sealedShare = older.shares[i]!.sealedShare
      return resealShareForRequest(t.identity, {
        share: acceptRecoveryShare(t.identity, sealedShare, card, undefined),
        sealedShare,
        requestPublicKey: request.publicKey,
        heardWords: recoveryRequestWords(request.publicKey),
        sighting: observeRecoveryRequest(request.publicKey, FIRST_SEEN),
        now: FIRST_SEEN,
      })
    })
    const result = await recover([...old, ...resealed.slice(0, 3)])
    expect(result.rejected).toEqual([0, 1, 2, 3, 4])
  })

  test('shares for one request cannot be opened by another', async () => {
    const { resealed, identityChecks, wrappedUmk, keyBundle } = await recovery()
    expect(
      await asyncErrorCode(() =>
        combineRecoveryShares(createRecoveryRequest(), {
          accountId: 'account-1',
          identityChecks,
          resealedShares: resealed,
          wrappedUmk,
          keyBundle,
        }),
      ),
    ).toBe('not-enough-shares')
  })

  test('the identity check is for one account', async () => {
    const { resealed, recover } = await recovery()
    expect(await asyncErrorCode(() => recover(resealed, { accountId: 'account-2' }))).toBe(
      'mismatch',
    )
  })

  test('a trustee accepts only a share signed by the owner they know', async () => {
    const { trustees, social, ownerCard } = await recovery()
    const forged = await recovery()
    const [first] = trustees
    expect(
      errorCode(() =>
        acceptRecoveryShare(
          forged.trustees[0]!.identity,
          forged.social.shares[0]!.sealedShare,
          ownerCard,
          undefined,
        ),
      ),
    ).toBe('mismatch')
    expect(
      errorCode(() =>
        acceptRecoveryShare(
          trustees[1]!.identity,
          social.shares[0]!.sealedShare,
          ownerCard,
          undefined,
        ),
      ),
    ).toBe('decrypt-failed')
    expectEveryBitFlipRejected(social.shares[0]!.sealedShare, (data) =>
      acceptRecoveryShare(first!.identity, data, ownerCard, undefined),
    )
  })

  test('a share sealed on to another trustee is refused', async () => {
    const { trustees, social, ownerCard } = await recovery()
    const [a, b] = trustees as [(typeof trustees)[0], (typeof trustees)[0]]
    const plain = openSealed(
      social.shares[0]!.sealedShare,
      a.identity.boxPublicKey,
      identityBoxSecret(a.identity),
    )
    const moved = seal(plain, b.identity.boxPublicKey)
    expect(errorCode(() => acceptRecoveryShare(b.identity, moved, ownerCard, undefined))).toBe(
      'wrong-context',
    )
  })

  test('the trustee must type the words of this request', async () => {
    const { reseal, request } = await recovery()
    const words = recoveryRequestWords(request.publicKey)
    const code = (heardWords: string | string[]) => errorCode(() => reseal(0, { heardWords }))
    expect(code(words.map((word) => word.slice(0, 4).toUpperCase()).join(' '))).toBe('accepted')
    // The server shows the trustee a key of its own instead of the user's.
    expect(code(recoveryRequestWords(createRecoveryRequest().publicKey))).toBe('mismatch')
    expect(code(words.slice(0, 4))).toBe('mismatch')
    expect(code([...words, 'zoo'])).toBe('mismatch')
    expect(code([words[1]!, words[0]!, ...words.slice(2)])).toBe('mismatch')
    expect(code('')).toBe('mismatch')
  })

  test('the delay runs from first sight, on the trustee clock', async () => {
    const { reseal, request } = await recovery()
    const at = (now: number) => errorCode(() => reseal(0, { now }))
    expect(at(FIRST_SEEN)).toBe('too-early')
    expect(at(LATER - 1)).toBe('too-early')
    expect(at(FIRST_SEEN - 1)).toBe('too-early')
    expect(at(Number.NaN)).toBe('too-early')
    expect(at(LATER)).toBe('accepted')
    // A sighting of an earlier request does not count for this one.
    const sighting = observeRecoveryRequest(createRecoveryRequest().publicKey, 0)
    expect(errorCode(() => reseal(0, { sighting }))).toBe('wrong-context')
    expect(request.publicKey).toHaveLength(32)
  })

  test('the trustee refuses a share other than the one they accepted', async () => {
    const { reseal, held, owner, trustees } = await recovery()
    const replaced = await createSocialRecovery({
      accountId: 'account-1',
      owner,
      generation: 2,
      threshold: 3,
      delaySeconds: 0,
      trustees: trustees.map((t) => verified(t.identity, t.accountId)),
    })
    expect(errorCode(() => reseal(0, { sealedShare: replaced.shares[0]!.sealedShare }))).toBe(
      'mismatch',
    )
    expect(held[0]!.delaySeconds).toBe(DELAY)
  })

  test('the request proof is secret to the requester', async () => {
    const request = createRecoveryRequest()
    const proof = recoveryRequestProof(request)
    expect(proof).toHaveLength(32)
    expect(proof).toEqual(recoveryRequestProof(request))
    expect(proof).not.toEqual(recoveryRequestProof(createRecoveryRequest()))
    expect(await recoveryRequestProofHash(request)).toEqual(
      new Uint8Array(createHash('sha256').update(proof).digest()),
    )
    expect(JSON.stringify(request)).not.toContain(Array.from(proof.subarray(0, 4)).join(','))
  })

  test('each setup has its own secret and set id', async () => {
    const a = await recovery()
    const b = await recovery()
    expect(a.social.setId).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(b.social.setId).not.toBe(a.social.setId)
    expect(reveal(b.social.unlockKey)).not.toEqual(reveal(a.social.unlockKey))
  })

  test('every threshold from 2 up to 5 trustees', { timeout: 30_000 }, async () => {
    for (let count = 3; count <= 5; count++) {
      for (let threshold = 2; threshold <= count; threshold++) {
        const { umk, resealed, recover } = await recovery(threshold, count)
        for (const subset of combinations(resealed, threshold)) {
          expect(reveal((await recover(subset)).userMasterKey)).toEqual(reveal(umk))
        }
      }
    }
  })

  // Our code refuses early; this checks that the library itself reveals nothing below threshold.
  test('the underlying split does not yield the secret below the threshold', async () => {
    const { combine } = await import('shamir-secret-sharing')
    for (let run = 0; run < 20; run++) {
      const secret = crypto.getRandomValues(new Uint8Array(32))
      const shares = await split(secret, 5, 3)
      for (const pair of combinations(shares, 2)) {
        expect(hex(await combine(pair))).not.toBe(hex(secret))
      }
    }
  })

  test('refuses bad configurations', async () => {
    const owner = generateIdentity()
    const [a, b, c] = ['a', 'b', 'c'].map((id) => verified(generateIdentity(), id)) as [
      VerifiedIdentity,
      VerifiedIdentity,
      VerifiedIdentity,
    ]
    const code = (threshold: number, trustees: VerifiedIdentity[], delaySeconds = DELAY) =>
      asyncErrorCode(() =>
        createSocialRecovery({
          accountId: 'me',
          owner,
          generation: 1,
          threshold,
          delaySeconds,
          trustees,
        }),
      )
    expect(await code(3, [a, b, c])).toBe('accepted')
    expect(await code(2, [a, b, c])).toBe('accepted')
    expect(await code(1, [a, b, c])).toBe('invalid-argument')
    expect(await code(0, [a, b, c])).toBe('invalid-argument')
    expect(await code(4, [a, b, c])).toBe('invalid-argument')
    // Fewer than three people, or more than five.
    expect(await code(2, [a, b])).toBe('invalid-argument')
    const many = ['d', 'e', 'f'].map((id) => verified(generateIdentity(), id))
    expect(await code(3, [a, b, c, ...many.slice(0, 2)])).toBe('accepted')
    expect(await code(3, [a, b, c, ...many])).toBe('invalid-argument')
    expect(await code(3.5, [a, b, c])).toBe('invalid-argument')
    expect(await code(3, [a, b, c], -1)).toBe('invalid-argument')
    expect(await code(3, [a, a, b])).toBe('invalid-argument')
    // The same keys under two account ids.
    const twin = generateIdentity()
    expect(await code(3, [verified(twin, 'x'), verified(twin, 'y'), a])).toBe('invalid-argument')
    expect(await code(3, [a, b, verified(generateIdentity(), 'me')])).toBe('invalid-argument')
    expect(await code(3, [a, b, verified(owner, 'alias')])).toBe('invalid-argument')
    // A public key from the server does not type-check, and a cast does not get past either.
    const forged = { accountId: 'z', boxPublicKey: generateIdentity().boxPublicKey }
    expect(await code(3, [a, b, forged as unknown as VerifiedIdentity])).toBe('invalid-argument')
  })

  test('request words are six list words that follow the key', () => {
    const a = createRecoveryRequest()
    const words = recoveryRequestWords(a.publicKey)
    expect(words).toHaveLength(6)
    expect(checkRecoveryWords(words).words.every((w) => w.word !== null)).toBe(true)
    expect(recoveryRequestWords(a.publicKey)).toEqual(words)
    expect(recoveryRequestWords(createRecoveryRequest().publicKey)).not.toEqual(words)
  })
})

describe('adding a device by QR', () => {
  const NOW = 1_795_000_000_000

  function oldDevice() {
    const umk = generateUserMasterKey()
    const passkey = derivePasskeyUnlock(new Uint8Array(32).fill(1))
    const wrappedUmk = wrapUserMasterKey(passkey, umk, 'account-1')
    const reauthenticate = () =>
      Promise.resolve({
        unlockKey: derivePasskeyUnlock(new Uint8Array(32).fill(1)),
        wrappedUmk,
      })
    const identity = generateIdentity()
    const keyBundle = sealKeyBundle(umk, identity, 'account-1', 1)
    return { umk, identity, keyBundle, wrappedUmk, reauthenticate }
  }

  const link = (request: DeviceLinkRequest, at = NOW) =>
    parseDeviceLinkQrText(deviceLinkQrText(request), at)

  test('the scanned request receives the master key', async () => {
    const { umk, identity, keyBundle, reauthenticate } = oldDevice()
    const request = createDeviceLinkRequest(NOW)
    const text = deviceLinkQrText(request)
    expect(text).toMatch(/^TAWI-DL1:[A-Z2-7]{90}$/)
    const scanned = parseDeviceLinkQrText(` ${text}\n`, NOW)
    expect(scanned).toEqual({
      requestId: request.requestId,
      publicKey: request.publicKey,
      expiresAt: NOW + DEVICE_LINK_TTL_MS,
    })
    const sealed = await sealDeviceLink({
      scanned,
      accountId: 'account-1',
      accountName: 'Wanjiru',
      reauthenticate,
      now: () => NOW,
    })
    const pending = openDeviceLink(request, sealed, { keyBundle, now: NOW })
    expect(pending).toMatchObject({ accountId: 'account-1', accountName: 'Wanjiru' })
    // Nothing usable before the person confirms (review 2, F14).
    expect(Object.keys(pending).sort()).toEqual([
      'accountId',
      'accountName',
      'confirm',
      'reject',
      'safetyCode',
      'trees',
    ])
    expect(pending.trees).toEqual([])
    expect(pending.safetyCode).toBe(safetyCode(identity.signPublicKey, identity.boxPublicKey))
    const linked = pending.confirm()
    expect(reveal(linked.userMasterKey)).toEqual(reveal(umk))
    expect(linked.identity.signPublicKey).toEqual(identity.signPublicKey)
    expect(errorCode(() => pending.confirm())).toBe('invalid-argument')
    const refused = openDeviceLink(request, sealed, { keyBundle, now: NOW })
    refused.reject()
    expect(errorCode(() => refused.confirm())).toBe('invalid-argument')
  })

  test('shared trees travel with the link, sealed like the master key', async () => {
    const { keyBundle, reauthenticate } = oldDevice()
    const request = createDeviceLinkRequest(NOW)
    const trees = [
      { treeId: 'tree-1', head: { seq: 4, hash: new Uint8Array(32).fill(7) }, meId: 'person-1' },
      { treeId: 'tree-2', head: { seq: 0, hash: new Uint8Array(32).fill(9) } },
    ]
    const sealed = await sealDeviceLink({
      scanned: link(request),
      accountId: 'account-1',
      accountName: 'Wanjiru',
      trees,
      reauthenticate,
      now: () => NOW,
    })
    const pending = openDeviceLink(request, sealed, { keyBundle, now: NOW })
    expect(pending.trees).toEqual(trees)
    expect(pending.confirm().trees).toEqual(trees)
    // A phone that is not the one that showed the code reads nothing.
    expect(() =>
      openDeviceLink(createDeviceLinkRequest(NOW), sealed, { keyBundle, now: NOW }),
    ).toThrow()
    // More than the app ever sends is refused before it is sealed.
    const many = Array.from({ length: 9 }, (_, i) => ({ ...trees[0]!, treeId: `tree-${i}` }))
    expect(
      await asyncErrorCode(() =>
        sealDeviceLink({
          scanned: link(request),
          accountId: 'account-1',
          accountName: 'Wanjiru',
          trees: many,
          reauthenticate,
          now: () => NOW,
        }),
      ),
    ).toBe('invalid-argument')
  })

  test('only the new phone can prove it made the request', async () => {
    const request = createDeviceLinkRequest(NOW)
    const proof = deviceLinkProof(request)
    expect(deviceLinkProof(request)).toEqual(proof)
    expect(deviceLinkProof(createDeviceLinkRequest(NOW))).not.toEqual(proof)
    // Nothing the code shows gives it away.
    expect(proof).not.toEqual(request.publicKey)
    expect(hex(await deviceLinkProofHash(request))).toBe(
      createHash('sha256').update(proof).digest('hex'),
    )
  })

  test('someone else answering the code shows another safety code', async () => {
    const mine = oldDevice()
    const attacker = oldDevice()
    const request = createDeviceLinkRequest(NOW)
    const sealed = await sealDeviceLink({
      scanned: link(request),
      accountId: 'account-1',
      accountName: 'Wanjiru',
      reauthenticate: attacker.reauthenticate,
      now: () => NOW,
    })
    const pending = openDeviceLink(request, sealed, { keyBundle: attacker.keyBundle, now: NOW })
    expect(pending.accountName).toBe('Wanjiru')
    expect(pending.safetyCode).not.toBe(
      safetyCode(mine.identity.signPublicKey, mine.identity.boxPublicKey),
    )
  })

  test('nothing is sealed unless the person unlocks again', async () => {
    const { wrappedUmk, reauthenticate } = oldDevice()
    const scanned = link(createDeviceLinkRequest(NOW))
    const seal = (override: () => Promise<Reauthentication>) =>
      sealDeviceLink({
        scanned,
        accountId: 'account-1',
        accountName: 'Wanjiru',
        reauthenticate: override,
        now: () => NOW,
      })
    const wrong = derivePasskeyUnlock(new Uint8Array(32).fill(2))
    expect(
      await asyncErrorCode(() => seal(() => Promise.resolve({ unlockKey: wrong, wrappedUmk }))),
    ).toBe('decrypt-failed')
    expect(wrong.disposed).toBe(true)
    await expect(seal(() => Promise.reject(new Error('cancelled')))).rejects.toThrow('cancelled')
    // The unlock key is used once.
    const used = await reauthenticate()
    await seal(() => Promise.resolve(used))
    expect(used.unlockKey.disposed).toBe(true)
    expect(await asyncErrorCode(() => seal(() => Promise.resolve(used)))).toBe('disposed')
  })

  test('codes expire after two minutes, even while the person is unlocking', async () => {
    const { reauthenticate } = oldDevice()
    const request = createDeviceLinkRequest(NOW)
    expect(DEVICE_LINK_TTL_MS).toBe(120_000)
    expect(errorCode(() => link(request, NOW + DEVICE_LINK_TTL_MS))).toBe('accepted')
    expect(errorCode(() => link(request, NOW + DEVICE_LINK_TTL_MS + 1))).toBe('expired')
    // A code made to last an hour is refused.
    expect(errorCode(() => link(createDeviceLinkRequest(NOW + 3_600_000), NOW))).toBe('expired')

    let clock = NOW
    const slow = async () => {
      clock = NOW + DEVICE_LINK_TTL_MS + 1
      return reauthenticate()
    }
    const scanned = link(request)
    const options = {
      scanned,
      accountId: 'account-1',
      accountName: 'Wanjiru',
      now: () => clock,
    }
    expect(await asyncErrorCode(() => sealDeviceLink({ ...options, reauthenticate: slow }))).toBe(
      'expired',
    )
    let asked = false
    const spy = () => {
      asked = true
      return reauthenticate()
    }
    expect(await asyncErrorCode(() => sealDeviceLink({ ...options, reauthenticate: spy }))).toBe(
      'expired',
    )
    expect(asked).toBe(false)
  })

  test('wrong request, late opening, tampering and bad QR text', async () => {
    const { keyBundle, reauthenticate } = oldDevice()
    const open = (request: DeviceLinkRequest, data: Uint8Array, now = NOW) =>
      openDeviceLink(request, data, { keyBundle, now })
    const request = createDeviceLinkRequest(NOW)
    const options = {
      accountId: 'account-1',
      accountName: 'Wanjiru',
      reauthenticate,
      now: () => NOW,
    }
    const sealed = await sealDeviceLink({ ...options, scanned: link(request) })
    expect(errorCode(() => open(createDeviceLinkRequest(NOW), sealed))).toBe('decrypt-failed')
    expect(errorCode(() => open(request, sealed, NOW + 600_000))).toBe('expired')
    // Sealed to the right key but answering another request id.
    const mismatched = await sealDeviceLink({
      ...options,
      scanned: { ...link(request), requestId: new Uint8Array(16) },
    })
    expect(errorCode(() => open(request, mismatched))).toBe('wrong-context')
    expectEveryBitFlipRejected(sealed, (data) => open(request, data))
    expect(errorCode(() => parseDeviceLinkQrText('TAWI-RK1:AAAA'))).toBe('unsupported-format')
    expect(errorCode(() => parseDeviceLinkQrText('TAWI-DL1:AAAA'))).toBe('malformed')
  })

  test('every other scanner refuses a device-link code with a warning', () => {
    const text = deviceLinkQrText(createDeviceLinkRequest(NOW))
    for (const parse of [verifyScannedIdentity, identityCheckFromText, recoveryKitFromQrText]) {
      expect(errorCode(() => parse(text))).toBe('wrong-purpose')
    }
  })
})
