import { Schema } from 'effect'

export const Calendar = Schema.Literals(['gregorian', 'julian', 'ethiopian', 'hijri', 'hebrew'])
export type Calendar = typeof Calendar.Type

/**
 * A date that may be known only to the year or month. Months and days start at 1.
 * The schema checks shape only; whether the day exists in its calendar is a review check.
 */
export const PartialDate = Schema.Struct({
  y: Schema.Int,
  m: Schema.optionalKey(Schema.Int),
  d: Schema.optionalKey(Schema.Int),
})
export type PartialDate = typeof PartialDate.Type

export const FuzzyDateKind = Schema.Literals([
  'exact',
  'about',
  'before',
  'after',
  'between',
  'estimated',
  'unknown',
])
export type FuzzyDateKind = typeof FuzzyDateKind.Type

export const FuzzyDate = Schema.Struct({
  kind: FuzzyDateKind,
  /** The date, or the lower bound for 'between'. Absent only for 'unknown'. */
  start: Schema.optionalKey(PartialDate),
  /** The upper bound for 'between'. */
  end: Schema.optionalKey(PartialDate),
  calendar: Calendar,
  /** The words the user used: "the year of the locusts". */
  text: Schema.optionalKey(Schema.String),
})
export type FuzzyDate = typeof FuzzyDate.Type

/**
 * Comparable range in days since 0001-01-01 (proleptic Gregorian, that day is 0).
 * Derived, never stored. `openStart`/`openEnd` mark the artificial 30-year window of before/after.
 */
export interface DateInterval {
  earliest: number
  latest: number
  openStart: boolean
  openEnd: boolean
}

export interface DateSettings {
  /** Half-width of "about" and "estimated" in years. Default 5. */
  aboutWindowYears: number
}

export const DEFAULT_DATE_SETTINGS: DateSettings = { aboutWindowYears: 5 }

/** Width of the artificial window for "before" and "after", in years. */
export const OPEN_WINDOW_YEARS = 30

// Julian day number of 0001-01-01 in the proleptic Gregorian calendar.
const JDN_DAY_ZERO = 1721426

const floorDiv = (a: number, b: number): number => Math.floor(a / b)

const isGregorianLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

const SUPPORTED: ReadonlySet<Calendar> = new Set(['gregorian', 'julian', 'ethiopian', 'hijri'])

/** Calendars for which this package can compute intervals. Hebrew is stored but not converted yet. */
export const isConvertibleCalendar = (calendar: Calendar): boolean => SUPPORTED.has(calendar)

const monthsInYear = (calendar: Calendar): number => (calendar === 'ethiopian' ? 13 : 12)

const daysInMonth = (calendar: Calendar, y: number, m: number): number => {
  switch (calendar) {
    case 'gregorian':
    case 'julian': {
      if (m === 2) {
        const leap = calendar === 'julian' ? y % 4 === 0 : isGregorianLeap(y)
        return leap ? 29 : 28
      }
      return [4, 6, 9, 11].includes(m) ? 30 : 31
    }
    case 'ethiopian':
      return m <= 12 ? 30 : ((y % 4) + 4) % 4 === 3 ? 6 : 5
    case 'hijri':
      if (m === 12) return (((14 + 11 * y) % 30) + 30) % 30 < 11 ? 30 : 29
      return m % 2 === 1 ? 30 : 29
    case 'hebrew':
      return 30
  }
}

const toJdn = (calendar: Calendar, y: number, m: number, d: number): number => {
  switch (calendar) {
    case 'gregorian':
    case 'julian': {
      const a = floorDiv(14 - m, 12)
      const yy = y + 4800 - a
      const mm = m + 12 * a - 3
      const base = d + floorDiv(153 * mm + 2, 5) + 365 * yy + floorDiv(yy, 4)
      return calendar === 'gregorian'
        ? base - floorDiv(yy, 100) + floorDiv(yy, 400) - 32045
        : base - 32083
    }
    case 'ethiopian':
      return 1724221 + 365 * (y - 1) + floorDiv(y, 4) + 30 * m + d - 31
    case 'hijri':
      // Tabular (arithmetic) Islamic calendar; real observed dates can differ by a day or two.
      return d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + floorDiv(3 + 11 * y, 30) + 1948439
    case 'hebrew':
      throw new RangeError('hebrew calendar conversion is not supported yet')
  }
}

