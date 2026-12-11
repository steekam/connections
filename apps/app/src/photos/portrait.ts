import type { MediaAsset, PersonId, TreeState } from '@tawi/domain'

export const portraitOf = (state: TreeState, id: PersonId): MediaAsset | undefined => {
  const refs = Object.values(state.persons[id]?.mediaRefs ?? {})
  // Two phones may each have added one while apart: every phone then shows the same one.
  return refs
    .filter((ref) => ref.role === 'portrait')
    .map((ref) => ref.mediaId)
    .toSorted()
    .map((mediaId) => state.media[mediaId])
    .find((asset) => asset !== undefined)
}

export const hasPortraits = (state: TreeState): boolean =>
  Object.values(state.persons).some(
    (person) => !person.removed && portraitOf(state, person.id) !== undefined,
  )

export const jpegUrl = (jpeg: Uint8Array): string =>
  URL.createObjectURL(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
