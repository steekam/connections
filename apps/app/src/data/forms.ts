/** Turns what a person types into names and dates, and back again. */
import {
  isValidPartialDate,
  type FuzzyDate,
  type NamePart,
  type NamePartType,
  type PartialDate,
  type PersonName,
} from '@tawi/domain'

export type NameForm = Partial<Record<NamePartType, string>>

/** Where a new part goes among the ones already written. */
const PART_ORDER: NamePartType[] = [
  'honorific',
  'baptismal',
  'given',
  'nickname',
  'particle',
  'patronymic',
  'matronymic',
  'maiden',
  'family',
  'clan',
  'generation',
  'other',
]

const joined = (parts: readonly NamePart[], type: NamePartType): string =>
  parts
    .filter((p) => p.type === type)
    .map((p) => p.value)
    .join(' ')

export const nameFormOf = (name: PersonName | undefined): NameForm =>
  Object.fromEntries((name?.parts ?? []).map((p) => [p.type, joined(name!.parts, p.type)]))

/**
 * The name the form describes. Parts already there keep their order, so a name written "Kamau
 * wa Njoroge" stays that way. Returns undefined when every box is empty.
 */
export const nameFromForm = (form: NameForm, previous?: PersonName): PersonName | undefined => {
  const value = (type: NamePartType) => form[type]?.trim().replace(/\s+/g, ' ') ?? ''
  const before = previous?.parts ?? []
  const done = new Set<NamePartType>()
  const parts: NamePart[] = []
  for (const part of before) {
    if (value(part.type) === joined(before, part.type)) parts.push(part)
    else if (!done.has(part.type) && value(part.type)) {
      parts.push({ type: part.type, value: value(part.type) })
    }
    done.add(part.type)
  }
  for (const [rank, type] of PART_ORDER.entries()) {
    if (done.has(type) || !value(type)) continue
    const at = parts.findIndex((p) => PART_ORDER.indexOf(p.type) > rank)
    parts.splice(at === -1 ? parts.length : at, 0, { type, value: value(type) })
  }
  if (parts.length === 0) return undefined
  return previous ? { ...previous, parts } : { parts, kind: 'birth' }
}

export type DateForm = { year: string; month: string; day: string; about: boolean }

export const emptyDate: DateForm = { year: '', month: '', day: '', about: false }

/** Dates the form cannot show ("before 1960") stay as they are unless a year is typed. */
export const isEditableDate = (date: FuzzyDate): boolean =>
  date.start !== undefined && ['exact', 'about', 'estimated'].includes(date.kind)

export const dateFormOf = (date: FuzzyDate | undefined): DateForm =>
  date && isEditableDate(date)
    ? {
        year: String(date.start!.y),
        month: date.start!.m === undefined ? '' : String(date.start!.m),
        day: date.start!.d === undefined ? '' : String(date.start!.d),
        about: date.kind !== 'exact',
      }
    : emptyDate

const MONTH_STARTS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

const parseMonth = (text: string): number | undefined => {
  if (/^\d{1,2}$/.test(text)) return Number(text)
  const index = MONTH_STARTS.indexOf(text.slice(0, 3).toLowerCase())
  return index === -1 ? undefined : index + 1
}

export type ParsedDate =
  /** `date` undefined: leave what is stored; null: remove it. */
  { ok: true; date: FuzzyDate | null | undefined } | { ok: false; error: string }

/** Accepts "1940", and also "about 1940" or "around 1940" typed into the year box. */
export const parseDate = (form: DateForm, previous?: FuzzyDate): ParsedDate => {
  const typed = form.year.trim()
  const month = form.month.trim()
  const day = form.day.trim()
  if (!typed && !month && !day) {
    return { ok: true, date: previous && isEditableDate(previous) ? null : undefined }
  }
  const match = /^(about|around|circa|c\.|~)?\s*(\d{3,4})$/i.exec(typed)
  if (!match) {
    return {
      ok: false,
      error: typed ? 'Type the year as a number, like 1945.' : 'Type the year too, like 1945.',
    }
  }
  const date: PartialDate = { y: Number(match[2]) }
  if (date.y > new Date().getFullYear()) return { ok: false, error: 'That year has not come yet.' }
  if (month) {
    const m = parseMonth(month)
    if (m === undefined) return { ok: false, error: 'Type the month as March, or 3.' }
    Object.assign(date, { m })
  }
  if (day) {
    if (!month) return { ok: false, error: 'Type the month as well as the day.' }
    Object.assign(date, { d: Number(day) })
  }
  const calendar = previous?.calendar ?? 'gregorian'
  if (!isValidPartialDate(date, calendar)) {
    return { ok: false, error: 'There is no such day. Check the month and day.' }
  }
  const kind = form.about || match[1] ? 'about' : 'exact'
  const same =
    previous &&
    (previous.kind === 'estimated' ? 'about' : previous.kind) === kind &&
    previous.start?.y === date.y &&
    previous.start.m === date.m &&
    previous.start.d === date.d
  if (same) return { ok: true, date: undefined }
  return {
    ok: true,
    date: { kind, start: date, calendar, ...(previous?.text ? { text: previous.text } : {}) },
  }
}
