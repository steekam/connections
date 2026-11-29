import fc from 'fast-check'
import type { Calendar, FuzzyDate, PartialDate } from '../dates'
import { encodeId, type IdKind, type IdKinds, type PersonId } from '../ids'
import type { NamePart, PersonName } from '../names'
import type {
  Citation,
  LifeEvent,
  MediaAsset,
  Note,
  ParentLink,
  Person,
  Place,
  SameAsLink,
  Source,
  TreeState,
  Union,
} from '../records'
import { emptyTree } from '../tree'

/**
 * fast-check arbitraries for property tests in this and later packages. The trees they make
 * have valid shapes (they decode) but may break invariants on purpose: cycles, three birth
 * parents, dangling links. Consumers need fast-check as a dev dependency.
 */

export const arbId = <K extends IdKind>(_kind: K): fc.Arbitrary<IdKinds[K]> =>
  fc.uint8Array({ minLength: 16, maxLength: 16 }).map((bytes) => encodeId(bytes) as IdKinds[K])

const text = fc.string({ minLength: 1, maxLength: 12 })
const instant = fc
  .integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2030, 0, 1) })
  .map((ms) => new Date(ms).toISOString())

export const arbPartialDate: fc.Arbitrary<PartialDate> = fc.oneof(
  fc.record({ y: fc.integer({ min: 1700, max: 2030 }) }),
  fc.record({ y: fc.integer({ min: 1700, max: 2030 }), m: fc.integer({ min: 1, max: 12 }) }),
  fc.record({
    y: fc.integer({ min: 1700, max: 2030 }),
    m: fc.integer({ min: 1, max: 12 }),
    d: fc.integer({ min: 1, max: 28 }),
  }),
)

const calendar: fc.Arbitrary<Calendar> = fc.constantFrom(
  'gregorian',
  'julian',
  'ethiopian',
  'hijri',
)

export const arbFuzzyDate: fc.Arbitrary<FuzzyDate> = fc.oneof(
  fc
    .record({
      kind: fc.constantFrom('exact', 'about', 'before', 'after', 'estimated'),
      start: arbPartialDate,
      calendar,
      text: fc.option(text, { nil: undefined }),
    })
    .map(({ text: t, ...rest }) => (t === undefined ? rest : { ...rest, text: t })),
  fc
    .tuple(fc.integer({ min: 1700, max: 2000 }), fc.integer({ min: 0, max: 30 }), calendar)
    .map(([y, span, cal]): FuzzyDate => ({
      kind: 'between',
      start: { y },
      end: { y: y + span },
      calendar: cal,
    })),
  fc.constant<FuzzyDate>({
    kind: 'unknown',
    calendar: 'gregorian',
    text: 'the year of the locusts',
  }),
)

const namePart: fc.Arbitrary<NamePart> = fc.record({
  type: fc.constantFrom('given', 'family', 'clan', 'baptismal', 'nickname', 'maiden', 'patronymic'),
  value: text,
})

export const arbPersonName: fc.Arbitrary<PersonName> = fc.record(
  {
    parts: fc.array(namePart, { minLength: 1, maxLength: 4 }),
    kind: fc.constantFrom('birth', 'married', 'baptismal', 'nickname', 'clan'),
    lang: fc.constantFrom('sw', 'ki', 'luo', 'en'),
  },
  { requiredKeys: ['parts', 'kind'] },
)

const citation: fc.Arbitrary<Citation> = fc.record(
  {
    sourceId: arbId('source'),
    detail: text,
    quality: fc.constantFrom('primary', 'secondary', 'hearsay'),
  },
  { requiredKeys: ['sourceId', 'quality'] },
)

const lifeEvent: fc.Arbitrary<LifeEvent> = fc.record(
  {
    type: fc.constantFrom('birth', 'death', 'baptism', 'residence', 'initiation'),
    date: arbFuzzyDate,
    description: text,
    citations: fc.array(citation, { maxLength: 2 }),
  },
  { requiredKeys: ['type'] },
)

