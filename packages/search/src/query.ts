/** Splits what the user typed into words and says how each word may match. */
import { withTransliterations, type Transliterate } from './entries'
import { OPTIONAL_WORDS, joinedForms, nameWords } from './normalise'

const MAX_WORDS = 8

export interface QueryWord {
  text: string
  /** The word itself, plus the joined form after "wa", "o", "abdul" and the like. */
  alternatives: string[]
  /** Optional words raise the rank of people who match them but filter nobody out. */
  optional: boolean
  kind: 'name' | 'year'
}

export const parseQuery = (query: string, transliterate?: Transliterate): QueryWord[] => {
  const words = nameWords(query).slice(0, MAX_WORDS)
  const onlyOptional = words.every((word) => OPTIONAL_WORDS.has(word))
  return words.map((text, i): QueryWord => {
    const decade = /^(\d{3})0s$/.exec(text)?.[1]
    if (decade !== undefined || /^\d+$/.test(text)) {
      return { text, alternatives: [decade ?? text], optional: false, kind: 'year' }
    }
    return {
      text,
      alternatives: withTransliterations([text, ...joinedForms(words, i)], transliterate),
      optional: !onlyOptional && OPTIONAL_WORDS.has(text),
      kind: 'name',
    }
  })
}

/** Typos allowed for a word: none up to 3 letters, 1 up to 5, otherwise 2. */
export const maxTypos = (word: string): number => (word.length <= 3 ? 0 : word.length <= 5 ? 1 : 2)

/** The word with each pair of neighbouring letters swapped. */
export const swappedLetters = (word: string): string[] => {
  const swaps = new Set<string>()
  for (let i = 0; i + 1 < word.length; i++) {
    swaps.add(word.slice(0, i) + word.charAt(i + 1) + word.charAt(i) + word.slice(i + 2))
  }
  swaps.delete(word)
  return [...swaps]
}

/** Edit distance in which swapping two neighbouring letters counts as one typo. */
export const typoDistance = (a: string, b: string): number => {
  let beforeLast: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(
        (row[j - 1] as number) + 1,
        (last[j] as number) + 1,
        (last[j - 1] as number) + cost,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, (beforeLast[j - 2] as number) + 1)
      }
      row.push(best)
    }
    beforeLast = last
    last = row
  }
  return last[b.length] as number
}
