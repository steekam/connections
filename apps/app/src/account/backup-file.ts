/**
 * What is inside a backup, before it is locked: JSON, then, if the family has photos, a zero byte
 * and the photos' bytes as they are. JSON never holds a zero byte, so a backup without photos,
 * like every one made before there were any, is the JSON alone.
 */
export type Photo = { id: string; picture: Uint8Array }

export const packBackup = (data: object, photos: readonly Photo[]): Uint8Array => {
  const encoder = new TextEncoder()
  if (photos.length === 0) return encoder.encode(JSON.stringify(data))
  const json = encoder.encode(
    JSON.stringify({ ...data, photos: photos.map(({ id, picture }) => [id, picture.length]) }),
  )
  const packed = new Uint8Array(
    photos.reduce((size, { picture }) => size + picture.length, json.length + 1),
  )
  packed.set(json)
  let at = json.length + 1
  for (const { picture } of photos) {
    packed.set(picture, at)
    at += picture.length
  }
  return packed
}

export const unpackBackup = <T>(packed: Uint8Array): { data: T; photos: Photo[] } => {
  const zero = packed.indexOf(0)
  const json = zero === -1 ? packed : packed.subarray(0, zero)
  const { photos = [], ...data } = JSON.parse(new TextDecoder().decode(json)) as {
    photos?: [string, number][]
  }
  let at = json.length + 1
  return {
    data: data as T,
    photos: photos.map(([id, length]) => ({ id, picture: packed.subarray(at, (at += length)) })),
  }
}
