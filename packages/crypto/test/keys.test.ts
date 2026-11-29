import { inspect } from 'node:util'
import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import { INTERNAL, reveal } from '../src/handles'
import {
  deviceKeySeed,
  generateDeviceKey,
  generateIdentity,
  issueDeviceCertificate,
  openKeyBundle,
  safetyCode,
  sealKeyBundle,
  sign,
  unwrapDeviceKey,
  verify,
  verifyDeviceCertificate,
  wrapDeviceKey,
} from '../src/identity'
import { init } from '../src/sodium'
import {
  type KeyCommitments,
  type TreeKey,
  TreeKeyring,
  generateBlobKey,
  generateDetailsKey,
  generateTreeKey,
  keyringOf,
  openBlobKey,
  openKeyring,
  rotateTreeKey,
  sealBlobKey,
  sealKeyring,
  treeKeyCommitment,
  treeKeyFromBytes,
  treeSubkey,
  unwrapTreeKey,
  wrapTreeKey,
} from '../src/tree-keys'
import {
  decryptLocal,
  deriveVaultKey,
  encryptLocal,
  generateLocalKey,
  generateUserMasterKey,
  unlockKeyFromBytes,
  unwrapLocalKey,
  unwrapUserMasterKey,
  wrapLocalKey,
  wrapUserMasterKey,
} from '../src/umk'
import {
  bytes,
  errorCode,
  expectEveryBitFlipRejected,
  hex,
  relabel,
  verified,
  withByte,
} from './helpers'

beforeAll(init)

