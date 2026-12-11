/**
 * Turns a picture from the phone into the two files that are kept: its centre square, redrawn as
 * JPEG. Redrawing leaves behind everything else in the original, such as where it was taken.
 */
export const FULL = { size: 640, maxBytes: 120_000 }
export const THUMBNAIL = { size: 160, maxBytes: 12_000 }

export type Prepared = { full: Uint8Array; thumbnail: Uint8Array }

const QUALITIES = [0.82, 0.72, 0.6, 0.48, 0.36, 0.24, 0.12]

/** Safari adds an EXIF block of its own to what a canvas gives, so every one is cut out. */
const withoutExif = (jpeg: Uint8Array): Uint8Array => {
  const parts = [jpeg.subarray(0, 2)]
  let at = 2
  // Each block before the picture data (0xDA) is a marker and a length that counts itself.
  while (jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const end = at + 2 + (jpeg[at + 2]! << 8) + jpeg[at + 3]!
    if (jpeg[at + 1] !== 0xe1) parts.push(jpeg.subarray(at, end))
    at = end
  }
  parts.push(jpeg.subarray(at))
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const square = async (
  picture: ImageBitmap,
  { size, maxBytes }: typeof FULL,
): Promise<Uint8Array> => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  // A see-through picture would otherwise turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingQuality = 'high'
  const side = Math.min(picture.width, picture.height)
  const left = (picture.width - side) / 2
  const top = (picture.height - side) / 2
  context.drawImage(picture, left, top, side, side, 0, 0, size, size)
  for (const quality of QUALITIES) {
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/jpeg', quality),
    )
    if (!blob) break
    const jpeg = withoutExif(new Uint8Array(await blob.arrayBuffer()))
    if (jpeg.length <= maxBytes) return jpeg
  }
  throw new Error('not-a-picture')
}

export const preparePhoto = async (file: Blob): Promise<Prepared> => {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('not-a-picture')
  })
  try {
    return {
      full: await square(picture, FULL),
      thumbnail: await square(picture, THUMBNAIL),
    }
  } finally {
    picture.close()
  }
}
