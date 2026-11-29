/**
 * Padmé padding (Nikitin et al., 2019): rounds a length up so that at most
 * O(log log n) bits of it leak. Blobs are uploaded at exactly `padme(n)` bytes.
 */
export const padme = (length: number): number => {
  if (!Number.isSafeInteger(length) || length < 0)
    throw new RangeError('length must be a non-negative integer')
  if (length < 2) return length
  const e = Math.floor(Math.log2(length))
  const s = Math.floor(Math.log2(e)) + 1
  const mask = 2 ** (e - s) - 1
  return Math.ceil(length / (mask + 1)) * (mask + 1)
}

export const isPadmeSize = (length: number): boolean =>
  Number.isSafeInteger(length) && length >= 0 && padme(length) === length
