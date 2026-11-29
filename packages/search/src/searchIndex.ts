import type { PersonId, TreeId, TreeState } from '@tawi/domain'
import { buildEntries, type Entry, type Transliterate } from './entries'
import { matchKeys } from './keys'
import { matchWord, type MatchKind } from './match'
import { createPostings, split, type Terms } from './postings'
import { parseQuery } from './query'
import { scorePerson, topList, type MatchedWord, type Score } from './rank'

/** Bump when folding, keys, alias clusters or entry contents change: stored indexes are rebuilt. */
export const INDEX_VERSION = 1

export const DEFAULT_LIMIT = 20

export interface SearchIndexOptions {
  /**
   * Gives a Latin spelling for words in other scripts (Ethiopic, Arabic, Han …). Pass the same
   * function when loading a stored index.
   */
  transliterate?: Transliterate
}

export interface PersonKey {
  treeId: TreeId
  personId: PersonId
}

export interface SearchHit extends PersonKey {
  /** The weakest way any required word matched. */
  match: MatchKind
  /** True when nobody matched every word, so this person matches only some of them. */
  partial: boolean
  matched: MatchedWord[]
}

export interface SearchOptions {
  /** Most hits to return. Default 20. */
  limit?: number
  /** Search only these trees. */
  treeIds?: readonly TreeId[]
  /**
   * Orders people whose names match equally well; higher comes first. The app can pass closeness
   * to the user for living relatives.
   */
  boost?: (person: PersonKey) => number
}

export interface TreeChanges {
  added: number
  updated: number
  removed: number
}

type StoredEntry = readonly [
  personId: string,
  names: string,
  clans: string,
  places: string,
  relatives: string,
  years: string,
  nearYears: string,
]

/** Plain JSON. It holds names, years and places, so encrypt it before storing it. */
export interface SerialisedSearchIndex {
  format: 'tawi-search'
  version: number
  trees: (readonly [treeId: string, people: StoredEntry[]])[]
}

export interface SearchIndex {
  /**
   * Adds a tree or brings it up to date. Pass the whole current state after every change; only
   * people whose indexed details changed are re-indexed.
   */
  setTree: (treeId: TreeId, state: TreeState) => TreeChanges
  removeTree: (treeId: TreeId) => void
  search: (query: string, options?: SearchOptions) => SearchHit[]
  treeIds: () => TreeId[]
  /** Number of people indexed, over all trees. */
  readonly size: number
  /** Number of distinct terms and keys held. */
  readonly termCount: number
  toJSON: () => SerialisedSearchIndex
}

const ENTRY_FIELDS = ['names', 'clans', 'places', 'relatives', 'years', 'nearYears'] as const

const sameEntry = (a: Entry, b: Entry): boolean =>
  ENTRY_FIELDS.every((field) => a[field] === b[field])

interface Person extends PersonKey {
  entry: Entry
  /** The id used by the postings; small numbers that are reused after removals. */
  number: number
}

