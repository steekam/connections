import {
  asId,
  seededIds,
  type PersonId,
  type PlaceId,
  type SimpleNameInput,
  type TreeId,
  type TreeState,
} from '@tawi/domain'
import { familyBuilder, type PersonOptions } from '@tawi/domain/fixtures'
import { createSearchIndex, type SearchOptions } from '../src'

export const TREE: TreeId = asId('tree', '0000000000000000000000000T')
export const OTHER_TREE: TreeId = asId('tree', '0000000000000000000000000V')

export type People = Record<string, SimpleNameInput & PersonOptions>

/** A tree with one person per entry, keyed by a label used in assertions. */
export const treeOf = (people: People, seed = 1) => {
  const builder = familyBuilder('Test family', seed)
  for (const [
    label,
    { given, family, clan, baptismal, nickname, maiden, ...options },
  ] of Object.entries(people)) {
    builder.person(label, { given, family, clan, baptismal, nickname, maiden }, options)
  }
  return builder
}

/** Adds a place chain, innermost first, as the birth place of a person. */
export const bornIn = (state: TreeState, personId: PersonId, chain: string[], seed = 900) => {
  const ids = seededIds(seed)
  const placeIds: PlaceId[] = chain.map(() => ids.next('place'))
  const places = { ...state.places }
  chain.forEach((name, i) => {
    const id = placeIds[i] as PlaceId
    const parent = placeIds[i + 1]
    places[id] = { id, name, altNames: [], ...(parent ? { parentPlaceId: parent } : {}) }
  })
  const person = state.persons[personId]
  if (!person) throw new Error('no such person')
  const events = { ...person.events }
  const birth = Object.entries(events).find(([, e]) => e.type === 'birth')
  const eventId = (birth?.[0] ?? ids.next('event')) as keyof typeof events
  events[eventId] = { ...birth?.[1], type: 'birth', placeId: placeIds[0] as PlaceId }
  return { ...state, places, persons: { ...state.persons, [personId]: { ...person, events } } }
}

/** An index over one tree whose search returns the labels of the hits, best first. */
export const labelled = (state: TreeState, people: Record<string, PersonId>) => {
  const index = createSearchIndex()
  index.setTree(TREE, state)
  const labelOf = new Map(Object.entries(people).map(([label, id]) => [id, label]))
  const search = (query: string, options?: SearchOptions) =>
    index.search(query, options).map((hit) => ({ ...hit, label: labelOf.get(hit.personId) ?? '?' }))
  const labels = (query: string, options?: SearchOptions) =>
    search(query, options).map((hit) => hit.label)
  return { index, search, labels }
}
