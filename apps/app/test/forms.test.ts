import { aboutDate, beforeDate, exactDate, personName } from '@tawi/domain'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import { formatDate } from '../src/data/format'
import { dateFormOf, emptyDate, nameFormOf, nameFromForm, parseDate } from '../src/data/forms'

const typed = (year: string, extra: Partial<typeof emptyDate> = {}) => ({
  ...emptyDate,
  year,
  ...extra,
})

test('a year, a switch or the word "about" give an about date', () => {
  for (const form of [typed('1940', { about: true }), typed('about 1940'), typed('Around 1940')]) {
    expect(parseDate(form)).toEqual(Result.succeed(aboutDate(1940)))
  }
  expect(formatDate(aboutDate(1940))).toBe('about 1940')
})

test('a month can be a word or a number, and the day must exist', () => {
  expect(parseDate(typed('1940', { month: 'March', day: '12' }))).toEqual(
    Result.succeed(exactDate(1940, 3, 12)),
  )
  expect(parseDate(typed('1940', { month: '2', day: '30' }))).toMatchObject({ _tag: 'Failure' })
  expect(parseDate(typed('', { month: '3' }))).toMatchObject({ _tag: 'Failure' })
  expect(parseDate(typed('forty'))).toMatchObject({ _tag: 'Failure' })
  expect(parseDate(typed('2999'))).toMatchObject({ _tag: 'Failure' })
})

test('an untouched date is left alone, and an emptied one is removed', () => {
  const stored = exactDate(1940, 3)
  expect(parseDate(dateFormOf(stored), stored)).toEqual(Result.succeed(undefined))
  expect(parseDate(emptyDate, stored)).toEqual(Result.succeed(null))
  // "Before 1960" has no boxes of its own, so empty boxes must not delete it.
  expect(parseDate(emptyDate, beforeDate(1960))).toEqual(Result.succeed(undefined))
})

test('editing a name keeps the order it was written in', () => {
  const name = {
    ...personName({ given: 'Kamau' }),
    parts: [
      { type: 'given' as const, value: 'Kamau' },
      { type: 'particle' as const, value: 'wa' },
      { type: 'patronymic' as const, value: 'Njoroge' },
    ],
  }
  const form = { ...nameFormOf(name), given: 'Kimani', baptismal: 'John' }
  expect(nameFromForm(form, name)?.parts.map((p) => p.value)).toEqual([
    'John',
    'Kimani',
    'wa',
    'Njoroge',
  ])
  expect(nameFromForm({ given: '  ' })).toBeUndefined()
})
