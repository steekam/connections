/** Reads a date written in a person's own words. */
import { aboutDate, exactDate, isValidPartialDate, unknownDate, type FuzzyDate } from './dates'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

const ABOUT = /^(?:(?:about|around|circa|approximately)\s+|(?:c\.|~)\s*)/i
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`
const WORD = String.raw`([a-z]+)\.?`
const YEAR = String.raw`(\d{4})`
const GAP = String.raw`(?:\s+|\s*,\s*)`

/** "1948", "March 1960", "12 March 1960", "March 12, 1960". */
const DAY_FIRST = new RegExp(`^(?:(?:${DAY}${GAP})?${WORD}${GAP})?${YEAR}$`, 'i')
const MONTH_FIRST = new RegExp(`^${WORD}\\s+${DAY}${GAP}${YEAR}$`, 'i')

/** A month's name, or its first three letters or more. */
const monthNumber = (word: string): number | undefined => {
  const typed = word.toLowerCase()
  const index = MONTHS.findIndex((month) => typed.length >= 3 && month.startsWith(typed))
  return index === -1 ? undefined : index + 1
}

const parts = (text: string): { y: number; m?: number; d?: number } | undefined => {
  const monthFirst = MONTH_FIRST.exec(text)
  const match = monthFirst ?? DAY_FIRST.exec(text)
  if (!match) return undefined
  const [, first, second, year] = match
  const [day, word] = monthFirst ? [second, first] : [first, second]
  if (word === undefined) return { y: Number(year) }
  const m = monthNumber(word)
  if (m === undefined) return undefined
  return { y: Number(year), m, ...(day ? { d: Number(day) } : {}) }
}

/**
 * Words it cannot read are kept as they are, as a date of kind 'unknown'. It never guesses: "03/04"
 * could be either month. Returns undefined when nothing is written.
 */
export const readDate = (written: string): FuzzyDate | undefined => {
  const text = written.trim()
  if (!text) return undefined
  const rest = text.replace(ABOUT, '')
  const date = parts(rest)
  if (!date || !isValidPartialDate(date)) return unknownDate(text)
  return (rest === text ? exactDate : aboutDate)(date.y, date.m, date.d)
}
