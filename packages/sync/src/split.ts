/**
 * Which part of a tree goes into the main document and which into the details document, the one
 * only members with details access can read (brief 29, data-schema 2.2). Restricted: for living
 * people their exact dates, places, private facts, notes and sources; and hidden people entirely.
 *
 * A record that is wholly on one side keeps its identity, and every result is cached per record,
 * so the writer skips unchanged records without comparing them.
 */
import {
  isPresumedLiving,
  type Person,
  type PersonName,
  type TreeCollection,
  type TreeState,
} from '@tawi/domain'
import { isObject, type Plain } from './layout'

export type Parts = Record<TreeCollection, Record<string, object>> & { meta: Plain }

export const emptyParts = (): Parts => ({
  meta: {},
  persons: {},
  unions: {},
  parentLinks: {},
  places: {},
  sources: {},
  notes: {},
  media: {},
  sameAsLinks: {},
  profiles: {},
})

/** Kinship facts everyone who sees the tree may see. Every other fact of a living person is private. */
const PUBLIC_FACTS = ['clan', 'ageSet', 'totem']
/** Photos stay with the name; documents and recordings tend to give away dates and places. */
const PUBLIC_MEDIA_ROLES = ['portrait', 'photo']

type Privacy = 'open' | 'living' | 'hidden'
type Halves = readonly [main: object | undefined, details: object | undefined]

const cache = new WeakMap<object, Map<string, Halves>>()

const cached = (record: object, variant: string, make: () => Halves): Halves => {
  let variants = cache.get(record)
  if (!variants) cache.set(record, (variants = new Map()))
  let halves = variants.get(variant)
  if (!halves) variants.set(variant, (halves = make()))
  return halves
}

const filled = (value: unknown): boolean =>
  value !== undefined &&
  !(Array.isArray(value) && value.length === 0) &&
  !(isObject(value) && Object.keys(value).length === 0)

/** The keys of `record` named in `restricted`, in one half and the rest in the other. */
const cut = (record: object, restricted: readonly string[]): Halves => {
  const main: Plain = {}
  const details: Plain = {}
  for (const [key, value] of Object.entries(record)) {
    if (!restricted.includes(key)) main[key] = value
    else if (filled(value)) details[key] = value
  }
  return [main, Object.keys(details).length > 0 ? details : undefined]
}

const pick = <T>(
  map: Readonly<Record<string, T>>,
  keep: (key: string, value: T) => boolean,
): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([key, value]) => keep(key, value)))

const livingPerson = (person: Person): Halves => {
  const publicFact = (key: string): boolean => PUBLIC_FACTS.includes(key)
  const publicRef = (ref: { role: string }): boolean => PUBLIC_MEDIA_ROLES.includes(ref.role)
  const names: Record<string, PersonName> = {}
  const nameDates: Plain = {}
  for (const [id, name] of Object.entries<PersonName>(person.names)) {
    const { validFrom, validTo, ...rest } = name
    names[id] = rest
    if (validFrom || validTo) {
      nameDates[id] = { ...(validFrom && { validFrom }), ...(validTo && { validTo }) }
    }
  }
  const { gender, extensions, ...rest } = person
  const main = {
    ...rest,
    names,
    facts: pick(person.facts, publicFact),
    mediaRefs: pick(person.mediaRefs, (_, ref) => publicRef(ref)),
    events: {},
    citations: [],
  }
  const details: Plain = {}
  const add = (key: string, value: unknown): void => {
    if (filled(value)) details[key] = value
  }
  add('events', person.events)
  add(
    'facts',
    pick(person.facts, (key) => !publicFact(key)),
  )
  add(
    'mediaRefs',
    pick(person.mediaRefs, (_, ref) => !publicRef(ref)),
  )
  add('citations', person.citations)
  add('gender', gender)
  add('extensions', extensions)
  add('nameDates', nameDates)
  return [main, Object.keys(details).length > 0 ? details : undefined]
}

type Collect = (record: object, into: Set<string>) => void

// Written without intermediate arrays: these run over every record on every change.
const placeIdsOf: Collect = (record, into) => {
  const { placeId, events } = record as { placeId?: string; events?: Record<string, object> }
  if (placeId) into.add(placeId)
  for (const id in events) placeIdsOf(events[id]!, into)
}

const sourceIdsOf: Collect = (record, into) => {
  const { citations, events } = record as {
    citations?: { sourceId: string }[]
    events?: Record<string, object>
  }
  if (citations) for (const citation of citations) into.add(citation.sourceId)
  for (const id in events) sourceIdsOf(events[id]!, into)
}

const mediaIdsOf: Collect = (record, into) => {
  const { mediaRefs, mediaIds, photoMediaId } = record as {
    mediaRefs?: Record<string, { mediaId: string }>
    mediaIds?: string[]
    photoMediaId?: string
  }
  for (const id in mediaRefs) into.add(mediaRefs[id]!.mediaId)
  if (mediaIds) for (const id of mediaIds) into.add(id)
  if (photoMediaId) into.add(photoMediaId)
}

type Split = { main: Parts; details: Parts }

