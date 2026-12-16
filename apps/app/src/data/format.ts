import type { FuzzyDate, PartialDate, PersonDetails } from '@tawi/domain'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const part = (date: PartialDate, calendar: FuzzyDate['calendar']): string => {
  if (date.m === undefined) return String(date.y)
  const named = calendar === 'gregorian' || calendar === 'julian'
  const month = named ? MONTHS[date.m - 1] : `month ${date.m}`
  return [date.d, month, date.y].filter((p) => p !== undefined).join(' ')
}

const words = (date: FuzzyDate, show: (p: PartialDate) => string): string => {
  const { kind, start, end } = date
  if (!start) return date.text ?? ''
  switch (kind) {
    case 'about':
    case 'estimated':
      return `about ${show(start)}`
    case 'before':
      return `before ${show(start)}`
    case 'after':
      return `after ${show(start)}`
    case 'between':
      return end ? `between ${show(start)} and ${show(end)}` : show(start)
    default:
      return show(start)
  }
}

/** "9 December 2026", in English whatever the phone's language. */
export const dayLine = (time: number | string): string => {
  const date = new Date(time)
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/** "about 1940", "12 March 1940", "between 1957 and 1959". */
export const formatDate = (date: FuzzyDate): string => words(date, (p) => part(p, date.calendar))

const year = (date: FuzzyDate | undefined): string => (date ? words(date, (p) => String(p.y)) : '')

/** Years only, for lists: "about 1920 – 1998", "born 1949". */
export const lifeYears = ({ birth, death }: PersonDetails): string => {
  const born = year(birth.date)
  const died = year(death.date)
  if (born && died) return `${born} – ${died}`
  if (born) return `born ${born}`
  return died ? `died ${died}` : ''
}

/** "Born 12 March 1940 in Kisumu", or nothing when neither is known. */
export const momentLine = (
  verb: 'Born' | 'Died',
  { date, place }: PersonDetails['birth'],
): string => {
  const when = date ? formatDate(date) : ''
  const where = place ? `in ${place.name}` : ''
  return when || where ? [verb, when, where].filter(Boolean).join(' ') : ''
}