interface Ranked {
  person: Person
  score: Score
  boost: number
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Better matches first; equal matches by boost, then alphabetically, so the order is stable. */
const byRank = (a: Ranked, b: Ranked): number => {
  for (let i = 0; i < a.score.order.length; i++) {
    const difference = (b.score.order[i] as number) - (a.score.order[i] as number)
    if (difference !== 0) return difference
  }
  return (
    b.boost - a.boost ||
    compareText(a.person.entry.names, b.person.entry.names) ||
    compareText(a.person.treeId, b.person.treeId) ||
    compareText(a.person.personId, b.person.personId)
  )
}

const emptyIndex = (options: SearchIndexOptions) => {
  const postings = createPostings()
  const trees = new Map<TreeId, Map<PersonId, Person>>()
  const people: (Person | undefined)[] = []
  const freeNumbers: number[] = []
  const keyCache = new Map<string, string[]>()
  let size = 0

  const keysOf = (terms: string): string =>
    split(terms)
      .flatMap((word) => {
        let keys = keyCache.get(word)
        if (!keys) keyCache.set(word, (keys = matchKeys(word)))
        return keys
      })
      .join(' ')

  // Must be deterministic: removing a person takes out the same terms that were added.
  const termsOf = (entry: Entry): Terms => ({
    ...entry,
    nameKeys: keysOf(entry.names),
    clanKeys: keysOf(entry.clans),
    placeKeys: keysOf(entry.places),
    relativeKeys: keysOf(entry.relatives),
  })

  const replaceTree = (treeId: TreeId, next: Map<PersonId, Entry>): TreeChanges => {
    const changes = { added: 0, updated: 0, removed: 0 }
    const current = trees.get(treeId) ?? new Map<PersonId, Person>()
    for (const [personId, person] of current) {
      if (next.has(personId)) continue
      postings.remove(person.number, termsOf(person.entry))
      people[person.number] = undefined
      freeNumbers.push(person.number)
      current.delete(personId)
      size--
      changes.removed++
    }
    for (const [personId, entry] of next) {
      let person = current.get(personId)
      if (person) {
        if (sameEntry(person.entry, entry)) continue
        postings.remove(person.number, termsOf(person.entry))
        person.entry = entry
        changes.updated++
      } else {
        person = { treeId, personId, entry, number: freeNumbers.pop() ?? people.length }
        people[person.number] = person
        current.set(personId, person)
        size++
        changes.added++
      }
      postings.add(person.number, termsOf(entry))
    }
    trees.set(treeId, current)
    return changes
  }

  const search = (query: string, searchOptions: SearchOptions = {}): SearchHit[] => {
    const words = parseQuery(query, options.transliterate)
    if (words.length === 0) return []
    const matches = words.map((word) => matchWord(postings, word))
    const required = words.filter((word) => !word.optional).length
    const wanted = searchOptions.treeIds ? new Set(searchOptions.treeIds) : undefined
    const limit = searchOptions.limit ?? DEFAULT_LIMIT

    const candidates = new Set<number>()
    words.forEach((word, i) => {
      if (word.optional) return
      const { own, relative } = matches[i] as ReturnType<typeof matchWord>
      for (const number of own.keys()) candidates.add(number)
      for (const number of relative.keys()) candidates.add(number)
    })

    // Only people who match the most words anyone matches are returned.
    let mostMatched = 0
    let top = topList(limit, byRank)
    for (const number of candidates) {
      const person = people[number] as Person
      if (wanted && !wanted.has(person.treeId)) continue
      const score = scorePerson(words, matches, number)
      if (!score || score.count < mostMatched) continue
      if (score.count > mostMatched) {
        mostMatched = score.count
        top = topList(limit, byRank)
      }
      const boost = searchOptions.boost?.({ treeId: person.treeId, personId: person.personId }) ?? 0
      top.offer({ person, score, boost })
    }

    return top.items.map(({ person, score }) => ({
      treeId: person.treeId,
      personId: person.personId,
      match: score.match,
      partial: score.count < required,
      matched: score.matched(),
    }))
  }

  const api: SearchIndex = {
    setTree: (treeId, state) => replaceTree(treeId, buildEntries(state, options.transliterate)),
    removeTree: (treeId) => {
      replaceTree(treeId, new Map())
      trees.delete(treeId)
      keyCache.clear()
    },
    search,
    treeIds: () => [...trees.keys()],
    get size() {
      return size
    },
    get termCount() {
      return postings.termCount
    },
    toJSON: () => ({
      format: 'tawi-search',
      version: INDEX_VERSION,
      trees: [...trees]
        .sort(([a], [b]) => compareText(a, b))
        .map(([treeId, members]) => [
          treeId,
          [...members]
            .sort(([a], [b]) => compareText(a, b))
            .map(([personId, { entry: e }]): StoredEntry => [
              personId,
              e.names,
              e.clans,
              e.places,
              e.relatives,
              e.years,
              e.nearYears,
            ]),
        ]),
    }),
  }
  return { api, replaceTree }
}

export const createSearchIndex = (options: SearchIndexOptions = {}): SearchIndex =>
  emptyIndex(options).api

const isSerialised = (data: unknown): data is SerialisedSearchIndex =>
  typeof data === 'object' &&
  data !== null &&
  'format' in data &&
  data.format === 'tawi-search' &&
  'version' in data &&
  data.version === INDEX_VERSION

/**
 * Restores an index from toJSON() output, as an object or a JSON string. Returns undefined for
 * data from another version of this package; build a new index from the trees instead. Call
 * setTree for every tree afterwards to pick up changes made since the index was saved.
 */
export const loadSearchIndex = (
  data: unknown,
  options: SearchIndexOptions = {},
): SearchIndex | undefined => {
  const parsed: unknown = typeof data === 'string' ? JSON.parse(data) : data
  if (!isSerialised(parsed)) return undefined
  const { api, replaceTree } = emptyIndex(options)
  for (const [treeId, stored] of parsed.trees) {
    const entries = new Map(
      stored.map(([personId, names, clans, places, relatives, years, nearYears]) => [
        personId as PersonId,
        { names, clans, places, relatives, years, nearYears },
      ]),
    )
    replaceTree(treeId as TreeId, entries)
  }
  return api
}
