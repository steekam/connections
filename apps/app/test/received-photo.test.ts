import { expect, test } from 'vitest'
import { pictureSize, prepareReceived } from '../src/photos/received'

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0))
const webp = (kind: string, rest: number[]) =>
  new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii(`WEBP${kind}`), 0, 0, 0, 0, ...rest])
/** One with an EXIF block before its frame header. */
const jpeg = (width: number, height: number) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    0,
    4,
    1,
    2,
    0xff,
    0xc2,
    0,
    11,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    1,
    1,
    0x11,
    0,
  ])

test('the size of a picture is read from any kind a phone makes', () => {
  expect(pictureSize(jpeg(640, 480))).toEqual([640, 480])
  expect(pictureSize(webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 0x80, 2, 0xe0, 1]))).toEqual([640, 480])
  expect(pictureSize(webp('VP8X', [0, 0, 0, 0, 0x7f, 2, 0, 0xdf, 1, 0]))).toEqual([640, 480])
  // Lossless: 14 bits for each side, less one.
  const packed = 639 + 479 * 0x4000
  const bits = [packed & 255, (packed >> 8) & 255, (packed >> 16) & 255, packed >>> 24]
  expect(pictureSize(webp('VP8L', [0x2f, ...bits]))).toEqual([640, 480])
})

test('anything that is not a picture has no size', () => {
  expect(pictureSize(new Uint8Array(ascii('<svg>')))).toBeUndefined()
  expect(pictureSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBeUndefined()
  expect(pictureSize(webp('ANIM', []))).toBeUndefined()
})

test('a marker that has no length does not hide the real header', () => {
  const afterIt = jpeg(640, 640).slice(8)
  expect(pictureSize(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 4, 1, 2, ...afterIt]))).toBeUndefined()
})

test.each([
  ['one that would open into a huge picture', jpeg(65_535, 65_535)],
  ['one of another shape', jpeg(640, 480)],
  ['a file that is not a picture', new Uint8Array(ascii('<svg onload=alert(1)>'))],
  [
    'one that is too large',
    Uint8Array.from({ length: 110_001 }, (_, at) => jpeg(640, 640)[at] ?? 0),
  ],
])('%s is refused before it is opened', async (_, bytes) => {
  await expect(prepareReceived(bytes)).rejects.toThrow('not-a-picture')
})