const entries = <K extends string, V>(key: fc.Arbitrary<K>, value: fc.Arbitrary<V>, max: number) =>
  fc
    .uniqueArray(fc.tuple(key, value), { maxLength: max, selector: ([k]) => k })
    .map((pairs): Record<K, V> => Object.fromEntries(pairs) as Record<K, V>)

export const arbPerson: fc.Arbitrary<Person> = fc
  .record({
    id: arbId('person'),
    names: fc.uniqueArray(fc.tuple(arbId('name'), arbPersonName), {
      maxLength: 3,
      selector: ([k]) => k,
    }),
    sex: fc.constantFrom('female', 'male', 'intersex', 'unknown'),
    gender: fc.option(text, { nil: undefined }),
    lifeStatus: fc.constantFrom('living', 'deceased', 'unknown'),
    events: entries(arbId('event'), lifeEvent, 3),
    facts: fc.option(fc.record({ clan: text }), { nil: undefined }),
    citations: fc.array(citation, { maxLength: 2 }),
    isPlaceholder: fc.boolean(),
    createdBy: arbId('account'),
    createdAt: instant,
    removed: fc.option(fc.record({ by: arbId('account'), at: instant }), { nil: undefined }),
    extensions: fc.option(fc.record({ _RANK: text }), { nil: undefined }),
  })
  .map(({ names, gender, facts, removed, extensions, ...rest }): Person => {
    const first = names[0]
    return {
      ...rest,
      names: Object.fromEntries(names) as Person['names'],
      ...(first ? { primaryNameId: first[0] } : {}),
      ...(gender === undefined ? {} : { gender }),
      facts: facts ?? {},
      mediaRefs: {},
      ...(removed ? { removed } : {}),
      ...(extensions ? { extensions } : {}),
    }
  })

const pickFrom = (ids: readonly PersonId[]) => fc.constantFrom(...ids)

const unionFor = (ids: readonly PersonId[]): fc.Arbitrary<Union> =>
  fc
    .record({
      id: arbId('union'),
      partnerA: pickFrom(ids),
      partnerB: pickFrom(ids),
      kind: fc.constantFrom('marriage-customary', 'marriage-civil', 'cohabitation', 'unknown'),
      status: fc.constantFrom('ongoing', 'widowed', 'divorced', 'separated', 'unknown'),
      start: fc.option(arbFuzzyDate, { nil: undefined }),
      rankForA: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
      citations: fc.array(citation, { maxLength: 1 }),
    })
    .map(({ start, rankForA, ...rest }) => ({
      ...rest,
      ...(start ? { start } : {}),
      ...(rankForA === undefined ? {} : { rankForA }),
    }))

const linkFor = (ids: readonly PersonId[]): fc.Arbitrary<ParentLink> =>
  fc.record({
    id: arbId('parentLink'),
    childId: pickFrom(ids),
    parentId: pickFrom(ids),
    type: fc.constantFrom('biological', 'adopted', 'step', 'foster', 'guardian', 'unknown'),
    confidence: fc.constantFrom('confirmed', 'probable', 'possible'),
    citations: fc.constant([]),
  })

const place: fc.Arbitrary<Place> = fc.record(
  {
    id: arbId('place'),
    name: text,
    kind: fc.constantFrom('country', 'county', 'village'),
    altNames: fc.array(fc.record({ name: text }), { maxLength: 2 }),
    geo: fc.record({
      lat: fc.double({ min: -90, max: 90, noNaN: true }),
      lon: fc.double({ min: -180, max: 180, noNaN: true }),
      precisionKm: fc.integer({ min: 1, max: 100 }),
    }),
  },
  { requiredKeys: ['id', 'name', 'altNames'] },
)

const source: fc.Arbitrary<Source> = fc.record({
  id: arbId('source'),
  title: text,
  kind: fc.constantFrom('oral', 'document', 'certificate'),
  mediaIds: fc.array(arbId('media'), { maxLength: 2 }),
})

const bytes = fc.uint8Array({ minLength: 32, maxLength: 32 })

