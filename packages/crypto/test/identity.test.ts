// Verified identities, comparison values, passwords, master key rotation and key hygiene.
import { inspect } from 'node:util'
import { beforeAll, describe, expect, test } from 'vitest'
import { createDeviceLinkRequest, deviceLinkQrText } from '../src/device-link'
import { INTERNAL, reveal } from '../src/handles'
import {
  generateDeviceKey,
  type Identity,
  generateIdentity,
  issueDeviceCertificate,
  openKeyBundle,
  safetyCode,
  identityBoxSecret,
  sealKeyBundle as sealBundle,
} from '../src/identity'
import { openSealed } from '../src/primitives'
import { createInvite, parseInviteFragment, unlockInvite } from '../src/invite'
import { createPasswordUnlock, generatePassphrase, passwordWeakness } from '../src/password'
import { qrTextKind } from '../src/qr'
import {
  checkRecoveryWords,
  generateRecoveryKit,
  recoveryKitKeys,
  recoveryKitQrText,
} from '../src/recovery-kit'
import { rotateMasterKey } from '../src/rotate'
import { init, sodium } from '../src/sodium'
import { decryptStream, encryptStream } from '../src/stream'
import { generateTreeKey, wrapTreeKey } from '../src/tree-keys'
import { generateUserMasterKey, unwrapUserMasterKey, wrapUserMasterKey } from '../src/umk'
import { derivePasswordUnlock } from '../src/unlock'
import { parseDeviceCertificateFor } from '../src/wire'
import { VerifiedIdentity, identityQrText, verifyScannedIdentity } from '../src/verified-identity'
import { asyncErrorCode, errorCode, flipBit, verified } from './helpers'

beforeAll(init)

describe('verified identities', () => {
  test('a scanned QR code carries both public keys', () => {
    const identity = generateIdentity()
    const text = identityQrText('account-1', identity)
    expect(qrTextKind(text)).toBe('identity')
    const scanned = verifyScannedIdentity(` ${text}\n`)
    expect(scanned).toMatchObject({ source: 'qr', accountId: 'account-1' })
    expect(scanned.sameKeys(identity)).toBe(true)
    expect(safetyCode(scanned.signPublicKey, scanned.boxPublicKey)).toBe(
      safetyCode(identity.signPublicKey, identity.boxPublicKey),
    )
  })

  test('the keys cannot be changed after verification', () => {
    const identity = verified(generateIdentity(), 'account-1')
    const before = identity.boxPublicKey
    identity.boxPublicKey.fill(0)
    identity.signPublicKey.fill(0)
    expect(identity.boxPublicKey).toEqual(before)
    expect(() => Object.assign(identity, { accountId: 'account-2' })).toThrow(TypeError)
  })

  test('cannot be built outside the package, and look-alikes are refused', () => {
    const { signPublicKey, boxPublicKey } = generateIdentity()
    const construct = () =>
      new VerifiedIdentity(
        Symbol() as unknown as typeof INTERNAL,
        'qr',
        'account-1',
        signPublicKey,
        boxPublicKey,
      )
    expect(errorCode(construct)).toBe('invalid-argument')
    const tree = generateTreeKey('tree-1')
    for (const fake of [
      { accountId: 'account-1', signPublicKey, boxPublicKey, source: 'qr' },
      Object.defineProperty(Object.create(VerifiedIdentity.prototype), 'boxPublicKey', {
        value: boxPublicKey,
      }),
    ]) {
      expect(errorCode(() => wrapTreeKey(tree, fake as unknown as VerifiedIdentity))).toBe(
        'invalid-argument',
      )
    }
  })

  test('refuses other QR codes, and warns about a device-link code', () => {
    const link = deviceLinkQrText(createDeviceLinkRequest())
    expect(errorCode(() => verifyScannedIdentity(link))).toBe('wrong-purpose')
    expect(qrTextKind(link)).toBe('device-link')
    const kit = recoveryKitQrText(generateRecoveryKit())
    expect(errorCode(() => verifyScannedIdentity(kit))).toBe('unsupported-format')
    expect(qrTextKind('https://example.com')).toBe('unknown')
    const text = identityQrText('account-1', generateIdentity())
    expect(errorCode(() => verifyScannedIdentity(text.slice(0, -8)))).toBe('malformed')
  })

  test('a low-order public key raises CryptoError', () => {
    const lowOrder = verifyScannedIdentity(
      identityQrText('account-1', {
        signPublicKey: generateIdentity().signPublicKey,
        boxPublicKey: new Uint8Array(32),
      }),
    )
    expect(errorCode(() => wrapTreeKey(generateTreeKey('tree-1'), lowOrder))).toBe(
      'invalid-argument',
    )
  })

  test('a device-link request does not print its public key', () => {
    const request = createDeviceLinkRequest()
    const printed = `${JSON.stringify(request)} ${inspect(request, { depth: 5 })}`
    expect(printed).not.toContain(Array.from(request.publicKey.subarray(0, 4)).join(','))
    expect(printed).not.toContain('publicKey')
  })
})

