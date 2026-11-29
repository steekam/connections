import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  afterDate,
  beforeDate,
  betweenDates,
  dayNumberOf,
  estimatedDate,
  exactDate,
  gregorianOf,
  isValidFuzzyDate,
  isValidPartialDate,
  toInterval,
  unknownDate,
  type Calendar,
  type FuzzyDate,
} from '../src/index'
import { arbFuzzyDate } from '../src/testing'

const day = (y: number, m: number, d: number) => dayNumberOf(new Date(Date.UTC(y, m - 1, d)))

describe('fuzzy dates', () => {
  test('0001-01-01 is day zero', () => {
    expect(toInterval(exactDate(1, 1, 1))?.earliest).toBe(0)
  })

  test('exact year, month and day', () => {
    expect(toInterval(exactDate(1940))).toEqual({
      earliest: day(1940, 1, 1),
      latest: day(1940, 12, 31),
      openStart: false,
      openEnd: false,
    })
    expect(toInterval(exactDate(1940, 3))).toMatchObject({
      earliest: day(1940, 3, 1),
      latest: day(1940, 3, 31),
    })
    expect(toInterval(exactDate(1940, 2))).toMatchObject({ latest: day(1940, 2, 29) })
    expect(toInterval(exactDate(1940, 3, 12))).toMatchObject({
      earliest: day(1940, 3, 12),
      latest: day(1940, 3, 12),
    })
  })

  test('about 1940 spans 1935–1945 by default and follows the tree setting', () => {
    expect(toInterval(aboutDate(1940))).toMatchObject({
      earliest: day(1935, 1, 1),
      latest: day(1945, 12, 31),
    })
    expect(toInterval(aboutDate(1940), { aboutWindowYears: 2 })).toMatchObject({
      earliest: day(1938, 1, 1),
      latest: day(1942, 12, 31),
    })
    expect(toInterval(estimatedDate(1940))).toEqual(toInterval(aboutDate(1940)))
  })

  test('before and after use an open 30-year window', () => {
    expect(toInterval(beforeDate(1960))).toEqual({
      earliest: day(1930, 1, 1),
      latest: day(1959, 12, 31),
      openStart: true,
      openEnd: false,
    })
    expect(toInterval(afterDate(1960))).toEqual({
      earliest: day(1961, 1, 1),
      latest: day(1990, 12, 31),
      openStart: false,
      openEnd: true,
    })
  })

  test('between covers both ends', () => {
    expect(toInterval(betweenDates({ y: 1938 }, { y: 1942 }))).toMatchObject({
      earliest: day(1938, 1, 1),
      latest: day(1942, 12, 31),
    })
    expect(() => betweenDates({ y: 1942 }, { y: 1938 })).toThrow(RangeError)
  })

  test('unknown dates keep the words but have no interval', () => {
    const date = unknownDate('the year of the locusts')
    expect(date.text).toBe('the year of the locusts')
    expect(toInterval(date)).toBeUndefined()
  })

  test('constructors refuse impossible dates', () => {
    expect(() => exactDate(1941, 2, 29)).toThrow(RangeError)
    expect(() => exactDate(1940, 13)).toThrow(RangeError)
    expect(() => exactDate(1940.5)).toThrow(RangeError)
    expect(isValidPartialDate({ y: 1940, d: 3 })).toBe(false)
  })

  test('other calendars convert to the same day line', () => {
    // 1 Meskerem 2017 (Ethiopian) = 11 September 2024 (Gregorian).
    expect(toInterval(exactDate(2017, 1, 1, { calendar: 'ethiopian' }))?.earliest).toBe(
      day(2024, 9, 11),
    )
    // Ethiopian years have a 13th month of 5 or 6 days.
    expect(isValidPartialDate({ y: 2015, m: 13, d: 6 }, 'ethiopian')).toBe(true)
    expect(isValidPartialDate({ y: 2016, m: 13, d: 6 }, 'ethiopian')).toBe(false)
    // Julian 1 January 1900 = Gregorian 13 January 1900.
    expect(toInterval(exactDate(1900, 1, 1, { calendar: 'julian' }))?.earliest).toBe(
      day(1900, 1, 13),
    )
    // 1 Muharram 1446 AH (tabular) = 7 July 2024, within a day of the observed date.
    const hijri = toInterval(exactDate(1446, 1, 1, { calendar: 'hijri' }))?.earliest ?? 0
    expect(Math.abs(hijri - day(2024, 7, 7))).toBeLessThanOrEqual(1)
  })

  test('hebrew dates are stored but not converted yet', () => {
    const date: FuzzyDate = { kind: 'exact', start: { y: 5700 }, calendar: 'hebrew' }
    expect(isValidFuzzyDate(date)).toBe(true)
    expect(toInterval(date)).toBeUndefined()
  })

  test('property: every valid date maps to a non-empty interval', () => {
    fc.assert(
      fc.property(arbFuzzyDate, (date) => {
        expect(isValidFuzzyDate(date)).toBe(true)
        const interval = toInterval(date)
        if (date.kind === 'unknown') expect(interval).toBeUndefined()
        else expect(interval && interval.earliest <= interval.latest).toBe(true)
      }),
    )
  })

  test('property: in every calendar a year is the sum of its months', () => {
    const calendars: Calendar[] = ['gregorian', 'julian', 'ethiopian', 'hijri']
    fc.assert(
      fc.property(
        fc.constantFrom(...calendars),
        fc.integer({ min: 1, max: 3000 }),
        (calendar, y) => {
          const year = toInterval(exactDate(y, undefined, undefined, { calendar }))
          const months = calendar === 'ethiopian' ? 13 : 12
          let total = 0
          for (let m = 1; m <= months; m++) {
            const month = toInterval(exactDate(y, m, undefined, { calendar }))
            if (!month) throw new Error('no interval')
            total += month.latest - month.earliest + 1
          }
          expect(year && year.latest - year.earliest + 1).toBe(total)
          expect([354, 355, 365, 366]).toContain(total)
        },
      ),
    )
  })

  test('property: gregorianOf inverts the day number', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), (n) => {
        const { y, m, d } = gregorianOf(n)
        expect(toInterval(exactDate(y, m, d))?.earliest).toBe(n)
      }),
    )
  })
})