const dayNumber = (calendar: Calendar, y: number, m: number, d: number): number =>
  toJdn(calendar, y, m, d) - JDN_DAY_ZERO

export const isValidPartialDate = (
  date: PartialDate,
  calendar: Calendar = 'gregorian',
): boolean => {
  if (!Number.isInteger(date.y)) return false
  if (date.m === undefined) return date.d === undefined
  if (!Number.isInteger(date.m) || date.m < 1 || date.m > monthsInYear(calendar)) return false
  if (date.d === undefined) return true
  return Number.isInteger(date.d) && date.d >= 1 && date.d <= daysInMonth(calendar, date.y, date.m)
}

const firstDayOf = (calendar: Calendar, p: PartialDate): number =>
  dayNumber(calendar, p.y, p.m ?? 1, p.d ?? 1)

const lastDayOf = (calendar: Calendar, p: PartialDate): number => {
  if (p.m === undefined) return dayNumber(calendar, p.y + 1, 1, 1) - 1
  if (p.d === undefined) {
    return p.m < monthsInYear(calendar)
      ? dayNumber(calendar, p.y, p.m + 1, 1) - 1
      : dayNumber(calendar, p.y + 1, 1, 1) - 1
  }
  return dayNumber(calendar, p.y, p.m, p.d)
}

const shiftYears = (p: PartialDate, years: number): PartialDate => ({ ...p, y: p.y + years })

/**
 * Maps a fuzzy date to a comparable interval. Returns undefined for 'unknown', for dates with
 * missing or invalid parts, and for calendars this package cannot convert yet (hebrew).
 */
export const toInterval = (
  date: FuzzyDate,
  settings: DateSettings = DEFAULT_DATE_SETTINGS,
): DateInterval | undefined => {
  const { calendar, start } = date
  if (!isConvertibleCalendar(calendar) || date.kind === 'unknown' || start === undefined) {
    return undefined
  }
  if (!isValidPartialDate(start, calendar)) return undefined
  const closed = (earliest: number, latest: number): DateInterval => ({
    earliest,
    latest,
    openStart: false,
    openEnd: false,
  })
  switch (date.kind) {
    case 'exact':
      return closed(firstDayOf(calendar, start), lastDayOf(calendar, start))
    case 'about':
    case 'estimated': {
      const w = settings.aboutWindowYears
      return closed(
        firstDayOf(calendar, shiftYears(start, -w)),
        lastDayOf(calendar, shiftYears(start, w)),
      )
    }
    case 'before':
      return {
        earliest: firstDayOf(calendar, { y: start.y - OPEN_WINDOW_YEARS }),
        latest: firstDayOf(calendar, start) - 1,
        openStart: true,
        openEnd: false,
      }
    case 'after':
      return {
        earliest: lastDayOf(calendar, start) + 1,
        latest: lastDayOf(calendar, { y: start.y + OPEN_WINDOW_YEARS }),
        openStart: false,
        openEnd: true,
      }
    case 'between': {
      const end = date.end
      if (end === undefined || !isValidPartialDate(end, calendar)) return undefined
      const earliest = firstDayOf(calendar, start)
      const latest = lastDayOf(calendar, end)
      return earliest <= latest ? closed(earliest, latest) : undefined
    }
  }
}

/** Day number (see DateInterval) of a JavaScript Date, using its UTC calendar day. */
export const dayNumberOf = (instant: Date): number =>
  dayNumber('gregorian', instant.getUTCFullYear(), instant.getUTCMonth() + 1, instant.getUTCDate())

