/**
 * Which uploaded files the family still uses. The server cannot read the tree, so it deletes what
 * a phone calls unused, 30 days later. Calling one in use unused loses a photo; the other way
 * round only wastes some space.
 */
import type { MediaAsset, TreeState } from '@tawi/domain'
import { isNewerThanApp, readTree } from '@tawi/sync'
import type { Replica } from '@tawi/sync/engine'

type ServerFile = { id: string; unused: boolean }

export const filesOf = (asset: MediaAsset): string[] =>
  [asset.blobId, asset.thumbnail?.blobId].filter((id) => id !== undefined)

/** Every file the tree speaks of, even for someone removed, who can be brought back. */
export const filesInUse = (state: TreeState): Set<string> =>
  new Set(Object.values(state.media).flatMap(filesOf))

/**
 * Whether this phone can read all of the family, once it is up to date. One that may not see
 * living relatives' details, whose app is too old for some records, or that had to leave someone's
 * changes out, could take a photo it cannot see for an unused one.
 */
export const seesWholeTree = (
  replica: Pick<Replica, 'docs' | 'warnings' | 'quarantine'>,
): boolean =>
  replica.docs.details !== undefined &&
  !isNewerThanApp(replica.docs) &&
  readTree(replica.docs).problems.length === 0 &&
  replica.warnings().length === 0 &&
  replica.quarantine().length === 0

/** What to tell the server about its files. */
export const marksFor = (
  files: readonly ServerFile[],
  inUse: ReadonlySet<string>,
  wholeTree: boolean,
): { unused: string[]; inUse: string[] } => ({
  unused: wholeTree
    ? files.filter((file) => !file.unused && !inUse.has(file.id)).map((file) => file.id)
    : [],
  inUse: files.filter((file) => file.unused && inUse.has(file.id)).map((file) => file.id),
})
