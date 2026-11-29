import { fail } from './errors'
import { sodium } from './sodium'

type RandomSource = (length: number) => Uint8Array

let override: RandomSource | undefined

// Test-only hook for deterministic test vectors. Not exported from the package entry points.
export function setRandomSourceForTesting(source: RandomSource | undefined): void {
  override = source
}

export function randomBytes(length: number): Uint8Array {
  if (override !== undefined) {
    const out = override(length)
    if (out.length !== length) fail('invalid-argument', 'test random source returned wrong length')
    return out
  }
  return sodium().randombytes_buf(length)
}

// Uniform integer in [0, upperBound) by rejection sampling over single bytes.
export function randomBelow(upperBound: number): number {
  if (!Number.isInteger(upperBound) || upperBound < 1 || upperBound > 256) {
    fail('invalid-argument', 'upperBound')
  }
  const limit = 256 - (256 % upperBound)
  for (;;) {
    const byte = randomBytes(1)[0]!
    if (byte < limit) return byte % upperBound
  }
}