/** Gregorian calendar date of a day number. */
export const gregorianOf = (day: number): Required<PartialDate> => {
  // Inverse of the Gregorian JDN formula (Richards' algorithm).
  const jdn = day + JDN_DAY_ZERO
  const f = jdn + 1401 + floorDiv(floorDiv(4 * jdn + 274277, 146097) * 3, 4) - 38
  const e = 4 * f + 3
  const g = floorDiv(e % 1461, 4)
  const h = 5 * g + 2
  const d = floorDiv(h % 153, 5) + 1
  const m = ((floorDiv(h, 153) + 2) % 12) + 1
  const y = floorDiv(e, 1461) - 4716 + floorDiv(14 - m, 12)
  return { y, m, d }
}

// ---------- Constructors ----------

const checked = (calendar: Calendar, ...dates: PartialDate[]): void => {
  for (const p of dates) {
    if (!isValidPartialDate(p, calendar)) {
      throw new RangeError(`invalid ${calendar} date ${JSON.stringify(p)}`)
    }
  }
}

const partial = (y: number, m?: number, d?: number): PartialDate => ({
  y,
  ...(m === undefined ? {} : { m }),
  ...(d === undefined ? {} : { d }),
})

export interface DateOptions {
  calendar?: Calendar
  text?: string
}

const build = (
  kind: FuzzyDateKind,
  start: PartialDate | undefined,
  end: PartialDate | undefined,
  options: DateOptions,
): FuzzyDate => {
  const calendar = options.calendar ?? 'gregorian'
  checked(calendar, ...(start ? [start] : []), ...(end ? [end] : []))
  return {
    kind,
    calendar,
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    ...(options.text === undefined ? {} : { text: options.text }),
  }
}

/** "1940", "March 1940", "12 March 1940". Throws RangeError on an impossible date. */
export const exactDate = (y: number, m?: number, d?: number, options: DateOptions = {}) =>
  build('exact', partial(y, m, d), undefined, options)

/** "about 1940" */
export const aboutDate = (y: number, m?: number, d?: number, options: DateOptions = {}) =>
  build('about', partial(y, m, d), undefined, options)

/** "estimated 1940": a keeper's calculation, treated like "about". */
export const estimatedDate = (y: number, m?: number, d?: number, options: DateOptions = {}) =>
  build('estimated', partial(y, m, d), undefined, options)

/** "before 1960" */
export const beforeDate = (y: number, m?: number, d?: number, options: DateOptions = {}) =>
  build('before', partial(y, m, d), undefined, options)

/** "after 1960" */
export const afterDate = (y: number, m?: number, d?: number, options: DateOptions = {}) =>
  build('after', partial(y, m, d), undefined, options)

/** "between 1938 and 1942". Throws if the range is reversed. */
export const betweenDates = (from: PartialDate, to: PartialDate, options: DateOptions = {}) => {
  const date = build('between', from, to, options)
  if (isConvertibleCalendar(date.calendar) && toInterval(date) === undefined) {
    throw new RangeError('between: the first date must not be after the second')
  }
  return date
}

/** A date nobody knows, optionally with the words someone used ("the year of the locusts"). */
export const unknownDate = (text?: string, options: Omit<DateOptions, 'text'> = {}): FuzzyDate =>
  build('unknown', undefined, undefined, { ...options, ...(text === undefined ? {} : { text }) })

/** Checks the stored shape of a date: known kind, parts present and valid for the calendar. */
export const isValidFuzzyDate = (date: FuzzyDate): boolean => {
  const { calendar, start, end } = date
  if (date.kind === 'unknown') return start === undefined && end === undefined
  if (start === undefined || !isValidPartialDate(start, calendar)) return false
  if (date.kind === 'between') {
    if (end === undefined || !isValidPartialDate(end, calendar)) return false
    return !isConvertibleCalendar(calendar) || toInterval(date) !== undefined
  }
  return end === undefined
}

/**
 * True when a is certainly earlier than b. The artificial edge of a "before" or "after" window
 * proves nothing: "before 1960" may be any year before 1960.
 */
export const certainlyBefore = (a: DateInterval, b: DateInterval): boolean =>
  !a.openEnd && !b.openStart && a.latest < b.earliest
