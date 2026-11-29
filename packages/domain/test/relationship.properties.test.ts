import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  asId,
  checkCouple,
  emptyTree,
  findRelationships,
  indexTree,
  invertKinship,
  kinTermKey,
  type Kinship,
  type ParentLink,
  type Person,
  type PersonId,
  type RelationshipReport,
  type Sex,
  type TreeState,
  type Union,
} from '../src/index'
import { familyBuilder, kamauGoldenFamily } from '../src/fixtures'
import { arbTreeState } from '../src/testing'
import { person as makePerson } from './helpers'

const pad = (kind: string, n: number) => `${kind}${String(n).padStart(25, '0')}`
const personId = (n: number): PersonId => asId('person', pad('0', n))

/**
 * A small, dense, messy graph as sync could merge it: cycles, many birth parents, every link
 * type, overlapping unions.
 */
const arbGraph: fc.Arbitrary<TreeState> = fc.integer({ min: 2, max: 7 }).chain((size) => {
  const who = fc.integer({ min: 0, max: size - 1 })
  return fc
    .record({
      sexes: fc.array(fc.constantFrom<Sex>('male', 'female', 'unknown'), {
        minLength: size,
        maxLength: size,
      }),
      links: fc.array(
        fc.record({
          child: who,
          parent: who,
          type: fc.constantFrom<ParentLink['type']>(
            'biological',
            'biological',
            'biological',
            'adopted',
            'unknown',
            'step',
            'foster',
            'guardian',
          ),
        }),
        { maxLength: 12 },
      ),
      unions: fc.array(
        fc.record({
          a: who,
          b: who,
          kind: fc.constantFrom<Union['kind']>('marriage-customary', 'cohabitation', 'unknown'),
          status: fc.constantFrom<Union['status']>('ongoing', 'divorced', 'widowed'),
        }),
        { maxLength: 5 },
      ),
    })
    .map(({ sexes, links, unions }): TreeState => {
      const persons = sexes.map((sex, n): Person => ({
        ...makePerson(`p${n}`, { sex }),
        id: personId(n),
      }))
      return {
        ...emptyTree('Random'),
        persons: Object.fromEntries(persons.map((p) => [p.id, p])),
        parentLinks: Object.fromEntries(
          links.map(({ child, parent, type }, n) => {
            const id = asId('parentLink', pad('1', n))
            const link: ParentLink = {
              id,
              childId: personId(child),
              parentId: personId(parent),
              type,
              confidence: 'confirmed',
              citations: [],
            }
            return [id, link]
          }),
        ),
        unions: Object.fromEntries(
          unions.map(({ a, b, kind, status }, n) => {
            const id = asId('union', pad('2', n))
            const union: Union = {
              id,
              partnerA: personId(a),
              partnerB: personId(b),
              kind,
              status,
              citations: [],
            }
            return [id, union]
          }),
        ),
      }
    })
})

const arbTree = fc.oneof({ weight: 4, arbitrary: arbGraph }, { weight: 1, arbitrary: arbTreeState })

const shape = (kin: Kinship, times: number) =>
  JSON.stringify([...Object.entries(kin).sort(([a], [b]) => (a < b ? -1 : 1)), times])

const shapes = (report: RelationshipReport, map: (kin: Kinship) => Kinship = (kin) => kin) =>
  report.relationships.map((rel) => shape(map(rel.kin), rel.routes.length)).sort()

const everyPair = (state: TreeState, check: (a: PersonId, b: PersonId) => void) => {
  const ids = Object.values(state.persons).map((p) => p.id)
  for (const a of ids) for (const b of ids) check(a, b)
}

describe('properties on messy graphs', () => {
  test('the relationship from either end is the same one, inverted; r is symmetric', () => {
    fc.assert(
      fc.property(arbTree, (state) => {
        const index = indexTree(state)
        everyPair(state, (a, b) => {
          const there = findRelationships(index, a, b)
          const back = findRelationships(index, b, a)
          expect(shapes(back)).toEqual(shapes(there, invertKinship))
          expect(back.r).toBeCloseTo(there.r, 12)
          expect(back.rUpperBound).toBeCloseTo(there.rUpperBound, 12)
          expect(checkCouple(index, b, a).verdict).toBe(checkCouple(index, a, b).verdict)
        })
      }),
      { numRuns: 300 },
    )
  })

  test('every route is a walk from A to B that repeats nobody, and r stays in 0..1', () => {
    fc.assert(
      fc.property(arbTree, (state) => {
        const index = indexTree(state)
        everyPair(state, (a, b) => {
          const report = findRelationships(index, a, b)
          expect(report.r).toBeGreaterThanOrEqual(0)
          expect(report.r).toBeLessThanOrEqual(1)
          for (const rel of report.relationships) {
            expect(rel.label).not.toContain('undefined')
            expect(kinTermKey(rel.kin)).toBeTruthy()
            for (const { path } of rel.routes) {
              expect(path[0]!.personId).toBe(a)
              expect(path[path.length - 1]!.personId).toBe(b)
              // On cyclic data, only blood routes promise this.
              if (rel.kin.type === 'blood') {
                expect(new Set(path.map((s) => s.personId)).size).toBe(path.length)
              }
            }
          }
        })
      }),
      { numRuns: 300 },
    )
  })

  test('the answer does not depend on record order', () => {
    fc.assert(
      fc.property(arbGraph, (state) => {
        const reverse = <T>(record: Record<string, T>) =>
          Object.fromEntries(Object.entries(record).reverse())
        const shuffled = {
          ...state,
          parentLinks: reverse(state.parentLinks),
          unions: reverse(state.unions),
        } as TreeState
        const [one, two] = [indexTree(state), indexTree(shuffled)]
        everyPair(state, (a, b) => {
          expect(findRelationships(two, a, b)).toEqual(findRelationships(one, a, b))
        })
      }),
    )
  })
})

