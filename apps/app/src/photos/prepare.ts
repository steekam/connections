/**
 * Turns a picture from the phone into the two files that are kept: one square of it, the middle
 * unless someone framed another, redrawn as WebP, or as JPEG on a phone that cannot make WebP. Redrawing leaves behind everything else in
 * the original, such as where it was taken. Every photo gets into a family through here.
 */
import { FULL, photoType, THUMBNAIL, type PhotoType } from './variants'

export type Prepared = { full: Uint8Array; thumbnail: Uint8Array }

/**
 * The square to keep: where its middle is, as fractions of the picture's width and height, and how
 * many times smaller it is than the largest square that fits.
 */
export type Frame = { x: number; y: number; zoom: number }

export const CENTRE: Frame = { x: 0.5, y: 0.5, zoom: 1 }

/** The frame in the picture's own pixels, moved back inside if it hangs over an edge. */
export const squareOf = ({ width, height }: ImageBitmap, { x, y, zoom }: Frame) => {
  const side = Math.min(width, height) / zoom
  const start = (middle: number, length: number) =>
    Math.min(Math.max(middle * length - side / 2, 0), length - side)
  return { left: start(x, width), top: start(y, height), side }
}

/** Fills the canvas with the framed square. */
export const draw = (canvas: HTMLCanvasElement, picture: ImageBitmap, frame: Frame): void => {
  const context = canvas.getContext('2d')!
  // A see-through picture would otherwise turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  const { left, top, side } = squareOf(picture, frame)
  context.drawImage(picture, left, top, side, side, 0, 0, canvas.width, canvas.height)
}

/** The picture the right way up, whichever way the phone was held. */
export const openPicture = (file: Blob): Promise<ImageBitmap> =>
  createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('not-a-picture')
  })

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

const encode = async (
  canvas: HTMLCanvasElement,
  type: PhotoType,
  quality: number,
): Promise<Uint8Array | undefined> => {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined
}

const square = async (
  picture: ImageBitmap,
  frame: Frame,
  { size, maxBytes }: typeof FULL,
): Promise<Uint8Array> => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas, picture, frame)
  // A phone that cannot make WebP does not say so: it hands back a PNG.
  const trial = await encode(canvas, 'image/webp', QUALITIES[0]!)
  const type = trial && photoType(trial) === 'image/webp' ? 'image/webp' : 'image/jpeg'
  for (const quality of QUALITIES) {
    const bytes = await encode(canvas, type, quality)
    if (!bytes) break
    const picture = type === 'image/jpeg' ? withoutExif(bytes) : bytes
    if (picture.length <= maxBytes) return picture
  }
  throw new Error('not-a-picture')
}

export const preparePhoto = async (file: Blob, frame: Frame = CENTRE): Promise<Prepared> => {
  const picture = await openPicture(file)
  try {
    return {
      full: await square(picture, frame, FULL),
      thumbnail: await square(picture, frame, THUMBNAIL),
    }
  } finally {
    picture.close()
  }
}
