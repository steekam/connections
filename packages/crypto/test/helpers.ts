import { createHash } from 'node:crypto'
import { expect } from 'vitest'
import { CryptoError, type CryptoErrorCode } from '../src/errors'
import { setRandomSourceForTesting } from '../src/random'

export const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')
export const unhex = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'hex'))
export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

// A reproducible byte stream: SHA-256(seed || block number), for fixed test vectors only.
export function useDeterministicRandom(seed: string): () => void {
  let block = 0
  let buffer: number[] = []
  setRandomSourceForTesting((length) => {
    while (buffer.length < length) {
      buffer.push(...createHash('sha256').update(`${seed}:${block++}`).digest())
    }
    const out = Uint8Array.from(buffer.slice(0, length))
    buffer = buffer.slice(length)
    return out
  })
  return () => setRandomSourceForTesting(undefined)
}

export function flipBit(data: Uint8Array, bit: number): Uint8Array {
  const out = new Uint8Array(data)
  out[bit >>> 3]! ^= 1 << (bit & 7)
  return out
}

export function errorCode(run: () => unknown): CryptoErrorCode | 'accepted' {
  try {
    run()
  } catch (error) {
    if (error instanceof CryptoError) return error.code
    throw error
  }
  return 'accepted'
}

export async function asyncErrorCode(
  run: () => Promise<unknown>,
): Promise<CryptoErrorCode | 'accepted'> {
  try {
    await run()
  } catch (error) {
    if (error instanceof CryptoError) return error.code
    throw error
  }
  return 'accepted'
}

// Every single-bit flip must be rejected with a CryptoError, never accepted or crash otherwise.
export function expectEveryBitFlipRejected(
  data: Uint8Array,
  open: (tampered: Uint8Array) => unknown,
): void {
  expect(errorCode(() => open(data))).toBe('accepted')
  const accepted: number[] = []
  for (let bit = 0; bit < data.length * 8; bit++) {
    if (errorCode(() => open(flipBit(data, bit))) === 'accepted') accepted.push(bit)
  }
  expect(accepted).toEqual([])
}

export function combinations<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]]
  return items.flatMap((item, i) =>
    combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  )
}