describe('device registration, as the server checks it', () => {
  test('a real certificate fits the API contract and verifies with WebCrypto', async () => {
    const identity = generateIdentity()
    const expected = {
      accountId: '01JDZ8Q9X3M4N5P6R7S8T9V0WX',
      deviceId: '01JDZ8Q9X3M4N5P6R7S8T9V0WY',
      devicePublicKey: generateDeviceKey().publicKey,
    }
    const certificate = issueDeviceCertificate(identity, { ...expected, createdAt: 1 })
    expect(certificate.length).toBe(162)
    // The contract's DeviceCertificate takes 64 to 256 bytes, which covers the longest ids.
    const longest = issueDeviceCertificate(identity, {
      accountId: 'a'.repeat(64),
      deviceId: 'd'.repeat(64),
      devicePublicKey: expected.devicePublicKey,
      createdAt: Number.MAX_SAFE_INTEGER,
    })
    expect(longest.length).toBeLessThanOrEqual(256)

    const info = parseDeviceCertificateFor(certificate, expected)
    const key = await crypto.subtle.importKey(
      'raw',
      identity.signPublicKey.slice(),
      'Ed25519',
      false,
      ['verify'],
    )
    expect(
      await crypto.subtle.verify(
        'Ed25519',
        key,
        info.signature.slice(),
        info.signingMessage.slice(),
      ),
    ).toBe(true)
    for (const other of [
      { ...expected, accountId: 'x' },
      { ...expected, deviceId: 'x' },
      { ...expected, devicePublicKey: generateDeviceKey().publicKey },
    ]) {
      expect(errorCode(() => parseDeviceCertificateFor(certificate, other))).toBe('wrong-context')
    }
  })
})

describe('password strength', () => {
  test.each([
    ['short1!', 'too-short'],
    ['0712 345 678', 'digits-only'],
    ['01/02/1948-1950', 'digits-only'],
    ['aaaaaaaaaaaa', 'repetitive'],
    ['abcabcabcabc', 'repetitive'],
    ['Password123!', 'common'],
    ['iloveyou2026', 'common'],
    ['Manchester United 1', 'common'],
    ['qwerty1234', 'common'],
    ['1234abc5678', 'common'],
  ])('rejects %j as %s', (password, weakness) => {
    expect(passwordWeakness(password)).toBe(weakness)
  })

  test('accepts long uncommon passwords and passphrases', () => {
    for (const password of ['mango-river-1948', 'grandmother’s river', 'Njeri planted 3 figs']) {
      expect(passwordWeakness(password)).toBeUndefined()
    }
    for (let i = 0; i < 50; i++) {
      const passphrase = generatePassphrase()
      expect(passwordWeakness(passphrase)).toBeUndefined()
      const words = passphrase.split(' ')
      expect(words).toHaveLength(5)
      expect(checkRecoveryWords(words).words.every((w) => w.word !== null)).toBe(true)
    }
    expect(errorCode(() => generatePassphrase(3))).toBe('invalid-argument')
  })

  test('is enforced when a password is set, not when signing in', async () => {
    expect(await asyncErrorCode(() => createPasswordUnlock('Password123'))).toBe('weak-password')
    const created = await createPasswordUnlock('mango-river-1948')
    const again = await derivePasswordUnlock('mango-river-1948', created.params)
    expect(again.authKey).toEqual(created.authKey)
    expect(await asyncErrorCode(() => derivePasswordUnlock('old', created.params))).toBe('accepted')
  })
})

