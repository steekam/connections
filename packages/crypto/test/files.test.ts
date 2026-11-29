// Padding, blobs and backup files.
import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import { isPadmeSize } from '@tawi/api-contract'
import { decryptBackup, encryptBackup, inspectBackup } from '../src/backup'
import { blobHash, decryptBlob, encryptBlob } from '../src/blob'
import { CryptoError } from '../src/errors'
import { padTo, padToBucket, padmeLength, unpadBucket, unpadMarker } from '../src/padding'
import { generateRecoveryKit } from '../src/recovery-kit'
import { init } from '../src/sodium'
import { CHUNK_BYTES, STREAM_HEADER_BYTES, paddedPlaintextLength } from '../src/stream'
import { generateBlobKey } from '../src/tree-keys'
import { asyncErrorCode, bytes, errorCode, expectEveryBitFlipRejected, flipBit } from './helpers'

beforeAll(init)

const context = { treeId: 'tree-1', blobId: 'blob-1' }

// Deterministic non-repeating content, so that swapped chunks would differ.
function content(length: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (i * 31 + (i >>> 8)) & 0xff)
}

describe('padding', () => {
  test('bucket padding round trips and lands on a bucket', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300_000, size: 'max' }), (data) => {
        const padded = padToBucket(data)
        expect(
          [512, 2048, 8192, 32768, 131072].includes(padded.length) || padded.length % 131072 === 0,
        ).toBe(true)
        expect(padded.length).toBeGreaterThan(data.length)
        expect(Buffer.from(unpadBucket(padded)).equals(data)).toBe(true)
      }),
      { numRuns: 30 },
    )
  })

  test('Padmé overhead stays under 12% and the result is a fixed point', () => {
    fc.assert(
      fc.property(fc.integer({ min: 9, max: 2 ** 40 }), (length) => {
        const padded = padmeLength(length)
        expect(padded).toBeGreaterThanOrEqual(length)
        expect(padded - length).toBeLessThanOrEqual(length * 0.12)
        expect(padmeLength(padded)).toBe(padded)
      }),
    )
    expect([0, 1, 2, 9, 100, 1000, 1_000_000].map(padmeLength)).toEqual([
      0, 1, 2, 10, 104, 1024, 1_015_808,
    ])
  })

  test('marker padding round trips and rejects bad input', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 5000 }),
        fc.integer({ min: 1, max: 300 }),
        (data, n) => {
          expect(unpadMarker(padTo(data, data.length + n))).toEqual(data)
        },
      ),
    )
    expect(errorCode(() => padTo(new Uint8Array(8), 8))).toBe('invalid-argument')
    expect(errorCode(() => unpadMarker(new Uint8Array(8)))).toBe('malformed')
    expect(errorCode(() => unpadBucket(new Uint8Array(512)))).toBe('malformed')
    expect(errorCode(() => unpadBucket(new Uint8Array(100)))).toBe('malformed')
  })
})

describe('file sizes', () => {
  const total = (length: number, prefix: number) => {
    const plain = paddedPlaintextLength(length, prefix)
    expect(plain).toBeGreaterThan(length)
    return prefix + STREAM_HEADER_BYTES + plain + Math.ceil(plain / CHUNK_BYTES) * 17
  }

  test('every file length is a Padmé length the server accepts', () => {
    fc.assert(
      fc.property(fc.nat(30 * 1024 * 1024), fc.constantFrom(2, 27, 35), (length, prefix) => {
        const size = total(length, prefix)
        expect(isPadmeSize(size)).toBe(true)
        expect(size).toBeLessThanOrEqual((length + 200 + length / 3800) * 1.12)
      }),
      { numRuns: 2000 },
    )
  })

  // Lengths around chunk boundaries, where some Padmé totals cannot be produced.
  test('holds around every chunk boundary', () => {
    for (let chunks = 1; chunks <= 64; chunks++) {
      for (let offset = -200; offset <= 50; offset++) {
        expect(isPadmeSize(total(chunks * CHUNK_BYTES + offset, 2))).toBe(true)
      }
    }
  })

  test('real blobs and backups have those lengths', async () => {
    const key = generateBlobKey()
    const kit = generateRecoveryKit()
    for (const length of [0, 1, 1000, CHUNK_BYTES - 1, CHUNK_BYTES, 200_001]) {
      const data = content(length)
      expect(isPadmeSize(encryptBlob(key, data, context).encrypted.length)).toBe(true)
      const file = await encryptBackup({ recoveryKit: kit }, data, { createdAt: 1 })
      expect(isPadmeSize(file.length)).toBe(true)
    }
  })
})

