/**
 * Commands for places, notes, sources and media references. Places, notes and sources have no
 * tombstone: removing one deletes it, so removal is refused while something still points at it.
 */
import { Result } from 'effect'
import type { CommandResult } from './commands'
import { editPerson } from './commands'
import { isValidFuzzyDate } from './dates'
import type { MediaId, NoteId, PersonId, PlaceId, SourceId } from './ids'
import type { Citation, MediaAsset, MediaRef, Note, Place, Source, TreeState } from './records'
import type { RuleViolation } from './rules'
import { isActivePerson, valuesOf } from './tree'

export type PlacePatch = {
  name?: string
  kind?: string | null
  parentPlaceId?: PlaceId | null
}

export type SourcePatch = {
  title?: string
  kind?: Source['kind']
  author?: string | null
  date?: Source['date'] | null
}

const refuse = (violation: RuleViolation): CommandResult => Result.fail([violation])

const blank = (recordId: string, field: string): CommandResult =>
  refuse({ code: 'blank-text', recordId, field })

const unknown = (recordId: string): CommandResult => refuse({ code: 'unknown-record', recordId })

const inUse = (recordId: string): CommandResult => refuse({ code: 'record-in-use', recordId })

const omit = <T extends object>(record: T, key: string): T =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as T

const patched = <T extends object>(current: T, patch: object): T => {
  const next = new Map<string, unknown>(Object.entries(current))
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) next.delete(key)
    else if (value !== undefined) next.set(key, value)
  }
  return Object.fromEntries(next) as T
}

const insidePlace = (state: TreeState, placeId: PlaceId, ancestor: PlaceId): boolean => {
  const seen = new Set<PlaceId>()
  let current: PlaceId | undefined = placeId
  while (current !== undefined && !seen.has(current)) {
    if (current === ancestor) return true
    seen.add(current)
    current = state.places[current]?.parentPlaceId
  }
  return false
}

const putPlace = (state: TreeState, place: Place): CommandResult => {
  if (place.name.trim() === '') return blank(place.id, 'name')
  const parent = place.parentPlaceId
  if (parent !== undefined) {
    if (!state.places[parent]) return unknown(parent)
    if (insidePlace(state, parent, place.id)) {
      return refuse({ code: 'place-cycle', recordId: place.id })
    }
  }
  return Result.succeed({ ...state, places: { ...state.places, [place.id]: place } })
}

export const addPlace = (state: TreeState, place: Place): CommandResult =>
  state.places[place.id]
    ? refuse({ code: 'duplicate-id', recordId: place.id })
    : putPlace(state, place)

export const editPlace = (state: TreeState, id: PlaceId, patch: PlacePatch): CommandResult => {
  const current = state.places[id]
  return current ? putPlace(state, patched(current, patch)) : unknown(id)
}

export const removePlace = (state: TreeState, id: PlaceId): CommandResult => {
  if (!state.places[id]) return unknown(id)
  const used =
    valuesOf(state.persons).some((p) => valuesOf(p.events).some((e) => e.placeId === id)) ||
    valuesOf(state.unions).some((u) => u.placeId === id) ||
    valuesOf(state.places).some((p) => p.parentPlaceId === id)
  return used ? inUse(id) : Result.succeed({ ...state, places: omit(state.places, id) })
}

const noteTargetExists = (state: TreeState, about: Note['about']): boolean => {
  switch (about.kind) {
    case 'person':
      return isActivePerson(state, about.id)
    case 'union':
      return state.unions[about.id] !== undefined
    case 'tree':
      return true
  }
}

export const addNote = (state: TreeState, note: Note): CommandResult => {
  if (state.notes[note.id]) return refuse({ code: 'duplicate-id', recordId: note.id })
  if (!noteTargetExists(state, note.about)) return unknown(note.about.id)
  if (note.body.trim() === '') return blank(note.id, 'body')
  return Result.succeed({ ...state, notes: { ...state.notes, [note.id]: note } })
}

