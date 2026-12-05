import { pairKey, seededIds, type TreeId } from '@tawi/domain'
import { syntheticTree } from '@tawi/domain/fixtures'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { COULD_AT, LIKELY_AT, LIVING_AT, findMatches } from '../src'

const A: TreeId = seededIds(1).next('tree')
const B: TreeId = seededIds(2).next('tree')
const NOW = new Date('2026-12-01T00:00:00Z')

const trees = (seedA: number, seedB: number) => [
  { treeId: A, state: syntheticTree({ persons: 80, seed: seedA }).state },
  { treeId: B, state: syntheticTree({ persons: 80, seed: seedB }).state },
]

const seeds = fc.tuple(fc.integer({ min: 1, max: 40 }), fc.integer({ min: 41, max: 80 }))

describe('matching properties', () => {
  test('a pair is the same however the trees are ordered', () => {
    fc.assert(
      fc.property(seeds, ([x, y]) => {
        const forward = findMatches({ trees: trees(x, y), now: NOW })
        const [a, b] = trees(x, y)
        const backward = findMatches({ trees: [b!, a!], now: NOW })
        const key = (m: { a: never; b: never; score: number }) => `${pairKey(m.a, m.b)}=${m.score}`
        expect(new Set(backward.map(key as never))).toEqual(new Set(forward.map(key as never)))
      }),
      { numRuns: 25 },
    )
  })

  test('only pairs across trees, never placeholders, never known different sexes', () => {
    fc.assert(
      fc.property(seeds, ([x, y]) => {
        const input = trees(x, y)
        const state = new Map(input.map((t) => [t.treeId, t.state]))
        for (const m of findMatches({ trees: input, now: NOW })) {
          expect(m.a.treeId).not.toBe(m.b.treeId)
          const pa = state.get(m.a.treeId)!.persons[m.a.personId]!
          const pb = state.get(m.b.treeId)!.persons[m.b.personId]!
          expect(pa.isPlaceholder || pb.isPlaceholder).toBe(false)
          if (pa.sex !== 'unknown' && pb.sex !== 'unknown') expect(pa.sex).toBe(pb.sex)
        }
      }),
      { numRuns: 25 },
    )
  })

  test('scores sit in their bands, best first, and the living clear the higher line', () => {
    fc.assert(
      fc.property(seeds, ([x, y]) => {
        const matches = findMatches({ trees: trees(x, y), now: NOW })
        for (const m of matches) {
          expect(m.score).toBeGreaterThanOrEqual(COULD_AT)
          expect(m.band).toBe(m.score >= LIKELY_AT ? 'likely' : 'could')
          expect(m.explanation.length).toBeLessThanOrEqual(4)
        }
        const scores = matches.map((m) => m.score)
        expect(scores).toEqual([...scores].sort((p, q) => q - p))
        expect(LIVING_AT).toBeGreaterThan(COULD_AT)
      }),
      { numRuns: 25 },
    )
  })

  test('a "not the same" decision removes exactly that pair; links remove theirs', () => {
    fc.assert(
      fc.property(seeds, ([x, y]) => {
        const input = trees(x, y)
        const all = findMatches({ trees: input, now: NOW })
        fc.pre(all.length > 0)
        const first = all[0]!
        const without = findMatches({
          trees: input,
          now: NOW,
          notSame: new Set([pairKey(first.a, first.b)]),
        })
        expect(without.map((m) => pairKey(m.a, m.b))).not.toContain(pairKey(first.a, first.b))
        expect(without.length).toBe(all.length - 1)
        const linked = findMatches({ trees: input, now: NOW, links: [[first.a, first.b]] })
        expect(linked.map((m) => pairKey(m.a, m.b))).not.toContain(pairKey(first.a, first.b))
      }),
      { numRuns: 15 },
    )
  })

  test('running again gives the same answer', () => {
    fc.assert(
      fc.property(seeds, ([x, y]) => {
        const input = trees(x, y)
        expect(findMatches({ trees: input, now: NOW })).toEqual(
          findMatches({ trees: input, now: NOW }),
        )
      }),
      { numRuns: 10 },
    )
  })
})
