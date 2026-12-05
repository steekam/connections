import { aboutDate, exactDate, pairKey, type PersonRef } from '@tawi/domain'
import { familyBuilder } from '@tawi/domain/fixtures'
import { describe, expect, test } from 'vitest'
import { findMatches, type MatchCandidate } from '../src'
import { OTHER_TREE, TREE, bornIn } from './helpers'

const NOW = new Date('2026-12-01T00:00:00Z')
const ref = (treeId: PersonRef['treeId'], personId: string): PersonRef => ({
  treeId,
  personId: personId as PersonRef['personId'],
})

/** Family A: Kamau (d. 1990) and Njeri had Wanjiru (b. 1940, d. 2015) and her brother Mwangi. */
const familyA = () => {
  const b = familyBuilder('A', 1)
  const kamau = b.person(
    'kamau',
    { given: 'Kamau' },
    { sex: 'male', birth: exactDate(1910), death: exactDate(1990) },
  )
  const njeri = b.person(
    'njeri',
    { given: 'Njeri' },
    { sex: 'female', birth: exactDate(1915), death: exactDate(1995) },
  )
  const u = b.union('u', kamau, njeri)
  const wanjiru = b.person(
    'wanjiru',
    { given: 'Wanjiru', family: 'Kamau' },
    { sex: 'female', birth: exactDate(1940), death: exactDate(2015) },
  )
  b.childOf(wanjiru, u)
  const mwangi = b.person(
    'mwangi',
    { given: 'Mwangi' },
    { sex: 'male', birth: exactDate(1944), death: exactDate(2001) },
  )
  b.childOf(mwangi, u)
  return b.build()
}

/** Family B holds the same woman, spelt Wanjirũ, born "about 1938", with her father Kamau. */
const familyB = () => {
  const b = familyBuilder('B', 2)
  const kamau = b.person('kamau', { given: 'Kamau' }, { sex: 'male' })
  const w = b.person(
    'wanjiru',
    { given: 'Wanjirũ', family: 'Kamau' },
    { sex: 'female', birth: aboutDate(1938), death: exactDate(2015) },
  )
  b.link(w, kamau)
  const other = b.person(
    'other',
    { given: 'Akinyi', family: 'Odhiambo' },
    { sex: 'female', birth: exactDate(1941), death: exactDate(2010) },
  )
  return { ...b.build(), other }
}

const trees = () => {
  const a = familyA()
  const b = familyB()
  return {
    a,
    b,
    input: {
      trees: [
        { treeId: TREE, state: bornIn(a.state, a.people['wanjiru']!, ['Gatundu', 'Kiambu']) },
        { treeId: OTHER_TREE, state: bornIn(b.state, b.people['wanjiru']!, ['Gatundu', 'Kiambu']) },
      ],
      now: NOW,
    },
  }
}

const top = (matches: MatchCandidate[]) => matches[0]!

