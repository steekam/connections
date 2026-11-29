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
import { init } from '../src/sodium'
import { generateTreeKey, keyringOf, rotateTreeKey } from '../src/tree-keys'
import { deriveVaultKey, generateUserMasterKey } from '../src/umk'
import {
  envelopeSignature,
  envelopeSigningMessage,
  parseDeviceCertificate,
  parseEnvelope,
  parseEnvelopeHeader,
} from '../src/wire'
import { bytes, errorCode, expectEveryBitFlipRejected, flipBit } from './helpers'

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
    body: bytes('update'),
  } as const
  return { tree, keys, device, signer, input }
}

// Re-signs a modified header or ciphertext, as a member with a valid device key could.
function resign(envelope: Uint8Array, device: DeviceKey): Uint8Array {
  const signed = envelope.slice(0, envelope.length - 64)
  return Uint8Array.from([...signed, ...signAsDevice(device, ReservedSignPurpose.envelope, signed)])
}

describe('round trip', () => {
  test('any body, client ids, counter and time', () => {
    const { tree, keys, device, signer } = setup()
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
          const input = { ...fields, deviceId: 'device-1', authorAccountId: 'account-1' }
          const opened = openEnvelope(sealEnvelope(tree, device, input), { keys, signer })
          expect(opened).toMatchObject({
            body: fields.body,
            clientIds: fields.clientIds,
            createdAt: fields.createdAt,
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
    expect(openEnvelope(envelope, { keys: vault, signer }).body).toEqual(input.body)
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
    const { tree, keys, device, signer, input } = setup()
    expectEveryBitFlipRejected(sealEnvelope(tree, device, input), (envelope) =>
      openEnvelope(envelope, { keys, signer }),
    )
  })

  test('a random bit flip in a random envelope is rejected', () => {
    const { tree, keys, device, signer, input } = setup()
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 40_000 }), fc.nat(), (body, position) => {
        const envelope = sealEnvelope(tree, device, { ...input, body })
        const tampered = flipBit(envelope, position % (envelope.length * 8))
        expect(() => openEnvelope(tampered, { keys, signer })).toThrow(CryptoError)
      }),
      { numRuns: 100 },
    )
  })

  test('truncated and extended envelopes are rejected', () => {
    const { tree, keys, device, signer, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    for (let length = 0; length < envelope.length; length++) {
      expect(() => openEnvelope(envelope.slice(0, length), { keys, signer })).toThrow(CryptoError)
    }
    expect(() => openEnvelope(Uint8Array.from([...envelope, 0]), { keys, signer })).toThrow(
      CryptoError,
    )
  })

  test('random bytes only ever raise CryptoError', () => {
    const { keys, signer } = setup()
    const junk = fc.uint8Array({ maxLength: 300 })
    const prefixed = junk.map((rest) => Uint8Array.from([Format.envelope, 1, 1, 0, ...rest]))
    fc.assert(
      fc.property(fc.oneof(junk, prefixed), (data) => {
        expect(() => openEnvelope(data, { keys, signer })).toThrow(CryptoError)
      }),
    )
  })

  test('the header is bound to the ciphertext even when a member re-signs it', () => {
    const { tree, keys, device, signer, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const { headerBytes } = parseEnvelope(envelope)
    // Last counter byte sits just before the 24-byte nonce; the kind byte is at offset 2.
    for (const [offset, value] of [
      [headerBytes.length - 25, 9],
      [2, 2],
      [2, 3],
    ] as const) {
      const modified = envelope.slice()
      modified[offset] = value
      expect(errorCode(() => openEnvelope(resign(modified, device), { keys, signer }))).toBe(
        'decrypt-failed',
      )
    }
  })
})

