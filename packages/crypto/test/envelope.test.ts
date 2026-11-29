import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import { type EnvelopeSigner, ReplayGuard, openEnvelope, sealEnvelope } from '../src/envelope'
import { CryptoError } from '../src/errors'
import { Format, ReservedSignPurpose } from '../src/formats'
import {
  type DeviceKey,
  generateDeviceKey,
  generateIdentity,
  issueDeviceCertificate,
  signAsDevice,
} from '../src/identity'
import { reveal } from '../src/handles'
import { init } from '../src/sodium'
import { generateTreeKey, keyringOf, rotateTreeKey, treeKeyFromBytes } from '../src/tree-keys'
import { deriveVaultKey, generateUserMasterKey } from '../src/umk'
import {
  type EnvelopeKind,
  envelopeSignature,
  envelopeSigningMessage,
  parseDeviceCertificate,
  parseEnvelope,
  parseEnvelopeHeader,
} from '../src/wire'
import {
  bytes,
  errorCode,
  expectEveryBitFlipRejected,
  flipBit,
  relabel,
  verified,
  withByte,
} from './helpers'

beforeAll(init)

function setup() {
  const tree = generateTreeKey('tree-1')
  const keys = keyringOf(tree)
  const device = generateDeviceKey()
  const signer: EnvelopeSigner = {
    deviceId: 'device-1',
    publicKey: device.publicKey,
    accountId: 'account-1',
  }
  const input = {
    kind: 'update',
    deviceId: 'device-1',
    counter: 1,
    authorAccountId: 'account-1',
    createdAt: 1_795_000_000_000,
    clientIds: [42],
    logHead: { seq: 3, hash: new Uint8Array(32).fill(5) },
    stateVector: bytes('state'),
    body: bytes('update'),
  } as const
  // A fresh guard and every tree kind, for tests that are not about replay.
  const open = () =>
    ({
      keys,
      signer,
      kinds: ['update', 'snapshot', 'inbox'],
      replayGuard: new ReplayGuard(),
    }) as const
  // Counters other than 1 need a guard that already saw the earlier ones.
  const openAt = (counter: number, kind: EnvelopeKind) => {
    const options = open()
    options.replayGuard.advanceTo(kind, 'tree-1', device.publicKey, counter - 1)
    return options
  }
  return { tree, keys, device, signer, input, open, openAt }
}

// Re-signs a modified header or ciphertext, as a member with a valid device key could.
function resign(envelope: Uint8Array, device: DeviceKey): Uint8Array {
  const signed = envelope.slice(0, envelope.length - 64)
  return Uint8Array.from([...signed, ...signAsDevice(device, ReservedSignPurpose.envelope, signed)])
}

describe('round trip', () => {
  test('any body, client ids, counter and time', () => {
    const { tree, device, openAt } = setup()
    fc.assert(
      fc.property(
        fc.record({
          kind: fc.constantFrom('update', 'snapshot', 'inbox'),
          body: fc.uint8Array({ maxLength: 10_000 }),
          clientIds: fc.array(fc.nat(0xffffffff), { maxLength: 20 }),
          counter: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
          createdAt: fc.nat(Number.MAX_SAFE_INTEGER),
        }),
        (fields) => {
          const input = {
            ...fields,
            deviceId: 'device-1',
            authorAccountId: 'account-1',
            logHead: { seq: fields.counter % 100, hash: new Uint8Array(32).fill(1) },
            stateVector: fields.body.slice(0, 8),
          }
          const opened = openEnvelope(
            sealEnvelope(tree, device, input),
            openAt(fields.counter, fields.kind as EnvelopeKind),
          )
          expect(opened).toMatchObject({
            body: fields.body,
            clientIds: fields.clientIds,
            createdAt: fields.createdAt,
            logHead: input.logHead,
            stateVector: input.stateVector,
            authorAccountId: 'account-1',
          })
          expect(opened.header).toMatchObject({
            kind: fields.kind,
            counter: fields.counter,
            streamId: 'tree-1',
            deviceId: 'device-1',
            epoch: 1,
          })
        },
      ),
      { numRuns: 50 },
    )
  })

  test('vault records use the vault key and epoch 0', () => {
    const { device, signer, input } = setup()
    const vault = deriveVaultKey(generateUserMasterKey(), 'account-1')
    const envelope = sealEnvelope(vault, device, { ...input, kind: 'vault' })
    expect(parseEnvelopeHeader(envelope)).toMatchObject({ epoch: 0, streamId: 'account-1' })
    const opened = openEnvelope(envelope, {
      keys: vault,
      signer,
      kinds: ['vault'],
      replayGuard: new ReplayGuard(),
    })
    expect(opened.body).toEqual(input.body)
    expect(errorCode(() => sealEnvelope(vault, device, input))).toBe('invalid-argument')
  })

  test('small bodies have the same padded size, and encryption is randomised', () => {
    const { tree, device, input } = setup()
    const a = sealEnvelope(tree, device, { ...input, body: new Uint8Array(1) })
    const b = sealEnvelope(tree, device, { ...input, body: new Uint8Array(300) })
    expect(a.length).toBe(b.length)
    expect(sealEnvelope(tree, device, input)).not.toEqual(sealEnvelope(tree, device, input))
  })
})

