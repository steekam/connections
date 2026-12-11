/** A photo sent by someone with no account, whose phone is not trusted to have made it properly. */
import { preparePhoto, type Prepared } from './prepare'
import { FULL, photoType } from './variants'

/**
 * Width and height, read without opening the picture: a small file can open into one that fills
 * the phone's memory.
 */
export const pictureSize = (bytes: Uint8Array): [number, number] | undefined => {
  const at = (from: number) => bytes[from] ?? 0
  const little = (from: number, count: number): number =>
    count === 0 ? 0 : at(from) + 256 * little(from + 1, count - 1)
  const big = (from: number) => 256 * at(from) + at(from + 1)
  if (photoType(bytes) === 'image/webp') {
    const kind = String.fromCharCode(...bytes.subarray(12, 16))
    if (kind === 'VP8X') return [little(24, 3) + 1, little(27, 3) + 1]
    if (kind === 'VP8 ') return [little(26, 2) % 0x4000, little(28, 2) % 0x4000]
    if (kind !== 'VP8L') return undefined
    const packed = little(21, 4)
    return [(packed % 0x4000) + 1, (Math.floor(packed / 0x4000) % 0x4000) + 1]
  }
  // JPEG: each block is a marker and a length. The sizes are in the frame header, 0xC0 to 0xCF.
  for (let block = 2; at(block) === 0xff; block += 2 + big(block + 2)) {
    const marker = at(block + 1)
    // A decoder reads no length after these, so it could find another header than this does.
    const bare = marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd9) || marker === 0xff
    if (bare || marker === 0xda || big(block + 2) < 2) return undefined
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [big(block + 7), big(block + 5)]
    }
  }
  return undefined
}

/** Redraws it here, so that nothing of the file itself gets into the family. */
export const prepareReceived = async (bytes: Uint8Array): Promise<Prepared> => {
  const type = photoType(bytes)
  const size = type && pictureSize(bytes)
  if (bytes.length > FULL.maxBytes || !size || size.some((side) => side !== FULL.size)) {
    throw new Error('not-a-picture')
  }
  return preparePhoto(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
}