const splits = new WeakMap<TreeState, { day: number; split: Split }>()

/** Cached per state and day, because each change splits the state the one before produced. */
export const splitTree = (state: TreeState, asOf: Date): Split => {
  const day = Math.floor(asOf.getTime() / 86_400_000)
  const known = splits.get(state)
  if (known?.day === day) return known.split
  const split = splitFresh(state, asOf)
  splits.set(state, { day, split })
  return split
}

const splitFresh = (state: TreeState, asOf: Date): Split => {
  const main = emptyParts()
  const details = emptyParts()
  const put = (collection: TreeCollection, id: string, [m, d]: Halves): void => {
    if (m) main[collection][id] = m
    if (d) details[collection][id] = d
  }
  const whole = (record: object, restricted: boolean): Halves =>
    restricted ? [undefined, record] : [record, undefined]

  const privacy = new Map<string, Privacy>()
  for (const person of Object.values<Person>(state.persons)) {
    const level: Privacy = person.hidden
      ? 'hidden'
      : isPresumedLiving(person, asOf, state.meta.settings)
        ? 'living'
        : 'open'
    privacy.set(person.id, level)
    put(
      'persons',
      person.id,
      level === 'living'
        ? cached(person, 'living', () => livingPerson(person))
        : whole(person, level === 'hidden'),
    )
  }
  const worst = (...ids: string[]): Privacy => {
    const levels = ids.map((id) => privacy.get(id) ?? 'open')
    return levels.includes('hidden') ? 'hidden' : levels.includes('living') ? 'living' : 'open'
  }

  const link = (
    collection: 'unions' | 'parentLinks',
    id: string,
    record: object,
    level: Privacy,
    restricted: readonly string[],
  ): void => {
    privacy.set(id, level)
    put(
      collection,
      id,
      level === 'living'
        ? cached(record, 'living', () => cut(record, restricted))
        : whole(record, level === 'hidden'),
    )
  }
  for (const [id, union] of Object.entries(state.unions)) {
    const level = worst(union.partnerA, union.partnerB)
    link('unions', id, union, level, ['start', 'end', 'placeId', 'citations', 'extensions'])
  }
  for (const [id, parent] of Object.entries(state.parentLinks)) {
    const level = worst(parent.childId, parent.parentId)
    link('parentLinks', id, parent, level, ['start', 'end', 'citations', 'extensions'])
  }

  for (const [id, note] of Object.entries(state.notes)) {
    const about = note.about.kind === 'tree' ? 'open' : (privacy.get(note.about.id) ?? 'open')
    put('notes', id, whole(note, about !== 'open'))
  }
  for (const [id, sameAs] of Object.entries(state.sameAsLinks)) {
    put('sameAsLinks', id, whole(sameAs, worst(sameAs.localPersonId) !== 'open'))
  }
  for (const [id, profile] of Object.entries(state.profiles)) main.profiles[id] = profile

  // Places, sources and media follow the records that use them: main if any main record does.
  // One that nothing uses goes to the details side, which hides it from nobody who needs it.
  const usedBy = (parts: Parts, collect: Collect, needed: object): Set<string> => {
    const used = new Set<string>()
    // Most trees have no media or sources yet: do not walk every record to find nothing.
    if (Object.keys(needed).length === 0) return used
    const { persons, unions, parentLinks, sources, profiles } = parts
    for (const collection of [persons, unions, parentLinks, sources, profiles]) {
      for (const id in collection) collect(collection[id]!, used)
    }
    return used
  }
  const follow = (
    collection: 'sources' | 'media' | 'places',
    inMain: Set<string>,
    record: object,
    id: string,
  ): void => put(collection, id, whole(record, !inMain.has(id)))

  const mainSources = usedBy(main, sourceIdsOf, state.sources)
  for (const [id, source] of Object.entries(state.sources)) {
    follow('sources', mainSources, source, id)
  }
  const mainPlaces = usedBy(main, placeIdsOf, state.places)
  for (const id of mainPlaces) {
    const parent = (state.places as Record<string, { parentPlaceId?: string }>)[id]?.parentPlaceId
    if (parent) mainPlaces.add(parent)
  }
  for (const [id, place] of Object.entries(state.places)) follow('places', mainPlaces, place, id)

  const mainMedia = usedBy(main, mediaIdsOf, state.media)
  const hidden = (id: string): boolean => privacy.get(id) === 'hidden'
  for (const [id, asset] of Object.entries(state.media)) {
    if (!mainMedia.has(id)) put('media', id, [undefined, asset])
    else if (!Object.keys(asset.people).some(hidden)) put('media', id, [asset, undefined])
    else {
      put('media', id, [
        {
          ...asset,
          people: pick(asset.people, (person) => !hidden(person)),
        },
        { id: asset.id, people: pick(asset.people, hidden) },
      ])
    }
  }

  const { rootPersonId, ...meta } = state.meta
  if (rootPersonId && hidden(rootPersonId)) {
    main.meta = meta
    details.meta = { rootPersonId }
  } else main.meta = state.meta
  return { main, details }
}
