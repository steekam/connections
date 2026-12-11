/** Keeps the server's photo files, and this phone's copies of them, in step with the family. */
import { maxMarkedBlobs, type BlobId, type TreeId as ApiTreeId } from '@tawi/api-contract'
import type { PersonId, TreeState } from '@tawi/domain'
import { readTree } from '@tawi/sync'
import { ensureSession } from '../account/account'
import { api } from '../account/api'
import { caughtUp } from '../sharing/live'
import { currentDevice, currentState, db, familyVault, mayChange } from '../state/family'
import { portraitOf } from './portrait'
import { filesInUse, filesOf, marksFor, seesWholeTree } from './unused'

const WAIT_AFTER_FAILURE = 5 * 60 * 1000

const keptPhoto = async (blobId: string): Promise<Uint8Array | undefined> => {
  const kept = await db.blobs.get(blobId)
  return kept && familyVault().open('blobs', blobId, kept.sealed)
}

/**
 * A phone that was away for long can bring back a photo whose files the server has deleted: one
 * put back with Undo, or one whose upload nobody else had heard of. It sends its own copy again.
 */
const sendLostAgain = async (state: TreeState, onServer: ReadonlySet<string>): Promise<void> => {
  for (const id of Object.keys(state.persons) as PersonId[]) {
    const asset = portraitOf(state, id)
    if (!asset?.thumbnail || filesOf(asset).every((file) => onServer.has(file))) continue
    const full = await keptPhoto(asset.blobId)
    const thumbnail = await keptPhoto(asset.thumbnail.blobId)
    if (!full || !thumbnail) continue
    const { sendPhotoAgain } = await import('./save')
    await sendPhotoAgain(id, asset, { full, thumbnail })
  }
}

const tidy = async (treeId: string): Promise<void> => {
  const params = { treeId: treeId as unknown as ApiTreeId }
  const kept = await db.blobs.where('treeId').equals(treeId).primaryKeys()
  await ensureSession()
  // Listed before the family is read: a photo added in between must not look unused.
  const files = await api((c) => c.blobs.list({ params }))
  const { replica } = await caughtUp()
  if (currentDevice()!.treeId !== treeId) return
  const { state } = readTree(replica.docs)
  const inUse = filesInUse(state)

  if (mayChange()) {
    const marks = marksFor(files, inUse, seesWholeTree(replica))
    for (const way of ['inUse', 'unused'] as const) {
      for (let at = 0; at < marks[way].length; at += maxMarkedBlobs) {
        const ids = marks[way].slice(at, at + maxMarkedBlobs) as BlobId[]
        await api((c) => c.blobs.mark({ params, payload: { unused: [], inUse: [], [way]: ids } }))
      }
    }
    // Listed again: a photo added since the first list is not lost.
    const now = await api((c) => c.blobs.list({ params }))
    await sendLostAgain(state, new Set(now.map((file) => file.id)))
  }

  // This phone's copies go when the server's have gone.
  const wanted = new Set([...files.map((file) => file.id as string), ...inUse])
  await db.blobs.bulkDelete(kept.filter((id) => !wanted.has(id)))
}

let tidied = ''
let waitUntil = 0
let running = false

/** Called often while this phone is up to date. Does its work once, then when photos change. */
export const tidyPhotos = (): void => {
  if (running || Date.now() < waitUntil) return
  const treeId = currentDevice()!.treeId!
  const photos = [treeId, ...Object.keys(currentState().media).sort()].join()
  if (photos === tidied) return
  running = true
  tidy(treeId)
    .then(
      () => {
        tidied = photos
      },
      (error: unknown) => {
        console.warn(error)
        waitUntil = Date.now() + WAIT_AFTER_FAILURE
      },
    )
    .finally(() => {
      running = false
    })
}
