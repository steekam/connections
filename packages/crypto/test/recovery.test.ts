// Recovery kit, trusted-relative (Shamir) recovery and adding a device by QR.
import fc from 'fast-check'
import { split } from 'shamir-secret-sharing'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  createDeviceLinkRequest,
  deviceLinkQrText,
  openDeviceLink,
  parseDeviceLinkQrText,
  sealDeviceLink,
} from '../src/device-link'
import { INTERNAL, reveal } from '../src/handles'
import { generateIdentity } from '../src/identity'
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
  combineRecoveryShares,
  createRecoveryRequest,
  createSocialRecovery,
  recoveryRequestWords,
  resealShareForRequest,
} from '../src/social-recovery'
import { generateUserMasterKey, unwrapUserMasterKey, wrapUserMasterKey } from '../src/umk'
import type { VerifiedIdentity } from '../src/verified-identity'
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

describe('trusted-relative recovery', () => {
  async function setup(threshold = 3, count = 5) {
    const umk = generateUserMasterKey()
    const trustees = Array.from({ length: count }, (_, i) => ({
      trusteeId: `trustee-${i}`,
      identity: generateIdentity(),
    }))
    const social = await createSocialRecovery({
      accountId: 'account-1',
      threshold,
      trustees: trustees.map((t) => verified(t.identity, t.trusteeId)),
    })
    const wrapped = wrapUserMasterKey(social.unlockKey, umk, 'account-1')
    const request = createRecoveryRequest()
    const resealed = trustees.map((t, i) =>
      resealShareForRequest(t.identity, social.shares[i]!.sealedShare, {
        accountId: 'account-1',
        requestPublicKey: request.publicKey,
      }),
    )
    const recover = (shares: Uint8Array[], accountId = 'account-1') =>
      combineRecoveryShares(request, accountId, shares)
    return { umk, trustees, social, wrapped, request, resealed, recover }
  }

  test('every 3 of 5 rebuilds the key, and so do 4 and 5', async () => {
    const { umk, wrapped, resealed, recover } = await setup()
    const subsets = [3, 4, 5].flatMap((size) => combinations(resealed, size))
    expect(subsets).toHaveLength(16)
    for (const subset of subsets) {
      const unlockKey = await recover(subset.reverse())
      expect(reveal(unwrapUserMasterKey(unlockKey, wrapped, 'account-1'))).toEqual(reveal(umk))
    }
  })

  test('each setup has its own set id', async () => {
    const a = await setup()
    expect(a.social.setId).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect((await setup()).social.setId).not.toBe(a.social.setId)
  })

  test('fewer than the threshold is refused', async () => {
    const { resealed, recover } = await setup()
    for (const subset of [1, 2].flatMap((size) => combinations(resealed, size))) {
      expect(await asyncErrorCode(() => recover(subset))).toBe('not-enough-shares')
    }
    expect(await asyncErrorCode(() => recover([]))).toBe('not-enough-shares')
  })

  test('every threshold up to 5 trustees', { timeout: 30_000 }, async () => {
    for (let count = 2; count <= 5; count++) {
      for (let threshold = 2; threshold <= count; threshold++) {
        const { umk, wrapped, resealed, recover } = await setup(threshold, count)
        for (const subset of combinations(resealed, threshold)) {
          const unlockKey = await recover(subset)
          expect(reveal(unwrapUserMasterKey(unlockKey, wrapped, 'account-1'))).toEqual(reveal(umk))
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

  test('refuses mixed, duplicate, foreign and tampered shares', async () => {
    const { resealed, recover, trustees, social, request } = await setup()
    const [a, b, c] = resealed as [Uint8Array, Uint8Array, Uint8Array]
    expect(await asyncErrorCode(() => recover([a, b, b]))).toBe('invalid-argument')
    expect(await asyncErrorCode(() => recover([a, b, c], 'account-2'))).toBe('wrong-context')
    const second = await setup()
    const foreign = resealShareForRequest(
      second.trustees[2]!.identity,
      second.social.shares[2]!.sealedShare,
      { accountId: 'account-1', requestPublicKey: request.publicKey },
    )
    expect(await asyncErrorCode(() => recover([a, b, foreign]))).toBe('wrong-context')
    expect(await asyncErrorCode(() => recover([a, b, flipBit(c, 500)]))).toBe('decrypt-failed')
    // Shares for one request cannot be opened by another.
    expect(
      await asyncErrorCode(() =>
        combineRecoveryShares(createRecoveryRequest(), 'account-1', [a, b, c]),
      ),
    ).toBe('decrypt-failed')
    // A trustee can open only their own share, and only for the right account.
    const target = { accountId: 'account-1', requestPublicKey: request.publicKey }
    expect(
      errorCode(() =>
        resealShareForRequest(trustees[1]!.identity, social.shares[0]!.sealedShare, target),
      ),
    ).toBe('decrypt-failed')
    expect(
      errorCode(() =>
        resealShareForRequest(trustees[0]!.identity, social.shares[0]!.sealedShare, {
          ...target,
          accountId: 'account-2',
        }),
      ),
    ).toBe('wrong-context')
    expectEveryBitFlipRejected(social.shares[0]!.sealedShare, (data) =>
      resealShareForRequest(trustees[0]!.identity, data, target),
    )
  })

  test('refuses bad configurations', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => verified(generateIdentity(), id)) as [
      VerifiedIdentity,
      VerifiedIdentity,
      VerifiedIdentity,
    ]
    const code = (threshold: number, trustees: VerifiedIdentity[]) =>
      asyncErrorCode(() => createSocialRecovery({ accountId: 'owner', threshold, trustees }))
    expect(await code(1, [a, b, c])).toBe('invalid-argument')
    expect(await code(4, [a, b, c])).toBe('invalid-argument')
    expect(await code(2.5, [a, b, c])).toBe('invalid-argument')
    expect(await code(2, [a, a, b])).toBe('invalid-argument')
    // The same keys under two account ids.
    const twin = generateIdentity()
    expect(await code(2, [verified(twin, 'x'), verified(twin, 'y'), a])).toBe('invalid-argument')
    expect(await code(2, [a, b, verified(generateIdentity(), 'owner')])).toBe('invalid-argument')
    // A public key from the server does not type-check, and a cast does not get past either.
    const forged = { accountId: 'z', boxPublicKey: generateIdentity().boxPublicKey }
    expect(await code(2, [a, b, forged as unknown as VerifiedIdentity])).toBe('invalid-argument')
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
  test('the scanned request receives the master key', () => {
    const umk = generateUserMasterKey()
    const request = createDeviceLinkRequest()
    const text = deviceLinkQrText(request)
    expect(text).toMatch(/^TAWI-DL1:[A-Z2-7]{77}$/)
    const scanned = parseDeviceLinkQrText(` ${text}\n`)
    expect(scanned).toEqual({ requestId: request.requestId, publicKey: request.publicKey })
    const sealed = sealDeviceLink(umk, 'account-1', scanned)
    const opened = openDeviceLink(request, sealed)
    expect(opened.accountId).toBe('account-1')
    expect(reveal(opened.userMasterKey)).toEqual(reveal(umk))
  })

  test('wrong request, tampering and bad QR text', () => {
    const request = createDeviceLinkRequest()
    const scanned = parseDeviceLinkQrText(deviceLinkQrText(request))
    const sealed = sealDeviceLink(generateUserMasterKey(), 'account-1', scanned)
    expect(errorCode(() => openDeviceLink(createDeviceLinkRequest(), sealed))).toBe(
      'decrypt-failed',
    )
    // Sealed to the right key but answering another request id.
    const mismatched = sealDeviceLink(generateUserMasterKey(), 'account-1', {
      requestId: new Uint8Array(16),
      publicKey: request.publicKey,
    })
    expect(errorCode(() => openDeviceLink(request, mismatched))).toBe('wrong-context')
    expectEveryBitFlipRejected(sealed, (data) => openDeviceLink(request, data))
    expect(errorCode(() => parseDeviceLinkQrText('TAWI-RK1:AAAA'))).toBe('unsupported-format')
    expect(errorCode(() => parseDeviceLinkQrText('TAWI-DL1:AAAA'))).toBe('malformed')
  })
})