describe('tampering', () => {
  test('every single-bit flip is rejected', () => {
    const { tree, device, input, open } = setup()
    expectEveryBitFlipRejected(sealEnvelope(tree, device, input), (envelope) =>
      openEnvelope(envelope, open()),
    )
  })

  test('a random bit flip in a random envelope is rejected', () => {
    const { tree, device, input, open } = setup()
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 40_000 }), fc.nat(), (body, position) => {
        const envelope = sealEnvelope(tree, device, { ...input, body })
        const tampered = flipBit(envelope, position % (envelope.length * 8))
        expect(() => openEnvelope(tampered, open())).toThrow(CryptoError)
      }),
      { numRuns: 100 },
    )
  })

  test('truncated and extended envelopes are rejected', () => {
    const { tree, device, input, open } = setup()
    const envelope = sealEnvelope(tree, device, input)
    for (let length = 0; length < envelope.length; length++) {
      expect(() => openEnvelope(envelope.slice(0, length), open())).toThrow(CryptoError)
    }
    expect(() => openEnvelope(Uint8Array.from([...envelope, 0]), open())).toThrow(CryptoError)
  })

  test('random bytes only ever raise CryptoError', () => {
    const { open } = setup()
    const junk = fc.uint8Array({ maxLength: 300 })
    const prefixed = junk.map((rest) => Uint8Array.from([Format.envelope, 1, 1, 0, ...rest]))
    fc.assert(
      fc.property(fc.oneof(junk, prefixed), (data) => {
        expect(() => openEnvelope(data, open())).toThrow(CryptoError)
      }),
    )
  })

  // Most bit flips fail at the signature. These re-sign every changed header field, as a member
  // with a valid device key could, so only the AEAD binding or the context checks can reject them.
  test('every header field is bound, even when a member re-signs it', () => {
    const { tree, device, input, openAt } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const { headerBytes } = parseEnvelope(envelope)
    const nonce = headerBytes.length - 24
    const counter = nonce - 1
    const epoch = nonce - 9
    const open = (data: Uint8Array, at = 1, kind: EnvelopeKind = 'update') =>
      errorCode(() => openEnvelope(resign(data, device), openAt(at, kind)))
    expect(open(envelope)).toBe('accepted')
    expect(open(withByte(envelope, 2, 2), 1, 'snapshot')).toBe('decrypt-failed') // kind
    expect(open(withByte(envelope, 2, 3), 1, 'inbox')).toBe('decrypt-failed')
    expect(open(withByte(envelope, 3, 1))).toBe('malformed') // flags
    expect(open(withByte(envelope, counter, 2), 2)).toBe('decrypt-failed')
    expect(open(withByte(envelope, epoch, 2))).toBe('unknown-epoch')
    expect(open(withByte(envelope, nonce, envelope[nonce]! ^ 1))).toBe('decrypt-failed')
    // The stream and device ids, with the reader's expectations rewritten to match.
    const moved = resign(relabel(envelope, 'tree-1', 'tree-2'), device)
    const otherKeys = keyringOf(treeKeyFromBytes('tree-2', 1, new Uint8Array(reveal(tree))))
    expect(errorCode(() => openEnvelope(moved, { ...openAt(1, 'update'), keys: otherKeys }))).toBe(
      'decrypt-failed',
    )
    const renamed = resign(relabel(envelope, 'device-1', 'device-2'), device)
    const options = openAt(1, 'update')
    expect(
      errorCode(() =>
        openEnvelope(renamed, {
          ...options,
          signer: { ...options.signer, deviceId: 'device-2' },
        }),
      ),
    ).toBe('decrypt-failed')
  })

  test('the epoch is bound when the reader holds the key of the claimed epoch', () => {
    const { tree, device, input, openAt } = setup()
    const envelope = sealEnvelope(tree, device, input)
    // The last byte of the u32 epoch, before the u64 counter and the nonce.
    const epoch = parseEnvelope(envelope).headerBytes.length - 33
    // The same key bytes under epoch 2: only the associated data differs.
    const keys = keyringOf(treeKeyFromBytes('tree-1', 2, new Uint8Array(reveal(tree))))
    const moved = resign(withByte(envelope, epoch, 2), device)
    expect(errorCode(() => openEnvelope(moved, { ...openAt(1, 'update'), keys }))).toBe(
      'decrypt-failed',
    )
  })
})

