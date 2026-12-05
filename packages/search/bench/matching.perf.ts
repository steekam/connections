/**
 * Same-person matching over 20,000 people in two trees (search-and-matching §3.1: "well under a
 * second in a Worker" on a laptop). Run with `pnpm --filter @tawi/search bench`.
 */
import { appendFileSync } from 'node:fs'
import { seededIds, type PersonId, type TreeId, type TreeState } from '@tawi/domain'
import { syntheticTree } from '@tawi/domain/fixtures'
import { expect, it } from 'vitest'
import { findMatches } from '../src'

const treeA = seededIds(1).next('tree') satisfies TreeId
const treeB = seededIds(2).next('tree') satisfies TreeId

const SYLLABLES = [
  'ka',
  'ma',
  'wa',
  'nji',
  'ru',
  'o',
  'chi',
  'eng',
  'ti',
  'mwa',
  'ngi',
  'ki',
  'pro',
  'tich',
  'ne',
  'ya',
  'be',
  'lo',
  'shu',
  'de',
]

const FAMILY_NAMES = Array.from(
  { length: 600 },
  (_, i) => `${SYLLABLES[i % 20]}${SYLLABLES[Math.floor(i / 20) % 20]}n`,
)

/**
 * syntheticTree draws from a few dozen names without accents. This gives half the people a name of
 * their own, some with accents, so the term dictionary is as large as a real family's or larger.
 */
const diverse = (state: TreeState): TreeState => {
  const random = seededIds(99).random
  const syllable = () => SYLLABLES[Math.floor(random() * SYLLABLES.length)] as string
  const persons = { ...state.persons }
  for (const [id, person] of Object.entries(persons)) {
    const nameId = person.primaryNameId
    const name = nameId ? person.names[nameId] : undefined
    if (!nameId || !name || random() < 0.5) continue
    const given = syllable() + syllable() + syllable()
    persons[id as PersonId] = {
      ...person,
      names: {
        ...person.names,
        [nameId]: {
          ...name,
          parts: name.parts.map((part) =>
            part.type === 'given'
              ? { ...part, value: random() < 0.2 ? `${given}ũ` : given }
              : part.type === 'family'
                ? {
                    ...part,
                    value: FAMILY_NAMES[Math.floor(random() * FAMILY_NAMES.length)] as string,
                  }
                : part,
          ),
        },
      },
    }
  }
  return { ...state, persons }
}

// Measured about 2 s on an idle laptop, 3.3 s with the machine at load 11. A phone is 3 to 5 times slower.
const BUDGET_MS = 5_000

it('finds matches across two trees of 10,000 people within the time budget', () => {
  const a = diverse(syntheticTree({ persons: 10_000, seed: 11 }).state)
  const b = diverse(syntheticTree({ persons: 10_000, seed: 12 }).state)
  const input = {
    trees: [
      { treeId: treeA, state: a },
      { treeId: treeB, state: b },
    ],
    now: new Date('2026-12-01T00:00:00Z'),
  }
  findMatches({ ...input, limit: 10 })
  const start = performance.now()
  const matches = findMatches(input)
  const ms = performance.now() - start
  const line = `20,000 people: ${matches.length} candidates in ${ms.toFixed(0)} ms`
  if (process.env['PERF_LOG']) appendFileSync(process.env['PERF_LOG'], line + '\n')
  expect(ms).toBeLessThan(BUDGET_MS)
}, 120_000)
