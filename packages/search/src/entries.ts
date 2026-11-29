/** Turns the people of one tree into the strings the index holds. */
import {
  birthDate,
  deathDate,
  gregorianOf,
  indexTree,
  toInterval,
  type FuzzyDate,
  type NamePartType,
  type Person,
  type PersonId,
  type PlaceId,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import { nameTerms, nameWords } from './normalise'

/** Space-separated terms for one person. This is all the index stores about them. */
export interface Entry {
  /** Words of every name, except clan names. */
  names: string
  /** Clan names, from name parts and facts.clan. */
  clans: string
  /** Places of the person's life events, with their parent places and other spellings. */
  places: string
  /** Names of parents and partners, for "Kamau wa Njoroge". */
  relatives: string
  /** Birth years as written. */
  years: string
  /** Other years in an approximate birth date, and years of death. */
  nearYears: string
}

export type Transliterate = (text: string) => string

/** Longest approximate date range, in years, that is indexed year by year. */
const MAX_YEAR_SPAN = 60

const NOT_A_RELATIVE_NAME: ReadonlySet<NamePartType> = new Set(['clan', 'particle', 'honorific'])

const LATIN_OR_DIGIT = /[\p{Script=Latin}\p{N}]/u

/** Adds a Latin spelling beside each word in another script, when a transliterator is given. */
export const withTransliterations = (
  words: readonly string[],
  transliterate: Transliterate | undefined,
): string[] => {
  if (!transliterate) return [...words]
  return words.flatMap((word) =>
    LATIN_OR_DIGIT.test(word) ? [word] : [word, ...nameWords(transliterate(word))],
  )
}

const joinUnique = (terms: Iterable<string>): string => [...new Set(terms)].join(' ')

const yearsBetween = (earliest: number, latest: number): number[] => {
  const first = gregorianOf(earliest).y
  const last = Math.min(gregorianOf(latest).y, first + MAX_YEAR_SPAN)
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

/** Gregorian years of the date as written: its start, and its end for "between". */
const statedYears = (date: FuzzyDate): number[] => {
  const written = [date.start, date.kind === 'between' ? date.end : undefined]
  return written.flatMap((start) => {
    if (!start) return []
    if (date.calendar === 'gregorian') return [start.y]
    const day = toInterval({ kind: 'exact', calendar: date.calendar, start })
    return day ? yearsBetween(day.earliest, day.latest) : []
  })
}

const rangeYears = (date: FuzzyDate, aboutWindowYears: number): number[] => {
  if (date.kind === 'before' || date.kind === 'after') return []
  // An exact date has no other years, and statedYears already holds its own.
  if (date.kind === 'exact') return []
  const interval = toInterval(date, { aboutWindowYears })
  return interval ? yearsBetween(interval.earliest, interval.latest) : []
}

export const buildEntries = (
  state: TreeState,
  transliterate?: Transliterate,
): Map<PersonId, Entry> => {
  const tree: TreeIndex = indexTree(state)
  // Names repeat a lot within a family, so each distinct string is folded once per build.
  const cache = new Map<string, string[]>()
  const terms = (parts: readonly string[]): string[] => {
    const key = parts.join('\u0000')
    let found = cache.get(key)
    if (!found) {
      found = withTransliterations(nameTerms(parts), transliterate)
      cache.set(key, found)
    }
    return found
  }

  const nameTermsOf = (person: Person, skip: ReadonlySet<NamePartType>): string[] =>
    Object.values(person.names).flatMap((name) =>
      terms(name.parts.filter((p) => !skip.has(p.type)).map((p) => p.value)),
    )

  const relativeCache = new Map<PersonId, string[]>()
  const asRelative = (id: PersonId): string[] => {
    let found = relativeCache.get(id)
    if (!found) {
      const person = tree.person(id)
      found = person ? nameTermsOf(person, NOT_A_RELATIVE_NAME) : []
      relativeCache.set(id, found)
    }
    return found
  }

  const clanTermsOf = (person: Person): string[] => {
    const clans = Object.values(person.names).flatMap((name) =>
      name.parts.filter((p) => p.type === 'clan').map((p) => p.value),
    )
    const fact = person.facts['clan']
    if (fact !== undefined) clans.push(fact)
    return clans.flatMap((clan) => terms([clan]))
  }

  const placeCache = new Map<PlaceId, string[]>()
  const placeTermsOf = (id: PlaceId): string[] => {
    let found = placeCache.get(id)
    if (found) return found
    found = []
    const seen = new Set<PlaceId>()
    let next: PlaceId | undefined = id
    while (next !== undefined && !seen.has(next)) {
      seen.add(next)
      const place: TreeState['places'][PlaceId] | undefined = state.places[next]
      if (!place) break
      for (const name of [place.name, ...place.altNames.map((a) => a.name)]) {
        found.push(...terms([name]))
      }
      next = place.parentPlaceId
    }
    placeCache.set(id, found)
    return found
  }

  const relativeTermsOf = (id: PersonId): string[] => {
    const relatives = new Set<PersonId>()
    for (const link of tree.linksOfChild(id)) relatives.add(link.parentId)
    for (const union of tree.unionsOf(id)) {
      relatives.add(union.partnerA === id ? union.partnerB : union.partnerA)
    }
    relatives.delete(id)
    return [...relatives].flatMap(asRelative)
  }

  const clanPart: ReadonlySet<NamePartType> = new Set(['clan'])
  const entries = new Map<PersonId, Entry>()
  for (const person of Object.values(state.persons)) {
    if (person.removed || person.isPlaceholder) continue
    const birth = birthDate(person)
    const death = deathDate(person)
    const years = birth ? statedYears(birth) : []
    const nearYears = [
      ...(birth ? rangeYears(birth, state.meta.settings.aboutWindowYears) : []),
      ...(death ? statedYears(death) : []),
    ].filter((year) => !years.includes(year))
    entries.set(person.id, {
      names: joinUnique(nameTermsOf(person, clanPart)),
      clans: joinUnique(clanTermsOf(person)),
      places: joinUnique(
        Object.values(person.events).flatMap((e) => (e.placeId ? placeTermsOf(e.placeId) : [])),
      ),
      relatives: joinUnique(relativeTermsOf(person.id).sort()),
      years: joinUnique(years.map(String)),
      nearYears: joinUnique(nearYears.map(String)),
    })
  }
  return entries
}