describe('coefficient and degree on generated families', () => {
  /** A couple with two lines of descent of the given lengths. */
  const lines = (upA: number, upB: number, options: { half?: boolean; extra?: number } = {}) => {
    const b = familyBuilder('Generated', 77)
    let n = 0
    const person = (sex: Sex = n % 2 === 0 ? 'male' : 'female') =>
      b.person(`p${n}`, { given: `P${n++}` }, { sex })
    const father = person('male')
    const mothers = [person('female'), person('female')]
    const line = (length: number, mother: PersonId) => {
      let current = father
      for (let g = 0; g < length; g++) {
        const next = person()
        b.link(next, current)
        if (g === 0) b.link(next, mother)
        current = next
      }
      return current
    }
    const a = line(upA, mothers[0]!)
    const c = line(upB, mothers[options.half ? 1 : 0]!)
    for (let i = 0; i < (options.extra ?? 0); i++) {
      const stranger = person()
      b.link(person(), stranger)
      b.union(`s${i}`, stranger, person())
    }
    return { index: indexTree(b.build().state), a, b: c, father, mothers }
  }

  const depth = fc.integer({ min: 1, max: 7 })

  test('parent and child: r = 0.5; each further generation halves it', () => {
    fc.assert(
      fc.property(depth, (down) => {
        const family = lines(down, 1)
        const report = findRelationships(family.index, family.father, family.a)
        expect(report.r).toBe(0.5 ** down)
        expect(report.relationships[0]!.kin).toMatchObject({ type: 'blood', up: 0, down })
      }),
    )
  })

  test('full siblings 0.5, half siblings 0.25', () => {
    for (const [half, r, halfness] of [
      [false, 0.5, 'full'],
      [true, 0.25, 'half'],
    ] as const) {
      const family = lines(1, 1, { half })
      const report = findRelationships(family.index, family.a, family.b)
      expect(report.r).toBe(r)
      expect(report.relationships.map((rel) => rel.kin.halfness)).toEqual([halfness])
    }
  })

  test('cousin degree and removal follow the two depths', () => {
    fc.assert(
      fc.property(depth, depth, fc.boolean(), (up, down, half) => {
        const family = lines(up, down, { half })
        const report = findRelationships(family.index, family.a, family.b)
        expect(report.relationships).toHaveLength(1)
        expect(report.relationships[0]!.kin).toMatchObject({
          type: 'blood',
          up,
          down,
          halfness: half ? 'half' : 'full',
        })
        expect(report.r).toBe((half ? 1 : 2) * 0.5 ** (up + down))
        if (up >= 2 && down >= 2) {
          const removed = Math.abs(up - down)
          expect(report.relationships[0]!.label.includes('removed')).toBe(removed > 0)
          const degree = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']
          expect(report.relationships[0]!.label).toContain(
            `${degree[Math.min(up, down) - 2]} cousin`,
          )
        }
      }),
    )
  })

  test('adding unrelated people changes nothing', () => {
    fc.assert(
      fc.property(depth, depth, fc.integer({ min: 1, max: 10 }), (up, down, extra) => {
        const before = lines(up, down)
        const after = lines(up, down, { extra })
        expect(findRelationships(after.index, after.a, after.b)).toEqual(
          findRelationships(before.index, before.a, before.b),
        )
      }),
    )
  })

  test('golden family: every pair is consistent from both ends', () => {
    const { state } = kamauGoldenFamily()
    const index = indexTree(state)
    everyPair(state, (a, b) => {
      expect(shapes(findRelationships(index, b, a))).toEqual(
        shapes(findRelationships(index, a, b), invertKinship),
      )
    })
  })
})
