import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  afterDate,
  birthDate,
  clanOf,
  createPerson,
  displayName,
  exactDate,
  formatName,
  isMatchCandidate,
  isPresumedLiving,
  nameParts,
  personName,
  primaryName,
} from '../src/index'
import { at, by, ids, person, placeholder } from './helpers'

const asOf = new Date('2026-11-28T00:00:00Z')

describe('names', () => {
  test('a person can hold given, family, clan, baptismal, nickname and maiden parts', () => {
    const name = personName({
      given: 'Wanjiru',
      family: 'Kamau',
      clan: 'Anjiru',
      baptismal: 'Mary',
      nickname: 'Shiru',
      maiden: 'Njoroge',
    })
    expect(name.parts.map((p) => p.type)).toEqual([
      'baptismal',
      'given',
      'nickname',
      'maiden',
      'family',
      'clan',
    ])
    expect(nameParts(name, 'clan')).toEqual(['Anjiru'])
    expect(formatName(name, 'family-first')).toBe('Njoroge Kamau Anjiru Mary Wanjiru Shiru')
    expect(formatName({ ...name, displayOrder: 'as-written' })).toBe(
      'Mary Wanjiru Shiru Njoroge Kamau Anjiru',
    )
  })

  test('blank names are refused', () => {
    expect(() => personName({ given: '  ' })).toThrow(RangeError)
  })

  test('several names with one primary', () => {
    const p = createPerson(
      {
        names: [
          personName({ given: 'Njambi', family: 'Mugo' }),
          personName({ given: 'Njambi', family: 'Kimani' }, 'married'),
        ],
        primaryIndex: 1,
        createdBy: by,
        createdAt: at,
      },
      ids,
    )
    expect(Object.keys(p.names)).toHaveLength(2)
    expect(primaryName(p)?.kind).toBe('married')
    expect(displayName(p)).toBe('Njambi Kimani')
  })

  test('createPerson refuses no names and a bad primary index', () => {
    expect(() => createPerson({ names: [], createdBy: by, createdAt: at })).toThrow(RangeError)
    expect(() =>
      createPerson({
        names: [personName({ given: 'A' })],
        primaryIndex: 2,
        createdBy: by,
        createdAt: at,
      }),
    ).toThrow(RangeError)
  })
})

describe('person', () => {
  test('birth, death and clan facts', () => {
    const p = createPerson(
      {
        names: [personName({ given: 'Kamau' })],
        birth: aboutDate(1931),
        death: exactDate(2001),
        facts: { clan: 'Anjiru' },
        createdBy: by,
        createdAt: at,
      },
      ids,
    )
    expect(birthDate(p)).toEqual(aboutDate(1931))
    expect(p.lifeStatus).toBe('deceased')
    expect(clanOf(p)).toBe('Anjiru')
  })

  test('placeholders read as "Unknown father" and never auto-match', () => {
    const p = placeholder('male')
    expect(displayName(p)).toBe('Unknown father')
    expect(displayName(placeholder('female'))).toBe('Unknown mother')
    expect(isMatchCandidate(p)).toBe(false)
    expect(isMatchCandidate(person('Kamau'))).toBe(true)
  })
})

describe('living status (brief 21)', () => {
  test('living and deceased are taken as stated', () => {
    expect(
      isPresumedLiving({ ...person('A', { birth: exactDate(1800) }), lifeStatus: 'living' }, asOf),
    ).toBe(true)
    expect(isPresumedLiving({ ...person('A'), lifeStatus: 'deceased' }, asOf)).toBe(false)
  })

  test('unknown status counts as living', () => {
    expect(isPresumedLiving(person('A'), asOf)).toBe(true)
    expect(isPresumedLiving(person('A', { birth: exactDate(1960) }), asOf)).toBe(true)
  })

  test('unknown status born over 100 years ago counts as deceased', () => {
    expect(isPresumedLiving(person('A', { birth: exactDate(1920) }), asOf)).toBe(false)
    expect(isPresumedLiving(person('A', { birth: exactDate(1926, 11, 27) }), asOf)).toBe(false)
    expect(isPresumedLiving(person('A', { birth: exactDate(1926, 11, 28) }), asOf)).toBe(true)
  })

  test('an uncertain birth counts as living while it could be recent', () => {
    // about 1925 could be as late as 1930, so we cannot be sure they were born over 100 years ago.
    expect(isPresumedLiving(person('A', { birth: aboutDate(1925) }), asOf)).toBe(true)
    expect(isPresumedLiving(person('A', { birth: aboutDate(1915) }), asOf)).toBe(false)
  })

  test('a recorded death means not living, and the threshold is a setting', () => {
    const p = { ...person('A', { death: exactDate(2020) }), lifeStatus: 'unknown' as const }
    expect(isPresumedLiving(p, asOf)).toBe(false)
    const old = person('A', { birth: exactDate(1950) })
    expect(
      isPresumedLiving(old, asOf, { presumeDeceasedAfterYears: 70, aboutWindowYears: 5 }),
    ).toBe(false)
  })
})

test('"after 1900" may be any later year, so the person is presumed living', () => {
  const p = createPerson({
    names: [personName({ given: 'A' })],
    birth: afterDate(1900),
    createdBy: by,
    createdAt: at,
  })
  expect(isPresumedLiving(p, asOf)).toBe(true)
})