describe('wrong keys, signers and context', () => {
  test('wrong tree key', () => {
    const { tree, device, input, open } = setup()
    const other = keyringOf(generateTreeKey('tree-1'))
    const envelope = sealEnvelope(tree, device, input)
    expect(errorCode(() => openEnvelope(envelope, { ...open(), keys: other }))).toBe(
      'decrypt-failed',
    )
  })

  test('wrong signer, device and author', () => {
    const { tree, device, signer, input, open: options } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const open = (override: Partial<EnvelopeSigner>) =>
      errorCode(() => openEnvelope(envelope, { ...options(), signer: { ...signer, ...override } }))
    expect(open({ publicKey: generateDeviceKey().publicKey })).toBe('bad-signature')
    expect(open({ publicKey: new Uint8Array(3) })).toBe('bad-signature')
    expect(open({ deviceId: 'device-2' })).toBe('wrong-context')
    // The device belongs to another account than the one the content claims.
    expect(open({ accountId: 'account-2' })).toBe('wrong-context')
  })

  test('wrong stream, kind and unknown epoch', () => {
    const { tree, device, input, open } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const code = (data: Uint8Array, override: object) =>
      errorCode(() => openEnvelope(data, { ...open(), ...override }))
    expect(code(envelope, { keys: keyringOf(generateTreeKey('tree-2')) })).toBe('wrong-context')
    expect(code(envelope, { kinds: ['snapshot'] })).toBe('wrong-context')
    expect(code(envelope, { kinds: [] })).toBe('wrong-context')
    // A viewer may send inbox items; a document channel never accepts them.
    const inbox = sealEnvelope(tree, device, { ...input, kind: 'inbox' })
    expect(code(inbox, { kinds: ['update', 'snapshot'] })).toBe('wrong-context')
    const vault = deriveVaultKey(generateUserMasterKey(), 'tree-1')
    expect(code(envelope, { keys: vault })).toBe('wrong-context')
    const later = sealEnvelope(generateTreeKey('tree-1', 5), device, input)
    expect(code(later, {})).toBe('unknown-epoch')
  })

  test('after rotation, old messages still open and new ones need the new key', () => {
    const { tree, keys, device, input, open } = setup()
    const before = sealEnvelope(tree, device, input)
    const rotation = rotateTreeKey(keys, [verified(generateIdentity(), 'account-1')])
    const after = sealEnvelope(rotation.keyring.current, device, { ...input, counter: 2 })
    const options = { ...open(), keys: rotation.keyring }
    expect(openEnvelope(before, options).body).toEqual(input.body)
    expect(openEnvelope(after, options).header.epoch).toBe(2)
    const stale = open()
    openEnvelope(before, stale)
    expect(errorCode(() => openEnvelope(after, stale))).toBe('unknown-epoch')
  })

  test('invalid seal arguments', () => {
    const { tree, device, input } = setup()
    for (const bad of [
      { counter: 0 },
      { counter: 1.5 },
      { deviceId: 'a/b' },
      { authorAccountId: '' },
      { clientIds: [-1] },
      { clientIds: Array.from({ length: 4097 }, () => 1) },
    ]) {
      expect(errorCode(() => sealEnvelope(tree, device, { ...input, ...bad }))).toBe(
        'invalid-argument',
      )
    }
  })
})

