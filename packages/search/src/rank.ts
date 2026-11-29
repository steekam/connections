/** Orders people by how well they match all the words of a query. */
import { FIELD_WEIGHT, type MatchKind, type WordMatch, type WordMatches } from './match'
import type { QueryWord } from './query'

export interface MatchedWord {
  /** The folded query word. */
  word: string
  match: MatchKind
  field: WordMatch['field']
}

const MATCH_OF_TIER: Record<number, MatchKind> = {
  4: 'exact',
  3: 'prefix',
  2: 'phonetic',
  1: 'fuzzy',
}

export interface Score {
  /** Required words matched. */
  count: number
  /** The weakest way any required word matched. */
  match: MatchKind
  /**
   * Compared element by element, higher first: weakest tier, sum of tiers, which fields matched,
   * optional words matched, then match quality within the tiers.
   */
  order: number[]
  matched: () => MatchedWord[]
}

/** The match that counts for each word, or undefined for a word the person does not match. */
const bestMatches = (
  matches: readonly WordMatches[],
  person: number,
): (WordMatch | undefined)[] | undefined => {
  let ownWords = 0
  for (const word of matches) if (word.own.has(person)) ownWords++
  // Parents' and partners' names alone never qualify somebody.
  if (ownWords === 0) return undefined
  return matches.map((word) => {
    const own = word.own.get(person)
    const relative = word.relative.get(person)
    // A relative's name only counts beside another word the person matches themselves.
    if (relative && ownWords > (own ? 1 : 0) && (!own || relative.quality > own.quality)) {
      return relative
    }
    return own
  })
}

export const scorePerson = (
  words: readonly QueryWord[],
  matches: readonly WordMatches[],
  person: number,
): Score | undefined => {
  const best = bestMatches(matches, person)
  if (!best) return undefined
  let count = 0
  let weakest = 4
  let tiers = 0
  let fields = 0
  let optional = 0
  let quality = 0
  for (let i = 0; i < best.length; i++) {
    const match = best[i]
    if (!match) continue
    if ((words[i] as QueryWord).optional) {
      optional++
      continue
    }
    const tier = Math.floor(match.quality)
    count++
    weakest = Math.min(weakest, tier)
    tiers += tier
    fields += FIELD_WEIGHT[match.field]
    quality += match.quality
  }
  if (count === 0) return undefined
  return {
    count,
    match: MATCH_OF_TIER[weakest] as MatchKind,
    order: [weakest, tiers, fields, optional, quality],
    matched: () =>
      best.flatMap((match, i) =>
        match
          ? [{ word: (words[i] as QueryWord).text, match: match.match, field: match.field }]
          : [],
      ),
  }
}

/** Keeps the `limit` best items offered to it, in order. */
export const topList = <T>(limit: number, compare: (a: T, b: T) => number) => {
  const items: T[] = []
  return {
    items,
    offer(item: T): void {
      if (limit <= 0) return
      if (items.length === limit && compare(item, items[limit - 1] as T) >= 0) return
      let low = 0
      let high = items.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (compare(item, items[middle] as T) < 0) high = middle
        else low = middle + 1
      }
      items.splice(low, 0, item)
      if (items.length > limit) items.pop()
    },
  }
}