describe('identity', () => {
  test('key bundle restores the same identity', () => {
    const umk = generateUserMasterKey()
    const identity = generateIdentity()
    const bundle = sealKeyBundle(umk, identity, 'account-1', 3)
    const { identity: opened, version } = openKeyBundle(umk, bundle, 'account-1')
    expect(version).toBe(3)
    expect(opened.signPublicKey).toEqual(identity.signPublicKey)
    expect(opened.boxPublicKey).toEqual(identity.boxPublicKey)
  })

  test('key bundle rejects a wrong key, a wrong account and tampering', () => {
    const umk = generateUserMasterKey()
    const bundle = sealKeyBundle(umk, generateIdentity(), 'account-1', 2)
    expect(errorCode(() => openKeyBundle(generateUserMasterKey(), bundle, 'account-1'))).toBe(
      'decrypt-failed',
    )
    expect(errorCode(() => openKeyBundle(umk, bundle, 'account-2'))).toBe('wrong-context')
    expectEveryBitFlipRejected(bundle, (data) => openKeyBundle(umk, data, 'account-1'))
    // The account and version are bound by the AEAD, not only compared.
    expect(
      errorCode(() => openKeyBundle(umk, relabel(bundle, 'account-1', 'account-2'), 'account-2')),
    ).toBe('decrypt-failed')
    const version = 2 + 2 + 'account-1'.length + 3
    expect(errorCode(() => openKeyBundle(umk, withByte(bundle, version, 9), 'account-1'))).toBe(
      'decrypt-failed',
    )
  })

  test('a server cannot bring back an older key bundle', () => {
    const umk = generateUserMasterKey()
    const old = sealKeyBundle(umk, generateIdentity(), 'account-1', 1)
    expect(errorCode(() => openKeyBundle(umk, old, 'account-1', 2))).toBe('stale')
    expect(errorCode(() => openKeyBundle(umk, old, 'account-1', 1))).toBe('accepted')
    expect(errorCode(() => sealKeyBundle(umk, generateIdentity(), 'account-1', 0))).toBe(
      'invalid-argument',
    )
  })

  test('safety code is 30 digits in six groups and depends on both keys', () => {
    const a = generateIdentity()
    const b = generateIdentity()
    const code = safetyCode(a.signPublicKey, a.boxPublicKey)
    expect(code).toMatch(/^\d{5}( \d{5}){5}$/)
    expect(safetyCode(a.signPublicKey, b.boxPublicKey)).not.toBe(code)
    expect(safetyCode(b.signPublicKey, a.boxPublicKey)).not.toBe(code)
  })

  test('device certificate chains to the identity key', () => {
    const identity = generateIdentity()
    const device = generateDeviceKey()
    const fields = {
      accountId: 'account-1',
      deviceId: 'device-1',
      devicePublicKey: device.publicKey,
      createdAt: 1_795_000_000_000,
    }
    const certificate = issueDeviceCertificate(identity, fields)
    expect(verifyDeviceCertificate(certificate, identity.signPublicKey)).toEqual(fields)
    expect(
      errorCode(() => verifyDeviceCertificate(certificate, generateIdentity().signPublicKey)),
    ).toBe('bad-signature')
    expectEveryBitFlipRejected(certificate, (data) =>
      verifyDeviceCertificate(data, identity.signPublicKey),
    )
  })

  test('general signatures are separated by purpose', () => {
    const device = generateDeviceKey()
    const message = bytes('member added')
    const signature = sign(device, 'note', message)
    expect(verify(device.publicKey, 'note', message, signature)).toBe(true)
    expect(verify(device.publicKey, 'review', message, signature)).toBe(false)
    expect(verify(generateDeviceKey().publicKey, 'note', message, signature)).toBe(false)
    expect(verify(device.publicKey, 'note', bytes('member removed'), signature)).toBe(false)
    expect(verify(device.publicKey, 'note', message, signature.slice(1))).toBe(false)
  })

  test('callers cannot sign as an envelope or a certificate', () => {
    const device = generateDeviceKey()
    for (const purpose of [
      'envelope',
      'device-cert',
      'membership',
      'recovery-share',
      'Bad Purpose',
      'a:v1',
      '',
    ]) {
      expect(errorCode(() => sign(device, purpose, bytes('x')))).toBe('invalid-argument')
    }
  })

  test('any flipped bit in a message or signature fails', () => {
    const device = generateDeviceKey()
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 200 }), fc.nat(), (message, n) => {
        const signature = sign(device, 'test', message)
        const bad = signature.slice()
        bad[n % bad.length]! ^= 1 << (n % 8)
        const changed = message.slice()
        changed[n % changed.length]! ^= 1 << (n % 8)
        expect(verify(device.publicKey, 'test', message, bad)).toBe(false)
        expect(verify(device.publicKey, 'test', changed, signature)).toBe(false)
      }),
    )
  })
})

