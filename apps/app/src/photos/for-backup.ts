/** The family's photos, for a backup: fetched from the server if this phone has not seen them. */
import type { TreeState } from '@tawi/domain'
import type { Photo } from '../account/backup-file'
import { refusal } from '../account/api'
import { loadPhoto } from './load'
import { portraitOf } from './portrait'

const WAIT_WHEN_BUSY = 20_000

/** A big family asks for more files in a minute than the server gives, so a refusal is waited out. */
const fetched = async (file: Parameters<typeof loadPhoto>[0]): Promise<Uint8Array> => {
  for (let tries = 1; ; tries++) {
    try {
      return await loadPhoto(file)
    } catch (error) {
      if (refusal(error) !== 'RateLimited' || tries === 4) throw error
      await new Promise((resolve) => setTimeout(resolve, WAIT_WHEN_BUSY))
    }
  }
}

/** Both files of everyone's photo, and how many photos could not be fetched whole. */
export const photosForBackup = async (
  state: TreeState,
): Promise<{ photos: Photo[]; missing: number }> => {
  const assets = new Set(
    Object.values(state.persons).flatMap((person) => portraitOf(state, person.id) ?? []),
  )
  const photos: Photo[] = []
  let missing = 0
  // One at a time, so a modest phone holds no more than it must.
  for (const asset of assets) {
    try {
      for (const file of [asset, { ...asset, ...asset.thumbnail }]) {
        photos.push({ id: file.blobId, picture: await fetched(file) })
      }
    } catch (error) {
      console.warn(error)
      missing += 1
    }
  }
  return { photos, missing }
}