describe('master key rotation', () => {
  const bundleOf = (identity: Identity, version: number) => ({
    identity,
    previous: [],
    retired: [],
    version,
  })

  function account() {
    const umk = generateUserMasterKey()
    const identity = generateIdentity()
    const kit = recoveryKitKeys(generateRecoveryKit())
    const oldWrap = wrapUserMasterKey(kit.unlockKey, umk, 'account-1')
    return { umk, identity, kit, oldWrap }
  }

  test('an old secret with an old wrap no longer opens the account', () => {
    const { umk, identity, kit, oldWrap } = account()
    const rotation = rotateMasterKey({
      accountId: 'account-1',
      current: bundleOf(identity, 1),
      unlockKeys: [kit.unlockKey],
      reason: 'hygiene',
    })
    expect(reveal(rotation.userMasterKey)).not.toEqual(reveal(umk))
    expect(rotation.keyBundleVersion).toBe(2)
    const stale = unwrapUserMasterKey(kit.unlockKey, oldWrap, 'account-1')
    expect(errorCode(() => openKeyBundle(stale, rotation.keyBundle, 'account-1'))).toBe(
      'decrypt-failed',
    )
    const [wrap] = rotation.wraps
    expect(wrap!.method).toBe('recovery-kit')
    const fresh = unwrapUserMasterKey(kit.unlockKey, wrap!.wrappedUmk, 'account-1')
    const opened = openKeyBundle(fresh, rotation.keyBundle, 'account-1', 2)
    expect(opened.identity.signPublicKey).toEqual(identity.signPublicKey)
  })

  // Review 2, F5: who copied the old data keeps access until the identity keys change.
  test.each([
    'lost-device',
    'leaked-password',
    'trustee-removed',
    'recovery-kit-replaced',
    'after-recovery',
  ] as const)('replaces the identity keys when access is revoked: %s', (reason) => {
    const { identity, kit } = account()
    const rotation = rotateMasterKey({
      accountId: 'account-1',
      current: bundleOf(identity, 4),
      unlockKeys: [kit.unlockKey],
      reason,
    })
    expect(rotation.identityReplaced).toBe(true)
    expect(rotation.identity.signPublicKey).not.toEqual(identity.signPublicKey)
    expect(rotation.identity.boxPublicKey).not.toEqual(identity.boxPublicKey)
    expect(rotation.previous).toEqual([identity])
  })

  // Review 2, F4: the old identity stays until every tree has moved.
  test('keeps the replaced identity in the bundle, and its public keys after that', () => {
    const { identity, kit } = account()
    const rotate = (current: Parameters<typeof rotateMasterKey>[0]['current']) =>
      rotateMasterKey({
        accountId: 'account-1',
        current,
        unlockKeys: [kit.unlockKey],
        reason: 'lost-device',
      })
    const once = rotate(bundleOf(identity, 1))
    const twice = rotate(
      openKeyBundle(once.userMasterKey, once.keyBundle, 'account-1', once.keyBundleVersion),
    )
    const opened = openKeyBundle(twice.userMasterKey, twice.keyBundle, 'account-1')
    expect(opened.identity.signPublicKey).toEqual(twice.identity.signPublicKey)
    expect(opened.previous.map((one) => one.boxPublicKey)).toEqual([
      once.identity.boxPublicKey,
      identity.boxPublicKey,
    ])
    // The old secret still opens what was wrapped to it.
    const wrapped = wrapTreeKey(generateTreeKey('tree-1'), verified(identity, 'account-1'))
    const tree = opened.previous[1]!
    expect(openSealed(wrapped, tree.boxPublicKey, identityBoxSecret(tree)).length).toBeGreaterThan(
      0,
    )
    const retired = [{ signPublicKey: identity.signPublicKey, boxPublicKey: identity.boxPublicKey }]
    const bundle = sealBundle(twice.userMasterKey, twice.identity, 'account-1', 4, {
      previous: [once.identity],
      retired,
    })
    expect(openKeyBundle(twice.userMasterKey, bundle, 'account-1').retired).toEqual(retired)
  })

  test('needs a method that remains', () => {
    const { identity } = account()
    expect(
      errorCode(() =>
        rotateMasterKey({
          accountId: 'account-1',
          current: bundleOf(identity, 1),
          unlockKeys: [],
          reason: 'hygiene',
        }),
      ),
    ).toBe('invalid-argument')
  })
})