describe('replay, reorder and withholding', () => {
  test('counters are consecutive per kind', () => {
    const { tree, keys, device, signer, input } = setup()
    const seal = (counter: number, kind: EnvelopeKind = 'update') =>
      sealEnvelope(tree, device, { ...input, counter, kind })
    const guard = new ReplayGuard()
    const open = (envelope: Uint8Array, replayGuard = guard) =>
      errorCode(() =>
        openEnvelope(envelope, { keys, signer, kinds: ['update', 'inbox'], replayGuard }),
      )
    const [first, second, third] = [seal(1), seal(2), seal(3)]
    expect(open(second)).toBe('gap')
    expect(open(first)).toBe('accepted')
    expect(open(first)).toBe('replay')
    // Update 3 arrives early: it is held back, so update 2 is not lost.
    expect(open(third)).toBe('gap')
    expect(open(second)).toBe('accepted')
    expect(open(third)).toBe('accepted')
    expect(open(seal(1, 'inbox'))).toBe('accepted')
    // The state survives a restart.
    const restored = new ReplayGuard(JSON.parse(JSON.stringify(guard)) as Record<string, number>)
    expect(open(third, restored)).toBe('replay')
    expect(open(seal(4), restored)).toBe('accepted')
  })

  test('snapshots may skip counters but never go back', () => {
    const { tree, device, input, open } = setup()
    const options = open()
    const seal = (counter: number) =>
      sealEnvelope(tree, device, { ...input, counter, kind: 'snapshot' })
    const [early, late] = [seal(2), seal(7)]
    expect(errorCode(() => openEnvelope(late, options))).toBe('accepted')
    expect(errorCode(() => openEnvelope(early, options))).toBe('replay')
  })

  test('the guard is kept per signing key, not per claimed device id', () => {
    const { tree, keys, device, signer, input, open } = setup()
    const other = generateDeviceKey()
    const options = open()
    openEnvelope(sealEnvelope(tree, device, input), options)
    // Another account claims the same device id: it has its own counter.
    const claimed = sealEnvelope(tree, other, { ...input, authorAccountId: 'account-2' })
    const theirs = { ...signer, publicKey: other.publicKey, accountId: 'account-2' }
    expect(errorCode(() => openEnvelope(claimed, { ...options, keys, signer: theirs }))).toBe(
      'accepted',
    )
  })

  test('advancing covers a snapshot or a gap, and never goes back', () => {
    const { tree, device, input, open } = setup()
    const options = open()
    const fifth = sealEnvelope(tree, device, { ...input, counter: 5 })
    expect(errorCode(() => openEnvelope(fifth, options))).toBe('gap')
    options.replayGuard.advanceTo('update', 'tree-1', device.publicKey, 4)
    options.replayGuard.advanceTo('update', 'tree-1', device.publicKey, 1)
    expect(options.replayGuard.last('update', 'tree-1', device.publicKey)).toBe(4)
    expect(errorCode(() => openEnvelope(fifth, options))).toBe('accepted')
  })

  test('a rejected envelope does not advance the guard', () => {
    const { tree, device, input, open } = setup()
    const options = open()
    const forged = sealEnvelope(generateTreeKey('tree-1'), device, input)
    expect(errorCode(() => openEnvelope(forged, options))).toBe('decrypt-failed')
    expect(options.replayGuard.toJSON()).toEqual({})
    openEnvelope(sealEnvelope(tree, device, input), options)
    expect(Object.values(options.replayGuard.toJSON())).toEqual([1])
  })
})

describe('the server can verify with WebCrypto, without any key', () => {
  async function webVerify(publicKey: Uint8Array, signature: Uint8Array, message: Uint8Array) {
    const key = await crypto.subtle.importKey('raw', publicKey.slice(), 'Ed25519', false, [
      'verify',
    ])
    return crypto.subtle.verify('Ed25519', key, signature.slice(), message.slice())
  }

  test('envelope signature', async () => {
    const { tree, device, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    expect(
      await webVerify(
        device.publicKey,
        envelopeSignature(envelope),
        envelopeSigningMessage(envelope),
      ),
    ).toBe(true)
    const tampered = flipBit(envelope, envelope.length * 4)
    expect(
      await webVerify(
        device.publicKey,
        envelopeSignature(tampered),
        envelopeSigningMessage(tampered),
      ),
    ).toBe(false)
  })

  test('device certificate', async () => {
    const identity = generateIdentity()
    const certificate = issueDeviceCertificate(identity, {
      accountId: 'account-1',
      deviceId: 'device-1',
      devicePublicKey: generateDeviceKey().publicKey,
      createdAt: 1,
    })
    const parsed = parseDeviceCertificate(certificate)
    expect(await webVerify(identity.signPublicKey, parsed.signature, parsed.signingMessage)).toBe(
      true,
    )
  })
})
