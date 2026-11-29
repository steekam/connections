import { expect, test } from 'vitest'
import { checkCouple, findRelationships, indexTree, seededIds, type PersonId } from '../src/index'
import { syntheticTree } from '../src/fixtures'

test('a query on a 5,000-person tree takes under 50 ms at p95', () => {
  const { state, people } = syntheticTree()
  const started = performance.now()
  const index = indexTree(state)
  const indexMs = performance.now() - started

  const ids = Object.keys(state.persons) as PersonId[]
  const rnd = seededIds(11).random
  const any = () => ids[Math.floor(rnd() * ids.length)]!
  // Random pairs, plus the youngest against the oldest for the deepest searches.
  const pairs: [PersonId, PersonId][] = [
    ...Array.from({ length: 200 }, (): [PersonId, PersonId] => [any(), any()]),
    ...ids.slice(-20).map((id, i): [PersonId, PersonId] => [id, ids[ids.length - 40 - i]!]),
    [ids[ids.length - 1]!, people['root']!],
  ]

  const timings: number[] = []
  const kinds: Record<string, number> = {}
  for (const [a, b] of pairs) {
    // Best of three: other test files run alongside and would otherwise set the figure.
    let best = Infinity
    let kind = 'none'
    for (let run = 0; run < 3; run++) {
      const t = performance.now()
      const report = findRelationships(index, a, b)
      best = Math.min(best, performance.now() - t)
      kind = report.relationships[0]?.kin.type ?? 'none'
    }
    timings.push(best)
    kinds[kind] = (kinds[kind] ?? 0) + 1
  }
  const t = performance.now()
  checkCouple(index, pairs[0]![0], pairs[0]![1])
  const coupleMs = performance.now() - t

  timings.sort((a, b) => a - b)
  const at = (q: number) => timings[Math.floor((timings.length - 1) * q)]!.toFixed(2)
  console.info(
    `finder, ${ids.length} people, ${pairs.length} queries: index ${indexMs.toFixed(1)} ms, ` +
      `median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${at(1)} ms, couple ${coupleMs.toFixed(2)} ms; ` +
      `closest kinds ${JSON.stringify(kinds)}`,
  )
  // p95, not max: one query stalled by a busy machine should not fail the build
  expect(timings[Math.floor((timings.length - 1) * 0.95)]!).toBeLessThan(50)
}, 30_000)