describe('invite codes', () => {
  test('a spoken code does not appear in what the server stores', async () => {
    const created = await createInvite({
      inviteId: 'invite-1',
      mode: 'join',
      role: 'viewer',
      inviter: generateIdentity(),
      inviterAccountId: 'account-1',
      treeId: 'tree-1',
      inviterName: 'Wanjiru',
      treeTitleHint: 'Kamau',
      logHead: { seq: 1, hash: new Uint8Array(32).fill(1) },
      withSpokenCode: true,
    })
    // The link alone derives other values than the link with the code.
    const link = parseInviteFragment(created.fragment.replace(/^1c/, '1'))
    expect((await unlockInvite(link)).proof).not.toEqual(created.keys.proof)
  })
})

describe('secretstream state', () => {
  interface Emscripten {
    libsodium: { HEAPU8: Uint8Array }
  }

  test('is wiped and freed after each stream', () => {
    const lib = sodium()
    const heap = () => (lib as unknown as Emscripten).libsodium.HEAPU8
    const key = new Uint8Array(32).fill(7)
    const states: { address: number; subkey: Uint8Array }[] = []
    const record = (state: unknown) => {
      const address = state as number
      states.push({ address, subkey: heap().slice(address, address + 32) })
    }
    // The allocator writes its free-list pointers into the first bytes; the rest stays zero.
    const expectWiped = () => {
      const { address, subkey } = states.at(-1)!
      expect(subkey.some((byte) => byte !== 0)).toBe(true)
      expect(heap().slice(address + 16, address + 52)).toEqual(new Uint8Array(36))
    }
    const push = lib.crypto_secretstream_xchacha20poly1305_init_push
    const pull = lib.crypto_secretstream_xchacha20poly1305_init_pull
    lib.crypto_secretstream_xchacha20poly1305_init_push = ((k: Uint8Array) => {
      const result = push(k)
      record(result.state)
      return result
    }) as typeof push
    lib.crypto_secretstream_xchacha20poly1305_init_pull = ((h: Uint8Array, k: Uint8Array) => {
      const state = pull(h, k)
      record(state)
      return state
    }) as typeof pull
    try {
      const ad = new Uint8Array(1)
      const encrypt = () => encryptStream(key, new Uint8Array(100), ad, 0)
      const stream = encrypt()
      expectWiped()
      encrypt()
      // Freed memory is reused, so the states do not pile up.
      expect(states[1]!.address).toBe(states[0]!.address)
      decryptStream(key, stream, ad)
      expectWiped()
      expect(errorCode(() => decryptStream(key, flipBit(stream, 400), ad))).toBe('decrypt-failed')
      expectWiped()
    } finally {
      lib.crypto_secretstream_xchacha20poly1305_init_push = push
      lib.crypto_secretstream_xchacha20poly1305_init_pull = pull
    }
  })
})
