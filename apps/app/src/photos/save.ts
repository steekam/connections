/** Saving a photo: both files are locked and uploaded first, then the family is told of them. */
import type { BlobId, TreeId as ApiTreeId } from '@tawi/api-contract'
import { encryptBlob, generateBlobKey, init, sealBlobKey, type TreeKey } from '@tawi/crypto'
import { newId, setPortrait, type MediaAsset, type PersonId } from '@tawi/domain'
import { Result } from 'effect'
import { ensureSession } from '../account/account'
import { api } from '../account/api'
import { engine } from '../sharing/live'
import { publishFamily } from '../sharing/invites'
import { amend, change, currentDevice } from '../state/family'
import { keepPhoto } from './load'
import { portraitOf } from './portrait'
import type { Prepared } from './prepare'
import { FULL, photoType, THUMBNAIL } from './variants'

const upload = async (treeId: string, treeKey: TreeKey, picture: Uint8Array) => {
  const blobId = newId('media')
  const key = generateBlobKey()
  try {
    const { encrypted, hash } = encryptBlob(key, picture, { treeId, blobId })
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

export const uploadPhoto = async (personId: PersonId, photo: Prepared): Promise<MediaAsset> => {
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
  await keepPhoto(treeId, thumbnail.blobId, photo.thumbnail)
  return {
    id: newId('media'),
    ...full,
    mime: photoType(photo.full)!,
    byteLength: photo.full.length,
    width: FULL.size,
    height: FULL.size,
    thumbnail: { ...thumbnail, width: THUMBNAIL.size, height: THUMBNAIL.size },
    people: { [personId]: {} },
  }
}

export const savePhoto = async (personId: PersonId, photo: Prepared): Promise<void> => {
  const asset = await uploadPhoto(personId, photo)
  const saved = change('Photo saved. Everyone in this family will see this photo.', (state) =>
    setPortrait(state, personId, asset),
  )
  if (Result.isFailure(saved)) throw new Error('not-saved')
}

/** Uploads again a photo whose files the server no longer has, from this phone's own copy. */
export const sendPhotoAgain = async (
  personId: PersonId,
  lost: MediaAsset,
  photo: Prepared,
): Promise<void> => {
  const asset = await uploadPhoto(personId, photo)
  amend((state) =>
    portraitOf(state, personId)?.id === lost.id
      ? setPortrait(state, personId, asset)
      : Result.succeed(state),
  )
}
