/**
 * The two files kept for each photo, and the only formats they may be in. `preparePhoto` makes
 * them; whatever shows one goes by its bytes, not by what the family's record says it is.
 */
export const FULL = { size: 640, maxBytes: 110_000 }
export const THUMBNAIL = { size: 160, maxBytes: 12_000 }

export type PhotoType = 'image/webp' | 'image/jpeg'

export const photoType = (bytes: Uint8Array): PhotoType | undefined => {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  const text = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4))
  return text(0) === 'RIFF' && text(8) === 'WEBP' ? 'image/webp' : undefined
}

export const photoUrl = (bytes: Uint8Array): string => {
  const type = photoType(bytes)
  if (!type) throw new Error('not-a-picture')
  return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
}
