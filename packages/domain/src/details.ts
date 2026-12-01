/**
 * The restricted fields of a person or partnership: exact dates, places, notes and who told
 * what, and later contacts (data-schema.md 2.2). Brief 29 moves these, for living people, into
 * a separate "details" document under a second key. Screens read and write them only through
 * this file, so that split changes this file and not the screens.
 */
import { Result } from 'effect'
import { addPlace } from './annotations'
import { chain, editPerson, type CommandResult } from './commands'
import type { FuzzyDate } from './dates'
import type { EventId, IdSource, PersonId, PlaceId, UnionId } from './ids'
import type { LifeEvent, Note, Place, Source, TreeState } from './records'
import { valuesOf } from './tree'

export type LifeMoment = 'birth' | 'death'

export interface MomentDetails {
  date?: FuzzyDate
  place?: Place
}

export interface PersonDetails {
  birth: MomentDetails
  death: MomentDetails
  /** Oldest first. */
  notes: Note[]
  /** What the person's citations point at: who told the family this. */
  sources: Source[]
}

export interface UnionDetails {
  start?: FuzzyDate
  end?: FuzzyDate
  place?: Place
}

const eventEntry = (state: TreeState, id: PersonId, type: LifeMoment) =>
  Object.entries<LifeEvent>(state.persons[id]?.events ?? {}).find(([, e]) => e.type === type)

const momentOf = (state: TreeState, id: PersonId, type: LifeMoment): MomentDetails => {
  const event = eventEntry(state, id, type)?.[1]
  const place = event?.placeId ? state.places[event.placeId] : undefined
  return {
    ...(event?.date ? { date: event.date } : {}),
    ...(place ? { place } : {}),
  }
}

export const personDetails = (state: TreeState, id: PersonId): PersonDetails => ({
  birth: momentOf(state, id, 'birth'),
  death: momentOf(state, id, 'death'),
  notes: valuesOf(state.notes)
    .filter((note) => note.about.kind === 'person' && note.about.id === id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
  sources: (state.persons[id]?.citations ?? []).flatMap((citation) => {
    const source = state.sources[citation.sourceId]
    return source ? [source] : []
  }),
})

export const unionDetails = (state: TreeState, id: UnionId): UnionDetails => {
  const union = state.unions[id]
  const place = union?.placeId ? state.places[union.placeId] : undefined
  return {
    ...(union?.start ? { start: union.start } : {}),
    ...(union?.end ? { end: union.end } : {}),
    ...(place ? { place } : {}),
  }
}

const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

export const findPlaceByName = (state: TreeState, name: string): Place | undefined =>
  valuesOf(state.places).find((place) => sameName(place.name, name))

export interface MomentChange {
  /** Absent keeps the date; null clears it. */
  date?: FuzzyDate | null
  /** The place in the person's words. Absent keeps it; null or blank clears it. */
  placeName?: string | null
}

/**
 * Sets when and where a person was born or died. A place with a name already in the tree is
 * reused; a new name adds a place. An event with nothing left in it is removed.
 */
export const setLifeMoment = (
  state: TreeState,
  id: PersonId,
  type: LifeMoment,
  change: MomentChange,
  ids: IdSource,
): CommandResult => {
  if (!state.persons[id]) return Result.fail([{ code: 'unknown-record', recordId: id }])
  const entry = eventEntry(state, id, type)
  const next: { -readonly [K in keyof LifeEvent]: LifeEvent[K] } = { ...entry?.[1], type }
  let newPlace: Place | undefined

  if (change.date === null) delete next.date
  else if (change.date !== undefined) next.date = change.date

  if (change.placeName !== undefined) {
    const name = change.placeName?.trim() ?? ''
    let placeId: PlaceId | undefined
    if (name !== '') {
      const known = findPlaceByName(state, name)
      if (known) placeId = known.id
      else {
        newPlace = { id: ids.next('place'), name, altNames: [] }
        placeId = newPlace.id
      }
    }
    if (placeId === undefined) delete next.placeId
    else next.placeId = placeId
  }

  const eventId = entry ? (entry[0] as EventId) : undefined
  const empty = Object.keys(next).length === 1
  if (empty && !eventId) return Result.succeed(state)
  // Setting the moment settles which one is right: any second birth or death goes.
  const others = Object.fromEntries(
    Object.entries(state.persons[id]!.events)
      .filter(([other, event]) => event.type === type && other !== eventId)
      .map(([other]) => [other, null]),
  )
  return chain(state, [
    ...(newPlace ? [(s: TreeState) => addPlace(s, newPlace)] : []),
    (s) =>
      editPerson(s, id, {
        events: { ...others, [eventId ?? ids.next('event')]: empty ? null : next },
      }),
  ])
}