describe('wrong keys, signers and context', () => {
  test('wrong tree key', () => {
    const { tree, device, signer, input } = setup()
    const other = keyringOf(generateTreeKey('tree-1'))
    const envelope = sealEnvelope(tree, device, input)
    expect(errorCode(() => openEnvelope(envelope, { keys: other, signer }))).toBe('decrypt-failed')
  })

  test('wrong signer, device and author', () => {
    const { tree, keys, device, signer, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const open = (override: Partial<EnvelopeSigner>) =>
      errorCode(() => openEnvelope(envelope, { keys, signer: { ...signer, ...override } }))
    expect(open({ publicKey: generateDeviceKey().publicKey })).toBe('bad-signature')
    expect(open({ publicKey: new Uint8Array(3) })).toBe('bad-signature')
    expect(open({ deviceId: 'device-2' })).toBe('wrong-context')
    // The device belongs to another account than the one the content claims.
    expect(open({ accountId: 'account-2' })).toBe('wrong-context')
  })

  test('wrong stream, kind filter and unknown epoch', () => {
    const { tree, keys, device, signer, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    const otherTree = keyringOf(generateTreeKey('tree-2'))
    expect(errorCode(() => openEnvelope(envelope, { keys: otherTree, signer }))).toBe(
      'wrong-context',
    )
    expect(errorCode(() => openEnvelope(envelope, { keys, signer, kinds: ['snapshot'] }))).toBe(
      'wrong-context',
    )
    const vault = deriveVaultKey(generateUserMasterKey(), 'tree-1')
    expect(errorCode(() => openEnvelope(envelope, { keys: vault, signer }))).toBe('wrong-context')
    const later = sealEnvelope(generateTreeKey('tree-1', 5), device, input)
    expect(errorCode(() => openEnvelope(later, { keys, signer }))).toBe('unknown-epoch')
  })

  test('after rotation, old messages still open and new ones need the new key', () => {
    const { tree, keys, device, signer, input } = setup()
    const before = sealEnvelope(tree, device, input)
    const rotation = rotateTreeKey(keys, [
      { recipientId: 'account-1', boxPublicKey: generateIdentity().boxPublicKey },
    ])
    const after = sealEnvelope(rotation.keyring.current, device, { ...input, counter: 2 })
    expect(openEnvelope(before, { keys: rotation.keyring, signer }).body).toEqual(input.body)
    expect(openEnvelope(after, { keys: rotation.keyring, signer }).header.epoch).toBe(2)
    expect(errorCode(() => openEnvelope(after, { keys, signer }))).toBe('unknown-epoch')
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

describe('replay and reorder', () => {
  test('rejects replays and older counters, separately per kind', () => {
    const { tree, keys, device, signer, input } = setup()
    const seal = (counter: number, kind: 'update' | 'inbox' = 'update') =>
      sealEnvelope(tree, device, { ...input, counter, kind })
    const guard = new ReplayGuard()
    const open = (envelope: Uint8Array, replayGuard = guard) =>
      errorCode(() => openEnvelope(envelope, { keys, signer, replayGuard }))
    const first = seal(1)
    const third = seal(3)
    expect(open(first)).toBe('accepted')
    expect(open(first)).toBe('replay')
    expect(open(third)).toBe('accepted')
    expect(open(seal(2))).toBe('replay')
    expect(open(seal(1, 'inbox'))).toBe('accepted')
    // The state survives a restart.
    const restored = new ReplayGuard(JSON.parse(JSON.stringify(guard)) as Record<string, number>)
    expect(open(third, restored)).toBe('replay')
    expect(open(seal(4), restored)).toBe('accepted')
  })

  test('a rejected envelope does not advance the guard', () => {
    const { tree, keys, device, signer, input } = setup()
    const guard = new ReplayGuard()
    const forged = sealEnvelope(generateTreeKey('tree-1'), device, { ...input, counter: 100 })
    expect(errorCode(() => openEnvelope(forged, { keys, signer, replayGuard: guard }))).toBe(
      'decrypt-failed',
    )
    expect(guard.toJSON()).toEqual({})
    openEnvelope(sealEnvelope(tree, device, input), { keys, signer, replayGuard: guard })
    expect(guard.toJSON()).toEqual({ 'update/tree-1/device-1': 1 })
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
