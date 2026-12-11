import { mediaInUse, type TreeState } from '@tawi/domain'

const COLLECTIONS = [
  'persons',
  'unions',
  'parentLinks',
  'places',
  'sources',
  'notes',
  'media',
  'sameAsLinks',
] as const

/**
 * What a backup of the same family adds to a shared tree: its records that the tree does not hold.
 * A record the tree already has stays as the tree has it, whatever the backup says, so a restore
 * never undoes a removal or an edit someone else made, so a photo taken off stays off. Settings
 * and member profiles stay too.
 */
export const addMissing = (shared: TreeState, backup: TreeState): TreeState => {
  const next = { ...shared }
  for (const name of COLLECTIONS) {
    next[name] = { ...backup[name], ...shared[name] } as never
  }
  const used: ReadonlySet<string> = mediaInUse(next)
  next.media = Object.fromEntries(
    Object.entries(next.media).filter(([id]) => id in shared.media || used.has(id)),
  )
  return next
}

/** How many people the backup would add. */
export const missingPeople = (shared: TreeState, backup: TreeState): number =>
  Object.entries(backup.persons).filter(
    ([id, person]) => !(id in shared.persons) && !person.removed,
  ).length
