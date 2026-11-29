// Size hiding. Small records use fixed buckets (data-schema §2.3); files are sized so that the whole
// ciphertext is a Padmé length (Nikitin et al., "Reducing Metadata Leakage from Encrypted Files and
// Communication with PURBs"). Both use ISO/IEC 7816-4 padding: a 0x80 byte, then zeros.
import { fail } from './errors'
import { sodium } from './sodium'

export const BUCKETS = [512, 2048, 8192, 32768, 131072] as const
const LARGE_BLOCK = 131072

function bucketFor(length: number): number {
  for (const bucket of BUCKETS) if (length < bucket) return bucket
  return LARGE_BLOCK
}

export function padToBucket(data: Uint8Array): Uint8Array {
  return sodium().pad(data, bucketFor(data.length))
}

export function unpadBucket(padded: Uint8Array): Uint8Array {
  const length = padded.length
  const blockSize = (BUCKETS as readonly number[]).includes(length) ? length : LARGE_BLOCK
  if (length === 0 || length % blockSize !== 0) fail('malformed', 'bad padded length')
  try {
    return sodium().unpad(padded, blockSize)
  } catch {
    return fail('malformed', 'bad padding')
  }
}

function bitLength(value: number): number {
  let bits = 0
  while (value >= 1) {
    value = Math.floor(value / 2)
    bits++
  }
  return bits
}

// Padmé: keep the top floor(log2 E) + 1 bits of the length, where E = floor(log2 L), and round the
// rest up. Overhead is at most about 12% and the length leaks O(log log L) bits.
export function padmeLength(length: number): number {
  if (!Number.isSafeInteger(length) || length < 0) fail('invalid-argument', 'length')
  if (length < 2) return length
  const e = bitLength(length) - 1
  const s = bitLength(e)
  const lastBits = e - s
  const step = 2 ** lastBits
  return Math.ceil(length / step) * step
}

// A 0x80 byte after the data, then zeros up to `length`.
export function padTo(data: Uint8Array, length: number): Uint8Array {
  if (length <= data.length) fail('invalid-argument', 'padded length')
  const out = new Uint8Array(length)
  out.set(data)
  out[data.length] = 0x80
  return out
}

export function unpadMarker(padded: Uint8Array): Uint8Array {
  let index = padded.length - 1
  while (index >= 0 && padded[index] === 0) index--
  if (index < 0 || padded[index] !== 0x80) fail('malformed', 'bad padding')
  return padded.slice(0, index)
}
