import { aboutDate, exactDate, type FuzzyDate } from '../dates'
import {
  seededIds,
  type EventId,
  type NameId,
  type PersonId,
  type PlaceId,
  type UnionId,
} from '../ids'
import type { PersonName } from '../names'
import type { LifeEvent, ParentLink, Person, Place, Sex, TreeState, Union } from '../records'
import { emptyTree } from '../tree'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT, type Fixture } from './builder'

export interface SyntheticOptions {
  /** Number of people to create (exactly). Default 5,000. */
  persons?: number
  seed?: number
  /** Share of husbands with two or three wives. Default 0.08. */
  polygamyRate?: number
}

const GIVEN_F = [
  'Wanjiru',
  'Akinyi',
  'Njeri',
  'Wambui',
  'Atieno',
  'Chebet',
  'Nafula',
  'Achieng',
  'Muthoni',
  'Zawadi',
  'Neema',
  'Halima',
  'Grace',
  'Mary',
  'Nyokabi',
  'Wairimu',
]
const GIVEN_M = [
  'Kamau',
  'Ochieng',
  'Otieno',
  'Mwangi',
  'Kipchoge',
  'Wekesa',
  'Baraka',
  'Juma',
  'Odhiambo',
  'Kariuki',
  'Gitau',
  'Omondi',
  'Peter',
  'John',
  'Njoroge',
  'Barasa',
]
const FAMILY = [
  'Kamau',
  'Ochieng',
  'Mwangi',
  'Kiprotich',
  'Wekesa',
  'Otieno',
  'Njoroge',
  'Mutua',
  'Odhiambo',
  'Barasa',
  'Kariuki',
  'Chege',
]
const CLANS = ['Anjiru', 'Ambui', 'Kakello', 'Talai', 'Kaplelach', 'Abasuba']
const PLACES = [
  'Nyeri',
  'Kisumu',
  'Kakamega',
  'Eldoret',
  'Nairobi',
  "Murang'a",
  'Homa Bay',
  'Kericho',
]

/**
 * A deterministic synthetic tree for performance tests: generations of families with ranked
 * polygamous unions, approximate dates for older people, two names each, a birth place, and a
 * few adoptions and placeholder fathers. Every record passes the hard rules and the merge checks.
 */