describe('blobs', () => {
  test.each([0, 1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 3 * CHUNK_BYTES + 5])(
    'round trips %i bytes',
    (length) => {
      const key = generateBlobKey()
      const data = content(length)
      const { encrypted, hash } = encryptBlob(key, data, context)
      const opened = decryptBlob(key, encrypted, { ...context, hash })
      expect(opened.length).toBe(length)
      expect(Buffer.from(opened).equals(data)).toBe(true)
    },
  )

  test('files of nearly equal size have equal ciphertext size', () => {
    const key = generateBlobKey()
    expect(encryptBlob(key, content(100_000), context).encrypted.length).toBe(
      encryptBlob(key, content(100_100), context).encrypted.length,
    )
  })

  test('wrong key or context', () => {
    const key = generateBlobKey()
    const { encrypted, hash } = encryptBlob(key, bytes('photo'), context)
    const stored = { ...context, hash }
    expect(errorCode(() => decryptBlob(generateBlobKey(), encrypted, stored))).toBe(
      'decrypt-failed',
    )
    for (const wrong of [
      { ...stored, treeId: 'tree-2' },
      { ...stored, blobId: 'blob-2' },
    ]) {
      expect(errorCode(() => decryptBlob(key, encrypted, wrong))).toBe('decrypt-failed')
    }
  })

  test('a viewer who holds the blob key cannot swap the photo', () => {
    const key = generateBlobKey()
    const original = encryptBlob(key, bytes('birth certificate'), context)
    const forged = encryptBlob(key, bytes('forged certificate'), context)
    const stored = { ...context, hash: original.hash }
    expect(errorCode(() => decryptBlob(key, forged.encrypted, stored))).toBe('wrong-context')
    expect(blobHash(original.encrypted)).toEqual(original.hash)
    expect(
      errorCode(() => decryptBlob(key, original.encrypted, { ...context, hash: new Uint8Array() })),
    ).toBe('invalid-argument')
  })

  test('every single-bit flip is rejected', () => {
    const key = generateBlobKey()
    // With the hash of the tampered bytes, so that the stream's own checks must reject them.
    expectEveryBitFlipRejected(encryptBlob(key, bytes('photo'), context).encrypted, (data) =>
      decryptBlob(key, data, { ...context, hash: blobHash(data) }),
    )
  })

  test('truncation, reordering, duplication and appended data are rejected', () => {
    const key = generateBlobKey()
    const { encrypted } = encryptBlob(key, content(3 * CHUNK_BYTES), context)
    const open = (data: Uint8Array) =>
      errorCode(() => decryptBlob(key, data, { ...context, hash: blobHash(data) }))
    const start = 2 + STREAM_HEADER_BYTES
    const size = CHUNK_BYTES + 17
    const head = encrypted.subarray(0, start)
    const chunk = (i: number) => encrypted.subarray(start + i * size, start + (i + 1) * size)
    const chunks = Math.ceil((encrypted.length - start) / size)
    const all = Array.from({ length: chunks }, (_, i) => chunk(i))
    const join = (parts: Uint8Array[]) => new Uint8Array(Buffer.concat([head, ...parts]))
    expect(open(join(all))).toBe('accepted')

    const tampered = [
      join(all.slice(0, -1)), // final chunk dropped at a chunk boundary
      join([all[1]!, all[0]!, ...all.slice(2)]),
      join([all[0]!, all[0]!, ...all.slice(1)]),
      join([...all, all.at(-1)!]),
      join([...all, new Uint8Array(1)]),
      encrypted.slice(0, encrypted.length - 1),
      encrypted.slice(0, start),
      flipBit(encrypted, (start + size + 100) * 8),
      flipBit(encrypted, encrypted.length * 8 - 1),
    ]
    for (const data of tampered) {
      expect(open(data)).toBe('decrypt-failed')
    }
  })
})

