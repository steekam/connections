/** Finds, for one query word, how well each person matches it. */
import { keyKindOf, matchKeys, variantStem, variantTerm, type KeyKind } from './keys'
import type { Field, People, Postings } from './postings'
import { maxTypos, swappedLetters, typoDistance, type QueryWord } from './query'

export type MatchKind = 'exact' | 'prefix' | 'phonetic' | 'fuzzy'
export type MatchField = 'name' | 'clan' | 'place' | 'year' | 'relative'

export interface WordMatch {
  match: MatchKind
  field: MatchField
  /** The integer part is the tier (exact 4 … fuzzy 1); the fraction orders within a tier. */
  quality: number
}

/** For one word: each person's best match on their own details, and on a relative's name. */
export interface WordMatches {
  own: Map<number, WordMatch>
  relative: Map<number, WordMatch>
}

const TEXT_FIELDS: readonly Field[] = ['names', 'clans', 'places', 'relatives']
const OWN_TEXT_FIELDS: readonly Field[] = ['names', 'clans', 'places']
const KEY_FIELDS: readonly Field[] = ['nameKeys', 'clanKeys', 'placeKeys', 'relativeKeys']

const FIELD_OF: Record<Field, MatchField> = {
  names: 'name',
  nameKeys: 'name',
  clans: 'clan',
  clanKeys: 'clan',
  places: 'place',
  placeKeys: 'place',
  relatives: 'relative',
  relativeKeys: 'relative',
  years: 'year',
  nearYears: 'year',
}

export const FIELD_WEIGHT: Record<MatchField, number> = {
  name: 1,
  clan: 0.8,
  place: 0.6,
  year: 0.6,
  relative: 0.4,
}

const KEY_QUALITY: Record<KeyKind, number> = {
  variant: 2.9,
  alias: 2.8,
  consonant: 2.4,
  metaphone: 2.2,
}
const VARIANT_PREFIX_QUALITY = 2.6
const SWAP_QUALITY = 1.5
/** A year inside "about 1940", or a year of death. */
const NEAR_YEAR_QUALITY = 1.9

const stronger = (a: WordMatch, b: WordMatch | undefined): boolean =>
  !b ||
  a.quality > b.quality ||
  (a.quality === b.quality && FIELD_WEIGHT[a.field] > FIELD_WEIGHT[b.field])

export const matchWord = (postings: Postings, word: QueryWord): WordMatches => {
  const found: WordMatches = { own: new Map(), relative: new Map() }

  const offer = (people: People, field: Field, match: MatchKind, quality: number): void => {
    const graded: WordMatch = { match, field: FIELD_OF[field], quality }
    const slot = graded.field === 'relative' ? found.relative : found.own
    for (const person of people) if (stronger(graded, slot.get(person))) slot.set(person, graded)
  }

  const offerExact = (field: Field, term: string, match: MatchKind, quality: number): void => {
    const people = postings.exact(field, term)
    if (people) offer(people, field, match, quality)
  }

  if (word.kind === 'year') {
    for (const year of word.alternatives) {
      if (year.length < 4) {
        for (const [term, people] of postings.prefix('years', year)) {
          if (term === year) offer(people, 'years', 'exact', 4)
          else offer(people, 'years', 'prefix', 3)
        }
        for (const [, people] of postings.prefix('nearYears', year)) {
          offer(people, 'nearYears', 'fuzzy', NEAR_YEAR_QUALITY)
        }
      } else {
        offerExact('years', year, 'exact', 4)
        offerExact('nearYears', year, 'fuzzy', NEAR_YEAR_QUALITY)
      }
    }
    return found
  }

  for (const text of word.alternatives) {
    const typos = maxTypos(text)
    for (const field of TEXT_FIELDS) {
      offerExact(field, text, 'exact', 4)
      // "wa" or "mzee" as the start of a name would favour every Wanjiru, so only whole words count.
      if (word.optional) continue
      for (const [term, people] of postings.prefix(field, text)) {
        if (term !== text) offer(people, field, 'prefix', 3)
      }
      // A mistyped name of a parent or partner would be too weak a hint.
      if (typos === 0 || field === 'relatives') continue
      for (const [term, [people]] of postings.fuzzy(field, text, typos)) {
        if (term.startsWith(text)) continue
        offer(people, field, 'fuzzy', 2 - Math.min(typoDistance(text, term), 2) / 2)
      }
    }
    if (word.optional) continue

    // Edit distance counts a swap of two letters as two typos, too many for a short word.
    if (typos < 2 && text.length >= 3) {
      for (const swapped of swappedLetters(text)) {
        for (const field of OWN_TEXT_FIELDS) offerExact(field, swapped, 'fuzzy', SWAP_QUALITY)
      }
    }

    const keys = matchKeys(text)
    for (const key of keys) {
      for (const field of KEY_FIELDS) {
        offerExact(field, key, 'phonetic', KEY_QUALITY[keyKindOf(key)])
      }
    }
    const stem = variantStem(text)
    if (keys.length > 0 && stem.length >= 3) {
      for (const field of KEY_FIELDS) {
        for (const [, people] of postings.prefix(field, variantTerm(stem))) {
          offer(people, field, 'phonetic', VARIANT_PREFIX_QUALITY)
        }
      }
    }
  }
  return found
}