export const syntheticTree = (options: SyntheticOptions = {}): Fixture => {
  const total = options.persons ?? 5000
  const polygamyRate = options.polygamyRate ?? 0.08
  const ids = seededIds(options.seed ?? 7)
  const rnd = ids.random
  const pick = <T>(list: readonly T[]): T => {
    const value = list[Math.floor(rnd() * list.length)]
    if (value === undefined) throw new Error('empty list')
    return value
  }
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))

  const places: Record<PlaceId, Place> = {}
  const kenya = ids.next('place')
  places[kenya] = { id: kenya, name: 'Kenya', kind: 'country', altNames: [] }
  const placeIds = PLACES.map((name) => {
    const id = ids.next('place')
    places[id] = { id, name, kind: 'county', parentPlaceId: kenya, altNames: [] }
    return id
  })

  const persons: Record<PersonId, Person> = {}
  const unions: Record<UnionId, Union> = {}
  const parentLinks: Record<string, ParentLink> = {}
  const born = new Map<PersonId, number>()
  let count = 0

  const birthOf = (year: number): FuzzyDate => (year < 1950 ? aboutDate(year) : exactDate(year))

  const makePerson = (
    sex: Sex,
    year: number,
    family: string,
    placeholder = false,
  ): PersonId | undefined => {
    if (count >= total) return undefined
    count++
    const id = ids.next('person')
    born.set(id, year)
    if (placeholder) {
      persons[id] = {
        id,
        names: {},
        sex,
        lifeStatus: 'unknown',
        events: {},
        facts: {},
        mediaRefs: {},
        citations: [],
        isPlaceholder: true,
        createdBy: FIXTURE_ACCOUNT,
        createdAt: FIXTURE_INSTANT,
      }
      return id
    }
    const given = sex === 'female' ? pick(GIVEN_F) : pick(GIVEN_M)
    const birthName: PersonName = {
      kind: 'birth',
      parts: [
        { type: 'given', value: given },
        { type: 'family', value: family },
      ],
    }
    const second: PersonName =
      rnd() < 0.5
        ? {
            kind: 'baptismal',
            parts: [
              {
                type: 'baptismal',
                value: pick(['Mary', 'John', 'Peter', 'Grace', 'Joseph', 'Ruth']),
              },
            ],
          }
        : { kind: 'nickname', parts: [{ type: 'nickname', value: `${given.slice(0, 3)}o` }] }
    const nameId = ids.next('name')
    const names: Record<NameId, PersonName> = { [nameId]: birthName, [ids.next('name')]: second }
    const events: Record<EventId, LifeEvent> = {
      [ids.next('event')]: { type: 'birth', date: birthOf(year), placeId: pick(placeIds) },
    }
    const deathYear = year + int(45, 95)
    const dead = deathYear < 2026 && year < 1990
    if (dead)
      events[ids.next('event')] = { type: 'death', date: exactDate(Math.max(deathYear, year + 6)) }
    persons[id] = {
      id,
      names,
      primaryNameId: nameId,
      sex,
      lifeStatus: dead ? 'deceased' : year > 1945 ? 'living' : 'unknown',
      events,
      facts: { clan: pick(CLANS) },
      mediaRefs: {},
      citations: [],
      isPlaceholder: false,
      createdBy: FIXTURE_ACCOUNT,
      createdAt: FIXTURE_INSTANT,
    }
    return id
  }

  const link = (
    childId: PersonId,
    parentId: PersonId,
    type: ParentLink['type'],
    unionId?: UnionId,
  ) => {
    const id = ids.next('parentLink')
    parentLinks[id] = {
      id,
      childId,
      parentId,
      type,
      confidence: 'confirmed',
      citations: [],
      ...(unionId ? { unionId } : {}),
    }
  }

  const familyOf = (id: PersonId): string => {
    const person = persons[id]
    const name = person?.primaryNameId ? person.names[person.primaryNameId] : undefined
    return name?.parts.find((p) => p.type === 'family')?.value ?? pick(FAMILY)
  }

  let generation: PersonId[] = []
  while (count < total && generation.length < 4) {
    const id = makePerson(
      generation.length % 2 === 0 ? 'male' : 'female',
      int(1840, 1860),
      pick(FAMILY),
    )
    if (id) generation.push(id)
  }
  const root = generation[0]

  while (count < total && generation.length > 0) {
    const next: PersonId[] = []
    for (const person of generation) {
      if (count >= total) break
      const self = persons[person]
      const year = born.get(person) ?? 1900
      if (!self || self.isPlaceholder) continue
      const wives = self.sex === 'male' && rnd() < polygamyRate ? int(2, 3) : 1
      for (let rank = 1; rank <= wives && count < total; rank++) {
        const partner = makePerson(
          self.sex === 'male' ? 'female' : 'male',
          year + int(-6, 4),
          pick(FAMILY),
        )
        if (!partner) break
        const unionId = ids.next('union')
        const [a, b] = self.sex === 'male' ? [person, partner] : [partner, person]
        unions[unionId] = {
          id: unionId,
          partnerA: a,
          partnerB: b,
          kind: pick(['marriage-customary', 'marriage-civil', 'marriage-religious'] as const),
          status: 'ongoing',
          citations: [],
          ...(wives > 1 ? { rankForA: rank } : {}),
        }
        const youngest = Math.max(year, born.get(partner) ?? year)
        const kids = int(1, 6)
        const placeholderFather = rnd() < 0.01
        let sharedFather: PersonId | undefined
        for (let k = 0; k < kids && count < total; k++) {
          const childYear = Math.min(youngest + 20 + k * 2 + int(0, 2), 2024)
          if (childYear - youngest < 18) break
          const sex: Sex = rnd() < 0.5 ? 'female' : 'male'
          const child = makePerson(sex, childYear, familyOf(a))
          if (!child) break
          next.push(child)
          if (placeholderFather) {
            sharedFather ??= makePerson('male', youngest, '', true)
            link(child, b, 'biological')
            if (sharedFather) link(child, sharedFather, 'biological')
          } else if (rnd() < 0.02) {
            link(child, a, 'adopted', unionId)
            link(child, b, 'adopted', unionId)
          } else {
            link(child, a, 'biological', unionId)
            link(child, b, 'biological', unionId)
          }
        }
      }
    }
    generation = next
  }

  const state: TreeState = {
    ...emptyTree('Synthetic family'),
    persons,
    unions,
    parentLinks,
    places,
  }
  return { state, people: root ? { root } : {}, unions: {} }
}
