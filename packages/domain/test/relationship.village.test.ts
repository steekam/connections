import { expect, test } from 'vitest'
import { checkCouple, findRelationships, indexTree } from '../src/index'
import { villageTree } from '../src/fixtures'

test('a query on an intermarried tree of 1,000 people takes under 100 ms', () => {
  const { state, villages } = villageTree()
  const index = indexTree(state)
  const first = villages[0]!
  const youngest = first[first.length - 1]!
  const pairs = [
    [youngest[0]!, youngest[2]!],
    [youngest[1]!, youngest[17]!],
    [youngest[0]!, first[0]![0]!],
    [youngest[0]!, villages[1]![11]![0]!],
    [youngest[3]!, first[6]![5]!],
  ] as const
  expect(Object.keys(state.persons)).toHaveLength(1000)

  const timings = pairs.map(([a, b]) => {
    let find = Infinity
    let couple = Infinity
    // Best of seven: other test files run alongside.
    for (let run = 0; run < 7; run++) {
      let t = performance.now()
      findRelationships(index, a, b)
      find = Math.min(find, performance.now() - t)
      t = performance.now()
      checkCouple(index, a, b)
      couple = Math.min(couple, performance.now() - t)
    }
    const report = findRelationships(index, a, b)
    expect(report.r).toBeGreaterThanOrEqual(0)
    expect(report.r).toBeLessThanOrEqual(1)
    return { find, couple, r: report.r.toFixed(4), kinds: report.relationships.length }
  })
  console.info('village finder (ms)', JSON.stringify(timings))
  for (const { find, couple } of timings) {
    expect(find).toBeLessThan(100)
    expect(couple).toBeLessThan(100)
  }
}, 30_000)
