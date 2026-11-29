/**
 * Match keys. Every rule is documented, with examples, in ../README.md; test/rules.test.ts
 * checks each example. Changing a rule or a cluster means bumping INDEX_VERSION.
 */
import { doubleMetaphone } from 'double-metaphone'
import { aliasIds } from './aliases'

type Rule = readonly [RegExp, string]

const SPELLING_RULES: readonly Rule[] = [
  [/dj/g, 'j'],
  [/ou/g, 'u'],
  [/ck/g, 'k'],
  [/q/g, 'k'],
  [/x/g, 'ks'],
  [/tch|tsh|sch|ch|sh|c/g, 's'],
  [/ph/g, 'f'],
  [/([bdgkt])h/g, '$1'],
  [/w/g, 'u'],
  [/y/g, 'i'],
  [/l/g, 'r'],
  [/(.)\1+/g, '$1'],
  [/^mu(?=[aeiou])/, 'm'],
]

const ENDING_RULES: readonly Rule[] = [
  [/(?<=..)h$/, ''],
  [/(?<=..)o$/, 'u'],
  [/(.)\1+/g, '$1'],
]

const apply = (rules: readonly Rule[], word: string): string =>
  rules.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), word)

/** The spelling-variant key without the word-ending rules, for matching half-typed words. */
export const variantStem = (word: string): string => apply(SPELLING_RULES, word)

/** Equal for common spellings of one name: Muchai, Mucai and Mushai; Wanjiru and Uanjiro. */
export const variantKey = (word: string): string => apply(ENDING_RULES, variantStem(word))

/**
 * A looser key: the first letter and the later consonants of the variant key. Undefined when
 * fewer than three letters remain, because short keys match too many unrelated names.
 */
export const consonantKey = (word: string): string | undefined => {
  const variant = variantKey(word)
  const key = (variant.slice(0, 1) + variant.slice(1).replace(/[aeiou]/g, '')).replace(
    /(.)\1+/g,
    '$1',
  )
  return key.length >= 3 ? key : undefined
}

/** Double Metaphone codes of three letters or more, for Latin-script words. */
export const metaphoneKeys = (word: string): string[] => {
  if (!/^[a-z]+$/.test(word)) return []
  return [...new Set(doubleMetaphone(word))].filter((code) => code.length >= 3)
}

export type KeyKind = 'variant' | 'alias' | 'consonant' | 'metaphone'

const PREFIX: Record<KeyKind, string> = {
  variant: 'v:',
  alias: 'a:',
  consonant: 'c:',
  metaphone: 'm:',
}

export const keyKindOf = (term: string): KeyKind =>
  term.startsWith('v:')
    ? 'variant'
    : term.startsWith('a:')
      ? 'alias'
      : term.startsWith('c:')
        ? 'consonant'
        : 'metaphone'

export const variantTerm = (key: string): string => PREFIX.variant + key

/** All keys of one folded word, prefixed by kind so that they can share an index field. */
export const matchKeys = (word: string): string[] => {
  if (/\d/.test(word)) return []
  const variant = variantKey(word)
  const consonants = consonantKey(word)
  return [
    ...(variant.length >= 2 ? [variantTerm(variant)] : []),
    ...aliasIds(word).map((id) => PREFIX.alias + id),
    ...(consonants ? [PREFIX.consonant + consonants] : []),
    ...metaphoneKeys(word).map((code) => PREFIX.metaphone + code),
  ]
}
