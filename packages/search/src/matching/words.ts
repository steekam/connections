import type { FuzzyDate, Person } from '@tawi/domain'
import { aliasIds } from '../aliases'
import { consonantKey, metaphoneKeys, variantKey } from '../keys'
import { nameWords } from '../normalise'

export interface Word {
  /** Small number standing for `text`, for fast lookups. */
  id: number
  /** Folded: "wanjiru". */
  text: string
  /** As written: "Wanjirũ". */
  shown: string
  alias: readonly string[]
  variant: string
  consonant: string | undefined
  sound: readonly string[]
}

export type Level = 'exact' | 'alias' | 'close' | 'sound' | 'near' | 'none'

const GIVEN_SKIP = new Set(['family', 'maiden', 'clan', 'patronymic', 'matronymic'])
const IGNORED = new Set(['honorific', 'particle', 'generation'])
const FAMILY = new Set(['family', 'maiden', 'clan', 'patronymic', 'matronymic'])

const wordCache = new Map<string, Omit<Word, 'shown'>>()
let nextId = 1

const wordOf = (shown: string, text: string): Word => {
  let base = wordCache.get(text)
  if (!base) {
    base = {
      id: nextId++,
      text,
      alias: aliasIds(text),
      variant: variantKey(text),
      consonant: consonantKey(text),
      sound: metaphoneKeys(text),
    }
    if (wordCache.size > 200_000) wordCache.clear()
    wordCache.set(text, base)
  }
  return { ...base, shown }
}

const wordsOf = (values: readonly string[]): Word[] => {
  const out = new Map<string, Word>()
  for (const value of values) {
    for (const chunk of value.split(/\s+/)) {
      for (const text of nameWords(chunk)) if (!out.has(text)) out.set(text, wordOf(chunk, text))
    }
  }
  return [...out.values()]
}

export const givenWords = (person: Person): Word[] =>
  wordsOf(
    Object.values(person.names).flatMap((name) =>
      name.parts.filter((p) => !GIVEN_SKIP.has(p.type) && !IGNORED.has(p.type)).map((p) => p.value),
    ),
  )

export const familyWords = (person: Person): Word[] => {
  const values = Object.values(person.names).flatMap((name) =>
    name.parts.filter((p) => FAMILY.has(p.type)).map((p) => p.value),
  )
  const clan = person.facts['clan']
  return wordsOf(clan ? [...values, clan] : values)
}

const jaroWinkler = (a: string, b: string): number => {
  if (a === b) return 1
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const matchedA: boolean[] = Array.from({ length: a.length }, () => false)
  const matchedB: boolean[] = Array.from({ length: b.length }, () => false)
  let matches = 0
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - window); j <= Math.min(b.length - 1, i + window); j++) {
      if (matchedB[j] || a[i] !== b[j]) continue
      matchedA[i] = matchedB[j] = true
      matches++
      break
    }
  }
  if (matches === 0) return 0
  let swaps = 0
  for (let i = 0, k = 0; i < a.length; i++) {
    if (!matchedA[i]) continue
    while (!matchedB[k]) k++
    if (a[i] !== b[k]) swaps++
    k++
  }
  const jaro = (matches / a.length + matches / b.length + (matches - swaps / 2) / matches) / 3
  let prefix = 0
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  return jaro + prefix * 0.1 * (1 - jaro)
}

const levels = new Map<number, Level>()

export const compareWords = (a: Word, b: Word): Level => {
  if (a.text === b.text) return 'exact'
  const key = a.id < b.id ? a.id * 4_194_304 + b.id : b.id * 4_194_304 + a.id
  let level = levels.get(key)
  if (level) return level
  if (a.alias.some((id) => b.alias.includes(id))) level = 'alias'
  else if (a.variant.length >= 2 && a.variant === b.variant) level = 'close'
  else {
    const jw = jaroWinkler(a.text, b.text)
    if (jw >= 0.92) level = 'close'
    else if (
      (a.consonant && a.consonant === b.consonant) ||
      a.sound.some((code) => b.sound.includes(code))
    ) {
      level = 'sound'
    } else level = jw >= 0.85 ? 'near' : 'none'
  }
  if (levels.size > 500_000) levels.clear()
  levels.set(key, level)
  return level
}

export interface BestPair {
  level: Level
  a: Word
  b: Word
}

const ORDER: Level[] = ['none', 'near', 'sound', 'close', 'alias', 'exact']
export const levelRank = (level: Level): number => ORDER.indexOf(level)

/** The closest pair of words, one from each side. */
export const bestPair = (as: readonly Word[], bs: readonly Word[]): BestPair | undefined => {
  let best: BestPair | undefined
  for (const a of as) {
    for (const b of bs) {
      const level = compareWords(a, b)
      if (!best || levelRank(level) > levelRank(best.level)) best = { level, a, b }
      if (level === 'exact') return best
    }
  }
  return best
}

export const shownPair = (a: Word, b: Word): string =>
  a.shown.toLowerCase() === b.shown.toLowerCase() ? a.shown : `${a.shown} / ${b.shown}`

export const yearText = (date: FuzzyDate): string => {
  const y = date.start?.y
  if (y === undefined) return ''
  switch (date.kind) {
    case 'exact':
      return String(y)
    case 'about':
    case 'estimated':
      return `about ${y}`
    case 'before':
      return `before ${y}`
    case 'after':
      return `after ${y}`
    case 'between':
      return `${y} to ${date.end?.y ?? y}`
    default:
      return ''
  }
}

const keyIds = new Map<string, number>()
const idOfKey = (key: string): number => {
  let id = keyIds.get(key)
  if (id === undefined) {
    id = keyIds.size
    keyIds.set(key, id)
  }
  return id
}

/** Every key by which two spellings of a name can meet: the word, its variants, clusters and sounds. */
export const keySet = (words: readonly Word[]): Set<number> => {
  const keys = new Set<number>()
  for (const word of words) {
    keys.add(idOfKey(`w:${word.text}`))
    keys.add(idOfKey(`v:${word.variant}`))
    for (const alias of word.alias) keys.add(idOfKey(`a:${alias}`))
    if (word.consonant) keys.add(idOfKey(`c:${word.consonant}`))
    for (const code of word.sound) keys.add(idOfKey(`m:${code}`))
  }
  return keys
}

export const sharesKey = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  for (const key of small) if (large.has(key)) return true
  return false
}
