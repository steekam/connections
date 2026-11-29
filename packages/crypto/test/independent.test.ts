// A second, small implementation of FORMATS.md (crypto review L7). It uses Node's crypto and its
// own BLAKE2b and HChaCha20, and imports nothing from the package or libsodium, so a mistake the
// package makes on both sides of a round trip shows up here.
import {
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  verify,
} from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const vectors = JSON.parse(readFileSync(join(import.meta.dirname, 'vectors.json'), 'utf8'))
const v = vectors.deterministic
const secrets = vectors.testSecrets

const unhex = (text: string): Buffer => Buffer.from(text, 'hex')
const hex = (data: Uint8Array): string => Buffer.from(data).toString('hex')
const label = (name: string): Buffer => Buffer.from(`tawi:${name}:v1\0`)

// --- BLAKE2b (RFC 7693), with libsodium's salt and personal parameters --------------------------

const MASK = (1n << 64n) - 1n
const IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n,
]
const SIGMA = [
  '0123456789abcdef',
  'ea489fd61c02b753',
  'b8c052fdae367194',
  '7931dcbe265a40f8',
  '905724afe1bc683d',
  '2c6a0b834d75fe19',
  'c51fed4a0763928b',
  'db7ec13950f4862a',
  '6fe9b308c2d714a5',
  'a2847615fb9e3cd0',
].map((row) => [...row].map((c) => Number.parseInt(c, 16)))

function blake2b(
  message: Uint8Array,
  length = 32,
  options: { key?: Uint8Array; salt?: Uint8Array; personal?: Uint8Array } = {},
): Buffer {
  const key = options.key ?? new Uint8Array()
  const param = Buffer.alloc(64)
  param[0] = length
  param[1] = key.length
  param[2] = 1
  param[3] = 1
  param.set(options.salt ?? [], 32)
  param.set(options.personal ?? [], 48)
  const h = IV.map((word, i) => word ^ param.readBigUInt64LE(i * 8))
  const data = Buffer.concat([
    key.length > 0 ? Buffer.concat([key, Buffer.alloc(128 - key.length)]) : Buffer.alloc(0),
    message,
  ])
  const blocks = Math.max(1, Math.ceil(data.length / 128))
  for (let b = 0; b < blocks; b++) {
    const block = Buffer.alloc(128)
    data.copy(block, 0, b * 128, (b + 1) * 128)
    const last = b === blocks - 1
    const count = BigInt(last ? data.length : (b + 1) * 128)
    const m = Array.from({ length: 16 }, (_, i) => block.readBigUInt64LE(i * 8))
    const w = [...h, ...IV]
    w[12] = w[12]! ^ count
    if (last) w[14] = w[14]! ^ MASK
    const rot = (x: bigint, n: bigint) => ((x >> n) | (x << (64n - n))) & MASK
    const g = (a: number, b2: number, c: number, d: number, x: bigint, y: bigint) => {
      w[a] = (w[a]! + w[b2]! + x) & MASK
      w[d] = rot(w[d]! ^ w[a]!, 32n)
      w[c] = (w[c]! + w[d]!) & MASK
      w[b2] = rot(w[b2]! ^ w[c]!, 24n)
      w[a] = (w[a]! + w[b2]! + y) & MASK
      w[d] = rot(w[d]! ^ w[a]!, 16n)
      w[c] = (w[c]! + w[d]!) & MASK
      w[b2] = rot(w[b2]! ^ w[c]!, 63n)
    }
    for (let round = 0; round < 12; round++) {
      const s = SIGMA[round % 10]!.map((i) => m[i]!)
      g(0, 4, 8, 12, s[0]!, s[1]!)
      g(1, 5, 9, 13, s[2]!, s[3]!)
      g(2, 6, 10, 14, s[4]!, s[5]!)
      g(3, 7, 11, 15, s[6]!, s[7]!)
      g(0, 5, 10, 15, s[8]!, s[9]!)
      g(1, 6, 11, 12, s[10]!, s[11]!)
      g(2, 7, 8, 13, s[12]!, s[13]!)
      g(3, 4, 9, 14, s[14]!, s[15]!)
    }
    for (let i = 0; i < 8; i++) h[i] = h[i]! ^ w[i]! ^ w[i + 8]!
  }
  const out = Buffer.alloc(64)
  h.forEach((word, i) => out.writeBigUInt64LE(word, i * 8))
  return out.subarray(0, length)
}

