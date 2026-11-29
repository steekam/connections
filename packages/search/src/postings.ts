/**
 * Which people hold which term, per field. The terms sit in MiniSearch's radix tree, which does
 * the prefix and fuzzy look-ups. MiniSearch's own `search()` is not used: it scores and allocates
 * a result for every matching person, ten times too slow for 50,000 people, and its relevance
 * score plays no part in the ranking here.
 */
import SearchableMap from 'minisearch/SearchableMap'

export const FIELDS = [
  'names',
  'clans',
  'places',
  'relatives',
  'nameKeys',
  'clanKeys',
  'placeKeys',
  'relativeKeys',
  'years',
  'nearYears',
] as const

export type Field = (typeof FIELDS)[number]

/** A person's terms in every field, space-separated. */
export type Terms = Record<Field, string>

export type People = ReadonlySet<number>

export const split = (terms: string): string[] => (terms === '' ? [] : terms.split(' '))

export const createPostings = () => {
  const maps = new Map(FIELDS.map((field) => [field, new SearchableMap<Set<number>>()]))
  const mapOf = (field: Field) => maps.get(field) as SearchableMap<Set<number>>

  return {
    add(person: number, terms: Terms): void {
      for (const field of FIELDS) {
        const map = mapOf(field)
        for (const term of split(terms[field])) {
          const people = map.get(term)
          if (people) people.add(person)
          else map.set(term, new Set([person]))
        }
      }
    },
    /** Takes the same terms that were added, and forgets any term nobody holds any more. */
    remove(person: number, terms: Terms): void {
      for (const field of FIELDS) {
        const map = mapOf(field)
        for (const term of split(terms[field])) {
          const people = map.get(term)
          if (!people) continue
          people.delete(person)
          if (people.size === 0) map.delete(term)
        }
      }
    },
    exact: (field: Field, term: string): People | undefined => mapOf(field).get(term),
    prefix: (field: Field, prefix: string): Iterable<[string, People]> =>
      mapOf(field).atPrefix(prefix),
    /** Terms within `typos` insertions, deletions and substitutions. */
    fuzzy: (field: Field, term: string, typos: number): Iterable<[string, [People, number]]> =>
      mapOf(field).fuzzyGet(term, typos),
    get termCount(): number {
      let count = 0
      for (const map of maps.values()) count += map.size
      return count
    },
  }
}

export type Postings = ReturnType<typeof createPostings>
