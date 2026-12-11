/** Adding a photo: both files are locked and uploaded first, then the family is told of them. */
import type { BlobId, TreeId as ApiTreeId } from '@tawi/api-contract'
import { encryptBlob, generateBlobKey, init, sealBlobKey, type TreeKey } from '@tawi/crypto'
import { addPortrait, newId, type PersonId } from '@tawi/domain'
import { Result } from 'effect'
import { ensureSession } from '../account/account'
import { api } from '../account/api'
import { engine } from '../sharing/live'
import { publishFamily } from '../sharing/invites'
import { change, currentDevice } from '../state/family'
import { keepPhoto } from './load'
import { FULL, THUMBNAIL, type Prepared } from './prepare'

const upload = async (treeId: string, treeKey: TreeKey, jpeg: Uint8Array) => {
  const blobId = newId('media')
  const key = generateBlobKey()
  try {
    const { encrypted, hash } = encryptBlob(key, jpeg, { treeId, blobId })
    await api((c) =>
      c.blobs.upload({
        params: {
          treeId: treeId as unknown as ApiTreeId,
          blobId: blobId as unknown as BlobId,
        },
        payload: encrypted,
      }),
    )
    return { blobId, blobKey: sealBlobKey(treeKey, key, blobId), blobHash: hash }
  } finally {
    key.dispose()
  }
}

export const savePhoto = async (personId: PersonId, photo: Prepared): Promise<void> => {
  // A family that is only on this phone has nowhere to upload to yet.
  await publishFamily()
  await init()
  await ensureSession()
  const treeId = currentDevice()!.treeId!
  const { membership } = await engine()
  const treeKey = membership.current().keys.current
  const full = await upload(treeId, treeKey, photo.full)
  const thumbnail = await upload(treeId, treeKey, photo.thumbnail)
  await keepPhoto(treeId, full.blobId, photo.full)
  const saved = change('Photo saved. Everyone in this family will see this photo.', (state) =>
    addPortrait(state, personId, {
      id: newId('media'),
      ...full,
      mime: 'image/jpeg',
      byteLength: photo.full.length,
      width: FULL.size,
      height: FULL.size,
      thumbnail: { ...thumbnail, width: THUMBNAIL.size, height: THUMBNAIL.size },
      people: { [personId]: {} },
    }),
  )
  if (Result.isFailure(saved)) throw new Error('not-saved')
}
