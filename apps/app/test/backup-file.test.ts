import { describe, expect, it } from 'vitest'
import { packBackup, unpackBackup } from '../src/account/backup-file'

const data = { version: 1, treeId: 't', main: 'bWFpbg==' }

describe('what is inside a backup', () => {
  it('gives back the photos byte for byte', () => {
    const photos = [
      { id: 'a', picture: new Uint8Array([0xff, 0xd8, 0, 0, 7]) },
      { id: 'b', picture: new Uint8Array([0, 1]) },
    ]
    expect(unpackBackup(packBackup(data, photos))).toEqual({ data, photos })
  })

  it('opens a backup made before there were photos', () => {
    const old = new TextEncoder().encode(JSON.stringify(data))
    expect(unpackBackup(old)).toEqual({ data, photos: [] })
    expect(packBackup(data, [])).toEqual(old)
  })

  it('adds no more than the photos and their list', () => {
    const picture = new Uint8Array(1_000_000).fill(9)
    expect(packBackup(data, [{ id: 'a', picture }]).length).toBeLessThan(picture.length + 200)
  })
})