// crypto_kdf_derive_from_key
function kdf(key: Uint8Array, id: number, context: string, length = 32): Buffer {
  const salt = Buffer.alloc(16)
  salt.writeBigUInt64LE(BigInt(id))
  const personal = Buffer.alloc(16)
  personal.write(context, 'ascii')
  return blake2b(new Uint8Array(), length, { key, salt, personal })
}

// --- XChaCha20-Poly1305 -------------------------------------------------------------------------

function hchacha20(key: Buffer, nonce: Buffer): Buffer {
  const constants = Buffer.from('expand 32-byte k')
  const x = new Uint32Array(16)
  for (let i = 0; i < 4; i++) x[i] = constants.readUInt32LE(i * 4)
  for (let i = 0; i < 8; i++) x[4 + i] = key.readUInt32LE(i * 4)
  for (let i = 0; i < 4; i++) x[12 + i] = nonce.readUInt32LE(i * 4)
  const rot = (value: number, n: number) => ((value << n) | (value >>> (32 - n))) >>> 0
  const quarter = (a: number, b: number, c: number, d: number) => {
    x[a] = x[a]! + x[b]!
    x[d] = rot(x[d]! ^ x[a]!, 16)
    x[c] = x[c]! + x[d]!
    x[b] = rot(x[b]! ^ x[c]!, 12)
    x[a] = x[a]! + x[b]!
    x[d] = rot(x[d]! ^ x[a]!, 8)
    x[c] = x[c]! + x[d]!
    x[b] = rot(x[b]! ^ x[c]!, 7)
  }
  for (let i = 0; i < 10; i++) {
    quarter(0, 4, 8, 12)
    quarter(1, 5, 9, 13)
    quarter(2, 6, 10, 14)
    quarter(3, 7, 11, 15)
    quarter(0, 5, 10, 15)
    quarter(1, 6, 11, 12)
    quarter(2, 7, 8, 13)
    quarter(3, 4, 9, 14)
  }
  const out = Buffer.alloc(32)
  for (let i = 0; i < 4; i++) {
    out.writeUInt32LE(x[i]!, i * 4)
    out.writeUInt32LE(x[12 + i]!, 16 + i * 4)
  }
  return out
}

function decrypt(key: Buffer, nonce: Buffer, data: Buffer, ad: Buffer): Buffer {
  const iv = Buffer.concat([Buffer.alloc(4), nonce.subarray(16)])
  const cipher = createDecipheriv('chacha20-poly1305', hchacha20(key, nonce), iv, {
    authTagLength: 16,
  })
  cipher.setAAD(ad, { plaintextLength: data.length - 16 })
  cipher.setAuthTag(data.subarray(data.length - 16))
  return Buffer.concat([cipher.update(data.subarray(0, data.length - 16)), cipher.final()])
}

// `header ‖ nonce ‖ AEAD(…, ad = header)`
function openWrap(key: Buffer, wrap: Buffer, headerLength: number): Buffer {
  const header = wrap.subarray(0, headerLength)
  const nonce = wrap.subarray(headerLength, headerLength + 24)
  return decrypt(key, nonce, wrap.subarray(headerLength + 24), header)
}

// --- Ed25519 ------------------------------------------------------------------------------------

function verifies(publicKey: Buffer, message: Buffer, signature: Buffer): boolean {
  const key = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: publicKey.toString('base64url') },
    format: 'jwk',
  })
  return verify(null, message, key, signature)
}

function publicFromSeed(seed: Buffer): Buffer {
  const pkcs8 = Buffer.concat([unhex('302e020100300506032b657004220420'), seed])
  const key = createPublicKey(createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }))
  return Buffer.from(key.export({ format: 'jwk' }).x!, 'base64url')
}

// --- A reader for the length-prefixed layouts ----------------------------------------------------

function reader(data: Buffer) {
  let at = 0
  const take = (n: number) => {
    expect(at + n).toBeLessThanOrEqual(data.length)
    return data.subarray(at, (at += n))
  }
  return {
    take,
    u8: () => take(1)[0]!,
    u16: () => take(2).readUInt16BE(),
    u32: () => take(4).readUInt32BE(),
    u64: () => Number(take(8).readBigUInt64BE()),
    str() {
      return take(this.u16()).toString()
    },
    bytes32() {
      return take(this.u32())
    },
    get at() {
      return at
    },
  }
}

