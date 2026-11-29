import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  type EnvelopeSigner,
  ReplayGuard,
  chainPositionOf,
  envelopeHash,
  openEnvelope,
  sealChain,
  sealEnvelope,
} from '../src/envelope'
import { CHAIN_START, envelopeDigest } from '../src/log-wire'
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
  position,
  relabel,
  skipping,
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
    after: CHAIN_START,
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
  // Counters other than 1 need a guard that gave up on the earlier ones.
  const openAt = (envelope: Uint8Array) => {
    const options = open()
    skipping(options.replayGuard, envelope, device.publicKey)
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
            after: position(fields.counter),
            deviceId: 'device-1',
            authorAccountId: 'account-1',
            logHead: { seq: fields.counter % 100, hash: new Uint8Array(32).fill(1) },
            stateVector: fields.body.slice(0, 8),
          }
          const envelope = sealEnvelope(tree, device, input)
          const opened = openEnvelope(envelope, openAt(envelope))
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
            prevHash: input.after.hash,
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
    // Thousands of opens: slow on a loaded machine.
  }, 60_000)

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
    const second = sealEnvelope(tree, device, { ...input, after: chainPositionOf(envelope) })
    const { headerBytes } = parseEnvelope(envelope)
    const nonce = headerBytes.length - 24
    const prevHash = nonce - 32
    const counter = prevHash - 1
    const epoch = prevHash - 9
    const open = (data: Uint8Array) =>
      errorCode(() => {
        const signed = resign(data, device)
        openEnvelope(signed, openAt(signed))
      })
    expect(open(envelope)).toBe('accepted')
    expect(open(second)).toBe('accepted')
    expect(open(withByte(envelope, 2, 2))).toBe('decrypt-failed') // kind
    expect(open(withByte(envelope, 2, 3))).toBe('decrypt-failed')
    expect(open(withByte(envelope, 3, 1))).toBe('malformed') // flags
    expect(open(withByte(second, counter, 3))).toBe('decrypt-failed')
    expect(open(withByte(second, prevHash, second[prevHash]! ^ 1))).toBe('decrypt-failed')
    // Only the first envelope has no previous one.
    expect(open(withByte(envelope, counter, 2))).toBe('malformed')
    expect(open(withByte(envelope, prevHash, 1))).toBe('malformed')
    expect(open(withByte(envelope, epoch, 2))).toBe('unknown-epoch')
    expect(open(withByte(envelope, nonce, envelope[nonce]! ^ 1))).toBe('decrypt-failed')
    // The stream and device ids, with the reader's expectations rewritten to match.
    const moved = resign(relabel(envelope, 'tree-1', 'tree-2'), device)
    const otherKeys = keyringOf(treeKeyFromBytes('tree-2', 1, new Uint8Array(reveal(tree))))
    expect(errorCode(() => openEnvelope(moved, { ...openAt(moved), keys: otherKeys }))).toBe(
      'decrypt-failed',
    )
    const renamed = resign(relabel(envelope, 'device-1', 'device-2'), device)
    const options = openAt(renamed)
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
    // The last byte of the u32 epoch, before the u64 counter, the previous hash and the nonce.
    const epoch = parseEnvelope(envelope).headerBytes.length - 65
    // The same key bytes under epoch 2: only the associated data differs.
    const keys = keyringOf(treeKeyFromBytes('tree-1', 2, new Uint8Array(reveal(tree))))
    const moved = resign(withByte(envelope, epoch, 2), device)
    expect(errorCode(() => openEnvelope(moved, { ...openAt(moved), keys }))).toBe('decrypt-failed')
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
    const after = sealEnvelope(rotation.keyring.current, device, {
      ...input,
      after: chainPositionOf(before),
    })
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
      { after: { counter: -1, hash: new Uint8Array(32) } },
      { after: { counter: 0.5, hash: new Uint8Array(32) } },
      { after: { counter: 0, hash: new Uint8Array(32).fill(1) } },
      { after: { counter: 1, hash: new Uint8Array(32) } },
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