describe('backup files', () => {
  const createdAt = 1_795_000_000_000
  const data = bytes('every tree and key the user has')

  test('keyed from the recovery kit', async () => {
    const kit = generateRecoveryKit()
    const file = await encryptBackup({ recoveryKit: kit }, data, { createdAt })
    expect(inspectBackup(file)).toEqual({ keySource: 'recovery-kit', createdAt })
    expect(await decryptBackup({ recoveryKit: kit }, file)).toEqual({ data, createdAt })
    expect(
      await asyncErrorCode(() => decryptBackup({ recoveryKit: generateRecoveryKit() }, file)),
    ).toBe('wrong-context')
    expect(await asyncErrorCode(() => decryptBackup({ password: 'x' }, file))).toBe('wrong-context')
  })

  test('keyed from the recovery kit: every single-bit flip is rejected', async () => {
    const kit = generateRecoveryKit()
    const file = await encryptBackup({ recoveryKit: kit }, data, { createdAt })
    const accepted: number[] = []
    for (let bit = 0; bit < file.length * 8; bit++) {
      const code = await asyncErrorCode(() =>
        decryptBackup({ recoveryKit: kit }, flipBit(file, bit)),
      )
      if (code === 'accepted') accepted.push(bit)
    }
    expect(accepted).toEqual([])
  })

  test('any content round trips', async () => {
    const kit = generateRecoveryKit()
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 200_000, size: 'max' }), async (payload) => {
        const file = await encryptBackup({ recoveryKit: kit }, payload, { createdAt })
        const opened = await decryptBackup({ recoveryKit: kit }, file)
        expect(Buffer.from(opened.data).equals(payload)).toBe(true)
      }),
      { numRuns: 15 },
    )
  })

  test('keyed from a backup password', { timeout: 30_000 }, async () => {
    const password = { password: 'grandmother’s river' }
    const file = await encryptBackup(password, data, { createdAt })
    expect(inspectBackup(file)).toEqual({ keySource: 'password', createdAt })
    expect(await decryptBackup(password, file)).toEqual({ data, createdAt })
    expect(await asyncErrorCode(() => decryptBackup({ password: 'wrong' }, file))).toBe(
      'decrypt-failed',
    )
    expect(
      await asyncErrorCode(() => decryptBackup({ recoveryKit: generateRecoveryKit() }, file)),
    ).toBe('wrong-context')
    // Salt, creation time, stream header, body and tag.
    for (const byte of [3, 34, 40, file.length - 20, file.length - 1]) {
      expect(await asyncErrorCode(() => decryptBackup(password, flipBit(file, byte * 8)))).toBe(
        'decrypt-failed',
      )
    }
    // opslimit lowered from 3 to 2 in the header (last byte of the u32 at offset 19).
    expect(await asyncErrorCode(() => decryptBackup(password, flipBit(file, 22 * 8)))).toBe(
      'weak-parameters',
    )
  })

  test('truncated and random files only ever raise CryptoError', async () => {
    const kit = generateRecoveryKit()
    const file = await encryptBackup({ recoveryKit: kit }, data, { createdAt })
    for (let length = 0; length < file.length; length++) {
      await expect(decryptBackup({ recoveryKit: kit }, file.slice(0, length))).rejects.toThrow(
        CryptoError,
      )
    }
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 200 }), async (junk) => {
        await expect(decryptBackup({ recoveryKit: kit }, junk)).rejects.toThrow(CryptoError)
      }),
    )
  })
})