// --- Checks -------------------------------------------------------------------------------------

const umk = unhex(secrets.umk)
const treeKey = unhex(secrets.treeKeyEpoch1)
const signPk = unhex(v.identity.signPublicKey)
const boxPk = unhex(v.identity.boxPublicKey)
const devicePk = unhex(v.device.publicKey)

test('this BLAKE2b agrees with Node on BLAKE2b-512', () => {
  for (const length of [0, 3, 127, 128, 129, 1000]) {
    const message = Buffer.alloc(length, 7)
    const expected = createHash('blake2b512').update(message).digest('hex')
    expect(hex(blake2b(message, 64))).toBe(expected)
  }
})

describe('vectors.json, read independently', () => {
  test('key derivations, commitment and values people compare', () => {
    for (const [name, id, context] of [
      ['doc', 1, 'treedoc_'],
      ['inbox', 2, 'inbox___'],
      ['ref', 3, 'sameref_'],
      ['ring', 4, 'keyring_'],
      ['blobKey', 5, 'blobkey_'],
    ] as const) {
      expect(hex(kdf(treeKey, id, context))).toBe(v.treeKey.subkeys[name])
    }
    const commitment = Buffer.concat([
      label('tree-key-commitment'),
      Buffer.from([1, 0, 6]),
      Buffer.from('tree-1'),
      Buffer.from([0, 0, 0, 1]),
    ])
    expect(hex(blake2b(commitment, 32, { key: treeKey }))).toBe(v.treeKey.commitment)
    const keys = Buffer.concat([signPk, boxPk])
    expect(hex(blake2b(Buffer.concat([label('identity-fingerprint'), keys])))).toBe(
      v.identity.fingerprint,
    )
    const digest = blake2b(Buffer.concat([label('safety-code'), keys]))
    const code = Array.from({ length: 6 }, (_, i) =>
      String(digest.readUIntBE(i * 5, 5) % 100_000).padStart(5, '0'),
    ).join(' ')
    expect(code).toBe(v.identity.safetyCode)
    const kit = unhex(secrets.recoveryKit)
    expect(hex(kdf(kit, 1, 'rkitid__', 16))).toBe(v.recoveryKit.kitId)
    expect(hex(kdf(kit, 2, 'rkitauth'))).toBe(v.recoveryKit.authKey)
  })

  test('key bundle and master key wraps', () => {
    const bundle = unhex(v.keyBundle)
    const r = reader(bundle)
    expect([r.u8(), r.u8(), r.str(), r.u32()]).toEqual([5, 1, 'account-1', 1])
    // One identity, then no retired public keys.
    const plain = openWrap(kdf(umk, 4, 'bundle__'), bundle, r.at)
    expect([plain.length, plain[0], plain[65]]).toEqual([66, 1, 0])
    expect(hex(publicFromSeed(plain.subarray(1, 33)))).toBe(v.identity.signPublicKey)

    for (const [wrap, kek] of [
      [v.umkWraps.passkey, kdf(unhex(v.passkey.prfOutput), 1, 'passkey_')],
      [v.umkWraps.recoveryKit, kdf(unhex(secrets.recoveryKit), 3, 'rkitkek_')],
    ] as const) {
      const data = unhex(wrap)
      expect(hex(openWrap(kek, data, 2 + 1 + 2 + 'account-1'.length))).toBe(secrets.umk)
    }
  })

  test('device certificate', () => {
    const certificate = unhex(v.device.certificate)
    const body = certificate.subarray(0, certificate.length - 64)
    const signature = certificate.subarray(body.length)
    expect(verifies(signPk, Buffer.concat([label('device-cert'), body]), signature)).toBe(true)
    const r = reader(body)
    expect([r.u8(), r.u8(), r.str(), r.str()]).toEqual([6, 1, 'account-1', 'device-1'])
    expect(hex(r.take(32))).toBe(v.device.publicKey)
  })

  test('keyring', () => {
    const sealed = unhex(v.rotation.sealedKeyring)
    const r = reader(sealed)
    expect([r.u8(), r.u8(), r.u8(), r.str(), r.u32()]).toEqual([3, 1, 1, 'tree-1', 2])
    const ring = kdf(unhex(secrets.treeKeyEpoch2), 4, 'keyring_')
    const plain = reader(openWrap(ring, sealed, r.at))
    expect([plain.u32(), plain.u32()]).toEqual([1, 1])
    expect(hex(plain.take(32))).toBe(secrets.treeKeyEpoch1)
  })

  test.each([
    ['update', 1, () => kdf(treeKey, 1, 'treedoc_')],
    ['snapshot', 2, () => kdf(unhex(secrets.treeKeyEpoch2), 1, 'treedoc_')],
    ['inbox', 3, () => kdf(treeKey, 2, 'inbox___')],
    ['vault', 4, () => kdf(umk, 1, 'vault___')],
    ['details-update', 5, () => kdf(unhex(secrets.detailsKeyEpoch1), 1, 'treedoc_')],
  ] as const)('%s envelope', (kind, kindCode, key) => {
    const envelope = unhex(
      kind === 'details-update' ? v.detailsEnvelope : v.envelopes[kind as keyof typeof v.envelopes],
    )
    const signed = envelope.subarray(0, envelope.length - 64)
    const signature = envelope.subarray(signed.length)
    expect(verifies(devicePk, Buffer.concat([label('envelope'), signed]), signature)).toBe(true)

    const r = reader(signed)
    expect([r.u8(), r.u8(), r.u8(), r.u8()]).toEqual([1, 1, kindCode, 0])
    expect(r.str()).toBe(kind === 'vault' ? 'account-1' : 'tree-1')
    expect(r.str()).toBe('device-1')
    r.u32()
    expect(r.u64()).toBe(7)
    expect(hex(r.take(32))).toBe('33'.repeat(32))
    const nonce = r.take(24)
    const header = signed.subarray(0, r.at)
    const padded = decrypt(key(), nonce, signed.subarray(r.at), header)
    expect(padded.length).toBe(512)
    // ISO/IEC 7816-4
    const content = reader(padded.subarray(0, padded.lastIndexOf(0x80)))
    expect(content.str()).toBe('account-1')
    content.u64()
    expect(content.u64()).toBe(2)
    expect(hex(content.take(32))).toBe('22'.repeat(32))
    expect([content.u32(), content.u32(), content.u32()]).toEqual([2, 1, 4_294_967_295])
    expect(content.bytes32().toString()).toBe('state vector')
    expect(content.bytes32().toString()).toBe('a merged Yjs update')
  })

  test('envelope hash, and the cutoff that records it', () => {
    const digest = createHash('sha512')
      .update(Buffer.concat([label('envelope-hash'), unhex(v.envelopes.update)]))
      .digest()
      .subarray(0, 32)
    expect(hex(digest)).toBe(v.envelopeHash)
    // The last cutoff of the key rotation: device key, kind, counter, hash, then the signature.
    const rotation = unhex(v.membershipLog.entries[1]!)
    const cutoff = reader(rotation.subarray(rotation.length - 64 - 73, rotation.length - 64))
    expect(hex(cutoff.take(32))).toBe(v.device.publicKey)
    expect([cutoff.u8(), cutoff.u64()]).toEqual([1, 7])
    expect(hex(cutoff.take(32))).toBe(v.envelopeHash)
  })

  test('membership log: signatures and chain', () => {
    let previous = Buffer.alloc(32)
    for (const [index, text] of (v.membershipLog.entries as string[]).entries()) {
      const entry = unhex(text)
      const body = entry.subarray(0, entry.length - 64)
      const signature = entry.subarray(body.length)
      expect(verifies(devicePk, Buffer.concat([label('membership'), body]), signature)).toBe(true)
      const r = reader(body)
      expect([r.u8(), r.u8(), r.u8(), r.str(), r.u64()]).toEqual([0x0f, 1, 1, 'tree-1', index])
      expect(hex(r.take(32))).toBe(hex(previous))
      expect(r.u8()).toBe(index === 0 ? 1 : 5)
      r.u64()
      expect(hex(r.bytes32())).toBe(v.device.certificate)
      previous = createHash('sha256')
        .update(Buffer.concat([label('log-entry'), entry]))
        .digest()
      expect(hex(previous)).toBe(v.membershipLog.hashes[index])
    }
  })
})