const mediaFor = (ids: readonly PersonId[]): fc.Arbitrary<MediaAsset> =>
  fc.record({
    id: arbId('media'),
    blobId: text,
    blobKey: bytes,
    blobHash: bytes,
    mime: fc.constantFrom('image/jpeg', 'image/png', 'audio/ogg'),
    byteLength: fc.integer({ min: 1, max: 10_000_000 }),
    people: entries(pickFrom(ids), fc.constant({}), 2),
  })

const noteFor = (ids: readonly PersonId[]): fc.Arbitrary<Note> =>
  fc.record({
    id: arbId('note'),
    about: pickFrom(ids).map((id) => ({ kind: 'person' as const, id })),
    author: arbId('account'),
    createdAt: instant,
    body: fc
      .array(
        fc.string({ maxLength: 20 }).filter((s) => !s.includes('\n')),
        { minLength: 1, maxLength: 3 },
      )
      .map((lines) => lines.join('\n')),
  })

const sameAsFor = (ids: readonly PersonId[]): fc.Arbitrary<SameAsLink> =>
  fc.record({
    id: arbId('sameAs'),
    localPersonId: pickFrom(ids),
    remote: bytes,
    remoteSummary: fc.record({ name: text, parents: fc.array(text, { maxLength: 2 }) }),
    proposedBy: arbId('account'),
    approvedBy: arbId('account'),
    approvedAt: instant,
  })

const keyed = <T extends { id: string }>(items: readonly T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]))

/** A random tree with 1–12 people and random unions, links and other records between them. */
export const arbTreeState: fc.Arbitrary<TreeState> = fc
  .uniqueArray(arbPerson, { minLength: 1, maxLength: 12, selector: (p) => p.id })
  .chain((people) => {
    const ids = people.map((p) => p.id)
    return fc
      .record({
        title: text,
        unions: fc.uniqueArray(unionFor(ids), { maxLength: 8, selector: (u) => u.id }),
        links: fc.uniqueArray(linkFor(ids), { maxLength: 16, selector: (l) => l.id }),
        places: fc.uniqueArray(place, { maxLength: 3, selector: (p) => p.id }),
        sources: fc.uniqueArray(source, { maxLength: 2, selector: (s) => s.id }),
        media: fc.uniqueArray(mediaFor(ids), { maxLength: 2, selector: (m) => m.id }),
        notes: fc.uniqueArray(noteFor(ids), { maxLength: 2, selector: (n) => n.id }),
        sameAs: fc.uniqueArray(sameAsFor(ids), { maxLength: 2, selector: (s) => s.id }),
        profiles: entries(arbId('account'), fc.record({ displayName: text }), 2),
      })
      .map((r): TreeState => ({
        ...emptyTree(r.title),
        persons: keyed(people),
        unions: keyed(r.unions),
        parentLinks: keyed(r.links),
        places: keyed(r.places),
        sources: keyed(r.sources),
        media: keyed(r.media),
        notes: keyed(r.notes),
        sameAsLinks: keyed(r.sameAs),
        profiles: r.profiles,
      }))
  })

/** One step of a random edit script over a pool of people, addressed by index. */
export type EditStep =
  | { op: 'link'; child: number; parent: number; type: ParentLink['type'] }
  | { op: 'union'; a: number; b: number }
  | { op: 'unlink'; nth: number }
  | { op: 'retype'; nth: number; type: ParentLink['type'] }

export const arbEditScript = (people: number): fc.Arbitrary<EditStep[]> => {
  const who = fc.integer({ min: 0, max: people - 1 })
  const type = fc.constantFrom<ParentLink['type']>(
    'biological',
    'adopted',
    'unknown',
    'step',
    'foster',
  )
  return fc.array(
    fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({ op: fc.constant('link' as const), child: who, parent: who, type }),
      },
      { weight: 2, arbitrary: fc.record({ op: fc.constant('union' as const), a: who, b: who }) },
      { weight: 1, arbitrary: fc.record({ op: fc.constant('unlink' as const), nth: fc.nat() }) },
      {
        weight: 1,
        arbitrary: fc.record({ op: fc.constant('retype' as const), nth: fc.nat(), type }),
      },
    ),
    { maxLength: 60 },
  )
}