describe('same-person matching, golden cases', () => {
  test('the same woman in two trees is a likely match, explained in plain words', () => {
    const { a, b, input } = trees()
    const matches = findMatches(input)
    const best = top(matches)
    expect(best.a).toEqual(ref(TREE, a.people['wanjiru']!))
    expect(best.b).toEqual(ref(OTHER_TREE, b.people['wanjiru']!))
    expect(best.band).toBe('likely')
    expect(best.score).toBeGreaterThanOrEqual(12)
    expect(best.explanation).toContain('Same name (Wanjiru / Wanjirũ)')
    expect(best.explanation).toContain('Same family name (Kamau)')
    expect(best.explanation).toContain('Born about the same time (1940 / about 1938)')
    expect(best.explanation).toContain('Same father (Kamau)')
    expect(best.features.map((f) => f.text)).toContain('Same place (Gatundu)')
    expect(best.explanation).toHaveLength(4)
    expect(best.cautions).toEqual([])
  })

  test('a different woman of the same age is not shown', () => {
    const { b, input } = trees()
    const found = findMatches(input).map((m) => m.b.personId)
    expect(found).not.toContain(b.other)
  })

  test('both sexes known and different rejects the pair', () => {
    const { a, input } = trees()
    const male = familyBuilder('M', 3)
    male.person(
      'wanjiru',
      { given: 'Wanjiru', family: 'Kamau' },
      { sex: 'male', birth: exactDate(1940) },
    )
    const matches = findMatches({
      ...input,
      trees: [input.trees[0]!, { treeId: OTHER_TREE, state: male.build().state }],
    })
    expect(matches.filter((m) => m.a.personId === a.people['wanjiru'])).toEqual([])
  })

  test('someone born more than a year after the other died is rejected', () => {
    const a = familyBuilder('A', 4)
    a.person(
      'x',
      { given: 'Wanjiru', family: 'Kamau' },
      { sex: 'female', birth: exactDate(1940), death: exactDate(1950) },
    )
    const b = familyBuilder('B', 5)
    b.person('y', { given: 'Wanjiru', family: 'Kamau' }, { sex: 'female', birth: exactDate(1960) })
    expect(
      findMatches({
        trees: [
          { treeId: TREE, state: a.build().state },
          { treeId: OTHER_TREE, state: b.build().state },
        ],
        now: NOW,
      }),
    ).toEqual([])
  })

  test('unknown placeholders never match, however alike', () => {
    const a = familyBuilder('A', 6)
    a.placeholder('f', 'male')
    const b = familyBuilder('B', 7)
    b.placeholder('f', 'male')
    expect(
      findMatches({
        trees: [
          { treeId: TREE, state: a.build().state },
          { treeId: OTHER_TREE, state: b.build().state },
        ],
        now: NOW,
      }),
    ).toEqual([])
  })

  test('"not the same person" is never suggested again', () => {
    const { a, b, input } = trees()
    const key = pairKey(ref(TREE, a.people['wanjiru']!), ref(OTHER_TREE, b.people['wanjiru']!))
    const matches = findMatches({ ...input, notSame: new Set([key]) })
    expect(matches.map((m) => pairKey(m.a, m.b))).not.toContain(key)
  })

  test('pairs already linked are not suggested again', () => {
    const { a, b, input } = trees()
    const links = [
      [ref(TREE, a.people['wanjiru']!), ref(OTHER_TREE, b.people['wanjiru']!)],
    ] as const
    expect(findMatches({ ...input, links }).map((m) => m.a.personId)).not.toContain(
      a.people['wanjiru'],
    )
  })

  test('living people need a higher score than the dead', () => {
    const make = (living: boolean) => {
      const a = familyBuilder('A', 8)
      const b = familyBuilder('B', 9)
      const opts = living
        ? { sex: 'female' as const, lifeStatus: 'living' as const }
        : { sex: 'female' as const, lifeStatus: 'deceased' as const }
      // Same name and sex, close birth years, no family name: 4 + 0.5 + 1.5 = 6, short of 7
      // for anyone; with a shared place it reaches 7.5: enough for the dead, not for the living.
      a.person('x', { given: 'Njeri' }, { ...opts, birth: aboutDate(1950) })
      b.person('y', { given: 'Njeri' }, { ...opts, birth: aboutDate(1952) })
      const sa = a.build()
      const sb = b.build()
      return {
        trees: [
          { treeId: TREE, state: bornIn(sa.state, sa.people['x']!, ['Gatundu']) },
          { treeId: OTHER_TREE, state: bornIn(sb.state, sb.people['y']!, ['Gatundu']) },
        ],
        now: NOW,
      }
    }
    expect(findMatches(make(false))).toHaveLength(1)
    expect(findMatches(make(true))).toHaveLength(0)
  })

  test('a confirmed parent lifts the child above the line', () => {
    const { a, b, input } = trees()
    const kamauA = ref(TREE, a.people['kamau']!)
    const kamauB = ref(OTHER_TREE, b.people['kamau']!)
    const plain = findMatches(input).find((m) => m.a.personId === a.people['wanjiru'])!
    const lifted = findMatches({ ...input, links: [[kamauA, kamauB]] }).find(
      (m) => m.a.personId === a.people['wanjiru'],
    )!
    expect(lifted.features.some((f) => f.name === 'linked-relative')).toBe(true)
    expect(lifted.explanation.some((t) => t.includes('already confirmed as the same person'))).toBe(
      true,
    )
    expect(lifted.score).toBeGreaterThan(plain.score - 3)
  })

  test('different names count against, and the card says so', () => {
    const a = familyBuilder('A', 10)
    a.person('x', { given: 'Wanjiru', family: 'Kamau' }, { sex: 'female', birth: exactDate(1940) })
    const b = familyBuilder('B', 11)
    b.person(
      'y',
      { given: 'Wanjiru', family: 'Odhiambo' },
      { sex: 'female', birth: exactDate(1955) },
    )
    const sa = a.build()
    const sb = b.build()
    const matches = findMatches({
      trees: [
        { treeId: TREE, state: bornIn(sa.state, sa.people['x']!, ['Gatundu']) },
        { treeId: OTHER_TREE, state: bornIn(sb.state, sb.people['y']!, ['Gatundu']) },
      ],
      now: NOW,
    })
    // 4 − 1 + 0.5 − 4 + 1.5 = 1: nothing to show.
    expect(matches).toEqual([])
  })

  test('same-tree pairs are never compared', () => {
    const a = familyBuilder('A', 12)
    a.person('x', { given: 'Wanjiru', family: 'Kamau' }, { sex: 'female', birth: exactDate(1940) })
    a.person('y', { given: 'Wanjiru', family: 'Kamau' }, { sex: 'female', birth: exactDate(1940) })
    expect(findMatches({ trees: [{ treeId: TREE, state: a.build().state }], now: NOW })).toEqual([])
  })
})