describe('user master key and local keys', () => {
  test('wraps are bound to the method and account', () => {
    const umk = generateUserMasterKey()
    const secret = new Uint8Array(32).fill(7)
    const password = unlockKeyFromBytes('password', secret.slice())
    const passkey = unlockKeyFromBytes('passkey', secret.slice())
    const wrapped = wrapUserMasterKey(password, umk, 'account-1')
    expect(reveal(unwrapUserMasterKey(password, wrapped, 'account-1'))).toEqual(reveal(umk))
    expect(errorCode(() => unwrapUserMasterKey(passkey, wrapped, 'account-1'))).toBe(
      'wrong-context',
    )
    expect(errorCode(() => unwrapUserMasterKey(password, wrapped, 'account-2'))).toBe(
      'wrong-context',
    )
    const other = unlockKeyFromBytes('password', new Uint8Array(32).fill(8))
    expect(errorCode(() => unwrapUserMasterKey(other, wrapped, 'account-1'))).toBe('decrypt-failed')
    expectEveryBitFlipRejected(wrapped, (data) => unwrapUserMasterKey(password, data, 'account-1'))
    // Relabelled to another method or account, the AEAD still refuses.
    expect(
      errorCode(() => unwrapUserMasterKey(passkey, withByte(wrapped, 2, 2), 'account-1')),
    ).toBe('decrypt-failed')
    expect(
      errorCode(() =>
        unwrapUserMasterKey(password, relabel(wrapped, 'account-1', 'account-2'), 'account-2'),
      ),
    ).toBe('decrypt-failed')
  })

  test('local key and device key wraps', () => {
    const umk = generateUserMasterKey()
    const localKey = generateLocalKey()
    const device = generateDeviceKey()
    const wrappedLocal = wrapLocalKey(umk, localKey, 'device-1')
    const wrappedDevice = wrapDeviceKey(localKey, device, 'device-1')
    expect(reveal(unwrapLocalKey(umk, wrappedLocal, 'device-1'))).toEqual(reveal(localKey))
    expect(deviceKeySeed(unwrapDeviceKey(localKey, wrappedDevice, 'device-1'))).toEqual(
      deviceKeySeed(device),
    )
    expect(errorCode(() => unwrapLocalKey(umk, wrappedLocal, 'device-2'))).toBe('wrong-context')
    expect(errorCode(() => unwrapDeviceKey(localKey, wrappedDevice, 'device-2'))).toBe(
      'wrong-context',
    )
    expect(errorCode(() => unwrapDeviceKey(localKey, wrappedLocal, 'device-1'))).toBe(
      'wrong-context',
    )
    expect(errorCode(() => unwrapLocalKey(generateUserMasterKey(), wrappedLocal, 'device-1'))).toBe(
      'decrypt-failed',
    )
    expectEveryBitFlipRejected(wrappedDevice, (data) => unwrapDeviceKey(localKey, data, 'device-1'))
    const moved = relabel(wrappedDevice, 'device-1', 'device-2')
    expect(errorCode(() => unwrapDeviceKey(localKey, moved, 'device-2'))).toBe('decrypt-failed')
    // A device key wrap relabelled as a local key wrap (kind byte).
    expect(errorCode(() => unwrapLocalKey(umk, withByte(wrappedLocal, 2, 2), 'device-1'))).not.toBe(
      'accepted',
    )
  })

  test('local records are bound to their slot', () => {
    const localKey = generateLocalKey()
    const record = encryptLocal(localKey, 'docs:tree-1', bytes('state'))
    expect(decryptLocal(localKey, 'docs:tree-1', record)).toEqual(bytes('state'))
    expect(errorCode(() => decryptLocal(localKey, 'docs:tree-2', record))).toBe('wrong-context')
    expect(errorCode(() => decryptLocal(generateLocalKey(), 'docs:tree-1', record))).toBe(
      'decrypt-failed',
    )
    expectEveryBitFlipRejected(record, (data) => decryptLocal(localKey, 'docs:tree-1', data))
    const moved = relabel(record, 'docs:tree-1', 'docs:tree-2')
    expect(errorCode(() => decryptLocal(localKey, 'docs:tree-2', moved))).toBe('decrypt-failed')
  })

  test('the vault key depends on the master key', () => {
    const umk = generateUserMasterKey()
    expect(reveal(deriveVaultKey(umk, 'a'))).toEqual(reveal(deriveVaultKey(umk, 'a')))
    expect(reveal(deriveVaultKey(umk, 'a'))).not.toEqual(
      reveal(deriveVaultKey(generateUserMasterKey(), 'a')),
    )
  })
})

describe('handles', () => {
  test('never print their secrets', () => {
    const umk = generateUserMasterKey()
    const tree = generateTreeKey('tree-1')
    for (const handle of [umk, tree]) {
      const secret = reveal(handle)
      const printed = `${JSON.stringify(handle)} ${inspect(handle, { showHidden: true, depth: 5 })}`
      expect(printed).not.toContain(hex(secret))
      expect(printed).not.toContain(secret.join(','))
      expect(printed).not.toContain(Array.from(secret.subarray(0, 6)).join(', '))
    }
  })

  test('dispose zeroes the bytes and makes the handle unusable', () => {
    const umk = generateUserMasterKey()
    const secret = reveal(umk)
    umk.dispose()
    umk.dispose()
    expect(umk.disposed).toBe(true)
    expect(secret).toEqual(new Uint8Array(32))
    expect(errorCode(() => deriveVaultKey(umk, 'account-1'))).toBe('disposed')
  })
})

