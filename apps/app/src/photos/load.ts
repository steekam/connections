/** A photo's bytes: from this phone if it has been seen here, otherwise from the server. */
import type { BlobId, TreeId as ApiTreeId } from '@tawi/api-contract'
import { decryptBlob, init, openBlobKey } from '@tawi/crypto'
import type { MediaAsset } from '@tawi/domain'
import { ensureSession } from '../account/account'
import { api } from '../account/api'
import { engine } from '../sharing/live'
import { currentDevice, db, familyVault } from '../state/family'

/** Sealed like everything else on the phone, so it can be shown with no internet. */
export const keepPhoto = async (treeId: string, blobId: string, picture: Uint8Array) => {
  const sealed = await familyVault().seal('blobs', blobId, picture)
  await db.blobs.put({ id: blobId, treeId, sealed })
}

/** The full photo, which is the record itself, or its thumbnail. */
export type PhotoFile = Pick<MediaAsset, 'blobId' | 'blobKey' | 'blobHash'>

export const loadPhoto = async (file: PhotoFile): Promise<Uint8Array> => {
  const { blobId, blobKey, blobHash } = file
  const kept = await db.blobs.get(blobId)
  if (kept) return familyVault().open('blobs', blobId, kept.sealed)
  const treeId = currentDevice()!.treeId!
  await init()
  await ensureSession()
  const encrypted = await api((c) =>
    c.blobs.download({
      params: { treeId: treeId as unknown as ApiTreeId, blobId: blobId as BlobId },
    }),
  )
  const { membership } = await engine()
  const key = openBlobKey(membership.current().keys, blobKey, blobId)
  try {
    const picture = decryptBlob(key, encrypted, { treeId, blobId, hash: blobHash })
    await keepPhoto(treeId, blobId, picture)
    return picture
  } finally {
    key.dispose()
  }
}