describe('replay, reorder, withholding and rewriting', () => {
  // A device's stream: each envelope follows the one before.
  function stream(
    { tree, device, input }: ReturnType<typeof setup>,
    length: number,
    kind: EnvelopeKind = 'update',
    body = 'change',
    after = CHAIN_START,
  ): Uint8Array[] {
    const inputs = Array.from({ length }, (_, i) => ({
      ...input,
      kind,
      body: bytes(`${body} ${i}`),
    }))
    return sealChain(tree, device, after, inputs)
  }

  const reading = (context: ReturnType<typeof setup>, guard = new ReplayGuard()) => ({
    guard,
    open: (envelope: Uint8Array) =>
      errorCode(() =>
        openEnvelope(envelope, {
          keys: context.keys,
          signer: context.signer,
          kinds: ['update', 'snapshot', 'inbox'],
          replayGuard: guard,
        }),
      ),
  })

  test('counters are consecutive and chained per kind', () => {
    const context = setup()
    const [first, second, third, fourth] = stream(context, 4) as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ]
    const { guard, open } = reading(context)
    expect(open(second)).toBe('gap')
    expect(open(first)).toBe('accepted')
    expect(open(first)).toBe('replay')
    // Update 3 arrives early: it is held back, so update 2 is not lost.
    expect(open(third)).toBe('gap')
    expect(open(second)).toBe('accepted')
    expect(open(third)).toBe('accepted')
    expect(open(stream(context, 1, 'inbox')[0]!)).toBe('accepted')
    // The state survives a restart.
    const restored = reading(context, new ReplayGuard(JSON.parse(JSON.stringify(guard))))
    expect(restored.open(third)).toBe('replay')
    expect(restored.open(fourth)).toBe('accepted')
  })

  test('an envelope that does not follow the one the reader holds is refused', () => {
    const context = setup()
    const real = stream(context, 3)
    const other = stream(context, 3, 'update', 'rewritten')
    const { guard, open } = reading(context)
    open(real[0]!)
    open(real[1]!)
    // Same author, same counter, another history.
    expect(open(other[2]!)).toBe('broken-chain')
    expect(guard.last('update', 'tree-1', context.device.publicKey).counter).toBe(2)
    expect(open(real[2]!)).toBe('accepted')
  })

  test('a chain carries on from any position, so an outbox can be sealed again', () => {
    const context = setup()
    const [first] = stream(context, 1) as [Uint8Array]
    const rest = stream(context, 2, 'update', 'again', chainPositionOf(first))
    const { open } = reading(context)
    expect([first, ...rest].map(open)).toEqual(['accepted', 'accepted', 'accepted'])
    expect(rest.map((envelope) => parseEnvelopeHeader(envelope).counter)).toEqual([2, 3])
  })

  test('snapshots may skip counters but never go back or break the chain', () => {
    const context = setup()
    const chain = stream(context, 4, 'snapshot')
    const { open } = reading(context)
    expect(open(chain[1]!)).toBe('accepted')
    expect(open(chain[0]!)).toBe('replay')
    expect(open(chain[3]!)).toBe('accepted')
    const fresh = reading(context)
    expect(fresh.open(chain[0]!)).toBe('accepted')
    expect(fresh.open(stream(context, 2, 'snapshot', 'other')[1]!)).toBe('broken-chain')
  })

  // Review 2, F2: nothing a snapshot says reaches the guard. It only learns that the earlier
  // updates will never arrive.
  test('after a snapshot, update streams may begin anywhere and then must chain', () => {
    const context = setup()
    const chain = stream(context, 4)
    const { guard, open } = reading(context)
    expect(open(chain[2]!)).toBe('gap')
    guard.startFromSnapshot('details')
    expect(open(chain[2]!)).toBe('gap')
    guard.startFromSnapshot('main')
    // Inbox items are never covered by a snapshot.
    expect(open(stream(context, 2, 'inbox')[1]!)).toBe('gap')
    expect(open(chain[2]!)).toBe('accepted')
    expect(open(chain[1]!)).toBe('replay')
    expect(open(stream(context, 4, 'update', 'other')[3]!)).toBe('broken-chain')
    expect(open(chain[3]!)).toBe('accepted')
    // Kept across a restart.
    expect(new ReplayGuard(guard.toJSON()).toJSON()).toEqual(guard.toJSON())
    expect(guard.toJSON().fromSnapshot).toEqual(['details', 'main'])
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

  test('skipping past a gap never goes back', () => {
    const context = setup()
    const chain = stream(context, 5)
    const { guard, open } = reading(context)
    expect(open(chain[4]!)).toBe('gap')
    skipping(guard, chain[4]!, context.device.publicKey)
    skipping(guard, chain[1]!, context.device.publicKey)
    expect(guard.last('update', 'tree-1', context.device.publicKey).counter).toBe(4)
    expect(open(chain[4]!)).toBe('accepted')
  })

  test('a rejected envelope does not advance the guard', () => {
    const { tree, device, input, open } = setup()
    const options = open()
    const forged = sealEnvelope(generateTreeKey('tree-1'), device, input)
    expect(errorCode(() => openEnvelope(forged, options))).toBe('decrypt-failed')
    expect(options.replayGuard.toJSON().streams).toEqual({})
    openEnvelope(sealEnvelope(tree, device, input), options)
    expect(Object.values(options.replayGuard.toJSON().streams).map((s) => s.counter)).toEqual([1])
  })

  test('the client and the server compute the same hash', async () => {
    const { tree, device, input } = setup()
    const envelope = sealEnvelope(tree, device, input)
    expect(await envelopeDigest(envelope)).toEqual(envelopeHash(envelope))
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