// Stands in for a MembershipView: the commitments the log would hold for these keys.
function commitmentsOf(keyring: TreeKeyring): KeyCommitments {
  const map = new Map(
    keyring.epochs.map((epoch) => [epoch, treeKeyCommitment(keyring.require(epoch))]),
  )
  return { commitment: (epoch) => map.get(epoch) }
}

describe('tree keys', () => {
  function member() {
    const identity = generateIdentity()
    const tree = generateTreeKey('tree-1')
    const expected = { treeId: 'tree-1', epoch: 1, commitment: treeKeyCommitment(tree) }
    return { identity, tree, expected }
  }

  test('wrap to a recipient and unwrap', () => {
    const { identity, tree, expected } = member()
    const unwrapped = unwrapTreeKey(identity, wrapTreeKey(tree, verified(identity, 'a')), expected)
    expect(reveal(unwrapped)).toEqual(reveal(tree))
    expect(unwrapped).toMatchObject({ treeId: 'tree-1', epoch: 1 })
  })

  test('wrong recipient, context and tampering', () => {
    const { identity, tree, expected } = member()
    const wrapped = wrapTreeKey(tree, verified(identity, 'a'))
    expect(errorCode(() => unwrapTreeKey(generateIdentity(), wrapped, expected))).toBe(
      'decrypt-failed',
    )
    expect(errorCode(() => unwrapTreeKey(identity, wrapped, { ...expected, epoch: 2 }))).toBe(
      'wrong-context',
    )
    expect(errorCode(() => unwrapTreeKey(identity, wrapped, { ...expected, treeId: 'x' }))).toBe(
      'wrong-context',
    )
    expectEveryBitFlipRejected(wrapped, (data) => unwrapTreeKey(identity, data, expected))
  })

  test('a server cannot substitute a tree key of its own', () => {
    const { identity, expected } = member()
    const planted = wrapTreeKey(generateTreeKey('tree-1'), verified(identity, 'a'))
    expect(errorCode(() => unwrapTreeKey(identity, planted, expected))).toBe('wrong-context')
  })

  test('subkeys differ from each other and from the tree key', () => {
    const tree = generateTreeKey('tree-1')
    const all = (['doc', 'inbox', 'ref', 'ring', 'blob-key'] as const).map((name) =>
      hex(treeSubkey(tree, name)),
    )
    expect(new Set([...all, hex(reveal(tree))]).size).toBe(6)
  })

  test('keyring round trip, wrong key and tampering', () => {
    const recipients = [verified(generateIdentity(), 'account-1')]
    const rotation = rotateTreeKey(keyringOf(generateTreeKey('tree-1')), recipients)
    const { current } = rotation.keyring
    const log = commitmentsOf(rotation.keyring)
    const open = (key: TreeKey, data = rotation.sealedKeyring) => openKeyring(key, data, log)
    expect(open(current).epochs).toEqual([1, 2])
    expect(errorCode(() => open(generateTreeKey('tree-1', 2)))).toBe('decrypt-failed')
    expect(errorCode(() => open(generateTreeKey('tree-1', 3)))).toBe('wrong-context')
    expectEveryBitFlipRejected(rotation.sealedKeyring, (data) => open(current, data))
    // A keyring relabelled for another tree, under a key claiming to be that tree's.
    const other = treeKeyFromBytes('tree-2', 2, new Uint8Array(reveal(current)))
    expect(errorCode(() => open(other, relabel(rotation.sealedKeyring, 'tree-1', 'tree-2')))).toBe(
      'decrypt-failed',
    )
  })

  // A member who holds the current key, working with the server, cannot invent history.
  test('a keyring must hold every earlier epoch, each matching the log', () => {
    const recipients = [verified(generateIdentity(), 'account-1')]
    const first = rotateTreeKey(keyringOf(generateTreeKey('tree-1')), recipients)
    const second = rotateTreeKey(first.keyring, recipients)
    const { current } = second.keyring
    const log = commitmentsOf(second.keyring)
    expect(openKeyring(current, second.sealedKeyring, log).epochs).toEqual([1, 2, 3])

    // False older keys under the real current key.
    const forged = sealKeyring(
      new TreeKeyring(INTERNAL, 'tree-1', current, [
        generateTreeKey('tree-1', 1),
        second.keyring.require(2),
      ]),
    )
    expect(errorCode(() => openKeyring(current, forged, log))).toBe('wrong-context')
    // Missing epochs.
    for (const older of [[], [second.keyring.require(2)], [second.keyring.require(1)]]) {
      const partial = sealKeyring(new TreeKeyring(INTERNAL, 'tree-1', current, older))
      expect(errorCode(() => openKeyring(current, partial, log))).toBe('malformed')
    }
    // The log knows nothing about an epoch.
    const silent = { commitment: () => undefined }
    expect(errorCode(() => openKeyring(current, second.sealedKeyring, silent))).toBe(
      'wrong-context',
    )
  })

  test('the details key is a separate key that cannot pass for the main one', () => {
    const identity = generateIdentity()
    const card = verified(identity, 'a')
    const details = generateDetailsKey('tree-1')
    const expected = { treeId: 'tree-1', epoch: 1, commitment: treeKeyCommitment(details) }
    const wrapped = wrapTreeKey(details, card)
    expect(errorCode(() => unwrapTreeKey(identity, wrapped, expected))).toBe('wrong-context')
    expect(unwrapTreeKey(identity, wrapped, { ...expected, scope: 'details' }).scope).toBe(
      'details',
    )
    const main = treeKeyFromBytes('tree-1', 1, new Uint8Array(reveal(details)))
    expect(treeKeyCommitment(main)).not.toEqual(treeKeyCommitment(details))

    const rotation = rotateTreeKey(keyringOf(details), [card])
    expect(rotation.keyring.current.scope).toBe('details')
    const log = commitmentsOf(rotation.keyring)
    expect(openKeyring(rotation.keyring.current, rotation.sealedKeyring, log).scope).toBe('details')
    const asMain = treeKeyFromBytes('tree-1', 2, new Uint8Array(reveal(rotation.keyring.current)))
    expect(errorCode(() => openKeyring(asMain, rotation.sealedKeyring, log))).toBe('wrong-context')

    const blobKey = generateBlobKey()
    const sealed = sealBlobKey(details, blobKey, 'blob-1')
    expect(errorCode(() => openBlobKey(keyringOf(main), sealed, 'blob-1'))).toBe('wrong-context')
    expect(reveal(openBlobKey(keyringOf(details), sealed, 'blob-1'))).toEqual(reveal(blobKey))
  })

  test('disposing a keyring leaves the keys it was built from', () => {
    const tree = generateTreeKey('tree-1')
    const original = reveal(tree).slice()
    keyringOf(tree).dispose()
    openKeyring(tree, sealKeyring(keyringOf(tree)), { commitment: () => undefined }).dispose()
    expect(reveal(tree)).toEqual(original)
  })

  test('removing a member: they cannot read the new epoch, everyone else can', () => {
    const owner = generateIdentity()
    const stays = generateIdentity()
    const removed = generateIdentity()
    const keyring = keyringOf(generateTreeKey('tree-1'))
    const rotation = rotateTreeKey(keyring, [verified(owner, 'owner'), verified(stays, 'stays')])
    expect(rotation.wraps.map((wrap) => wrap.recipientId)).toEqual(['owner', 'stays'])
    const expected = { treeId: 'tree-1', epoch: 2, commitment: rotation.commitment }
    for (const [identity, wrap] of [
      [owner, rotation.wraps[0]!],
      [stays, rotation.wraps[1]!],
    ] as const) {
      const key = unwrapTreeKey(identity, wrap.wrappedKey, expected)
      const opened = openKeyring(key, rotation.sealedKeyring, commitmentsOf(rotation.keyring))
      expect(reveal(opened.require(1))).toEqual(reveal(keyring.require(1)))
    }
    for (const wrap of rotation.wraps) {
      expect(errorCode(() => unwrapTreeKey(removed, wrap.wrappedKey, expected))).toBe(
        'decrypt-failed',
      )
    }
    // The old epoch key does not open the new keyring.
    expect(
      errorCode(() =>
        openKeyring(keyring.current, rotation.sealedKeyring, commitmentsOf(rotation.keyring)),
      ),
    ).toBe('wrong-context')
    expect(reveal(rotation.keyring.current)).not.toEqual(reveal(keyring.current))
  })

  test('a rotation that loses a race can be thrown away', () => {
    const owner = generateIdentity()
    const keyring = keyringOf(generateTreeKey('tree-1'))
    const original = reveal(keyring.current).slice()
    rotateTreeKey(keyring, [verified(owner, 'a')]).keyring.dispose()
    expect(reveal(keyring.current)).toEqual(original)
  })

  test('rotation rejects bad recipient lists', () => {
    const keyring = keyringOf(generateTreeKey('tree-1'))
    const a = verified(generateIdentity(), 'a')
    expect(errorCode(() => rotateTreeKey(keyring, []))).toBe('invalid-argument')
    expect(errorCode(() => rotateTreeKey(keyring, [a, a]))).toBe('invalid-argument')
    expect(errorCode(() => rotateTreeKey(keyringOf(generateTreeKey('t', 0xffffffff)), [a]))).toBe(
      'invalid-argument',
    )
  })

  test('every earlier epoch stays readable after repeated rotations', () => {
    const recipients = [verified(generateIdentity(), 'owner')]
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), (rotations) => {
        let keyring = keyringOf(generateTreeKey('tree-1'))
        const keys = [hex(reveal(keyring.current))]
        let sealed = new Uint8Array()
        for (let i = 0; i < rotations; i++) {
          const rotation = rotateTreeKey(keyring, recipients)
          keyring.dispose()
          keyring = rotation.keyring
          sealed = new Uint8Array(rotation.sealedKeyring)
          keys.push(hex(reveal(keyring.current)))
        }
        const reopened = openKeyring(keyring.current, sealed, commitmentsOf(keyring))
        expect(reopened.epochs.map((epoch) => hex(reveal(reopened.require(epoch))))).toEqual(keys)
      }),
      { numRuns: 10 },
    )
  })

  test('blob keys are sealed under the tree key and bound to the blob', () => {
    const keyring = keyringOf(generateTreeKey('tree-1'))
    const blobKey = generateBlobKey()
    const sealed = sealBlobKey(keyring.current, blobKey, 'blob-1')
    expect(reveal(openBlobKey(keyring, sealed, 'blob-1'))).toEqual(reveal(blobKey))
    const rotated = rotateTreeKey(keyring, [verified(generateIdentity(), 'a')]).keyring
    expect(reveal(openBlobKey(rotated, sealed, 'blob-1'))).toEqual(reveal(blobKey))
    expect(errorCode(() => openBlobKey(keyring, sealed, 'blob-2'))).toBe('wrong-context')
    expect(
      errorCode(() => openBlobKey(keyringOf(generateTreeKey('tree-1')), sealed, 'blob-1')),
    ).toBe('decrypt-failed')
    expectEveryBitFlipRejected(sealed, (data) => openBlobKey(keyring, data, 'blob-1'))
    const moved = relabel(sealed, 'blob-1', 'blob-2')
    expect(errorCode(() => openBlobKey(keyring, moved, 'blob-2'))).toBe('decrypt-failed')
  })
})