export const editNote = (state: TreeState, id: NoteId, body: string): CommandResult => {
  const current = state.notes[id]
  if (!current) return unknown(id)
  if (body.trim() === '') return blank(id, 'body')
  return Result.succeed({ ...state, notes: { ...state.notes, [id]: { ...current, body } } })
}

export const removeNote = (state: TreeState, id: NoteId): CommandResult =>
  state.notes[id] ? Result.succeed({ ...state, notes: omit(state.notes, id) }) : unknown(id)

const putSource = (state: TreeState, source: Source): CommandResult => {
  if (source.title.trim() === '') return blank(source.id, 'title')
  if (source.date && !isValidFuzzyDate(source.date)) {
    return refuse({ code: 'invalid-date', recordId: source.id, field: 'date' })
  }
  return Result.succeed({ ...state, sources: { ...state.sources, [source.id]: source } })
}

export const addSource = (state: TreeState, source: Source): CommandResult =>
  state.sources[source.id]
    ? refuse({ code: 'duplicate-id', recordId: source.id })
    : putSource(state, source)

export const editSource = (state: TreeState, id: SourceId, patch: SourcePatch): CommandResult => {
  const current = state.sources[id]
  return current ? putSource(state, patched(current, patch)) : unknown(id)
}

const citationsIn = (state: TreeState): Citation[] => [
  ...valuesOf(state.persons).flatMap((p) => [
    ...p.citations,
    ...valuesOf(p.events).flatMap((e) => e.citations ?? []),
  ]),
  ...valuesOf(state.unions).flatMap((u) => u.citations),
  ...valuesOf(state.parentLinks).flatMap((l) => l.citations),
]

export const removeSource = (state: TreeState, id: SourceId): CommandResult => {
  if (!state.sources[id]) return unknown(id)
  return citationsIn(state).some((c) => c.sourceId === id)
    ? inUse(id)
    : Result.succeed({ ...state, sources: omit(state.sources, id) })
}

/** Records that a person points at a photo or document. */
export const addMediaRef = (state: TreeState, id: PersonId, ref: MediaRef): CommandResult =>
  editPerson(state, id, { mediaRefs: { [ref.mediaId]: ref } })

/** The photos and documents that some record points at. */
export const mediaInUse = (state: TreeState): Set<MediaId> =>
  new Set([
    ...valuesOf(state.persons).flatMap((p) => valuesOf(p.mediaRefs).map((ref) => ref.mediaId)),
    ...valuesOf(state.sources).flatMap((source) => source.mediaIds),
    ...valuesOf(state.profiles).flatMap((profile) => profile.photoMediaId ?? []),
  ])

/** Takes a person's photo off: every one, as two phones may each have added one while apart. */
export const removePortrait = (state: TreeState, id: PersonId): CommandResult => {
  const portraits = valuesOf(state.persons[id]?.mediaRefs ?? {})
    .filter((ref) => ref.role === 'portrait')
    .map((ref) => ref.mediaId)
  const edited = editPerson(state, id, {
    mediaRefs: Object.fromEntries(portraits.map((mediaId) => [mediaId, null])),
  })
  return Result.map(edited, (next) => {
    const used = mediaInUse(next)
    const unused = portraits.filter((mediaId) => !used.has(mediaId))
    return { ...next, media: unused.reduce((media, mediaId) => omit(media, mediaId), next.media) }
  })
}

/**
 * A person's photo, in place of any earlier one: the record of the uploaded files, and the
 * person's link to it.
 */
export const setPortrait = (state: TreeState, id: PersonId, asset: MediaAsset): CommandResult =>
  state.media[asset.id]
    ? refuse({ code: 'duplicate-id', recordId: asset.id })
    : Result.flatMap(removePortrait(state, id), (next) =>
        addMediaRef({ ...next, media: { ...next.media, [asset.id]: asset } }, id, {
          mediaId: asset.id,
          role: 'portrait',
        }),
      )

export const removeMediaRef = (state: TreeState, id: PersonId, mediaId: MediaId): CommandResult =>
  state.persons[id]?.mediaRefs[mediaId]
    ? editPerson(state, id, { mediaRefs: { [mediaId]: null } })
    : unknown(mediaId)
