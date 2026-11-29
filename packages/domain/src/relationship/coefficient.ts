import type { PersonId } from '../ids'
import { compareIds, MAX_GENERATIONS, type BloodSearch, type ParentEdge } from './blood'

/**
 * The coefficient of relationship of two different people, without listing their paths: twice
 * the kinship coefficient, found by recursion over pairs of ancestors. A person's kinship with
 * themself is taken as 1/2 (no inbreeding term), which makes the result equal the sum of
 * (1/2)^steps over every pair of paths that meet only at a common ancestor. The work grows with
 * the square of the number of ancestors, however many paths join them.
 *
 * Returns undefined when someone is recorded as their own ancestor: only the paths themselves
 * can answer then.
 */
export const coefficient = (
  search: BloodSearch,
  a: PersonId,
  b: PersonId,
  maxGenerations = MAX_GENERATIONS,
): number | undefined => {
  // Everyone within reach of either person, with the parent edges that stay within reach.
  const edges = new Map<PersonId, ParentEdge[]>()
  for (const start of [a, b]) {
    const seen = new Set([start])
    let row = [start]
    for (let generation = 0; generation < maxGenerations && row.length > 0; generation++) {
      const above: PersonId[] = []
      for (const id of row) {
        const parents = search.parentEdges(id)
        edges.set(id, parents)
        for (const { parentId } of parents) {
          if (seen.has(parentId)) continue
          seen.add(parentId)
          above.push(parentId)
        }
      }
      row = above
    }
  }

  // A person's rank is above every ancestor's, so the higher of a pair is never an ancestor of
  // the lower and is the one to expand.
  const rank = new Map<PersonId, number>()
  const visiting = new Set<PersonId>()
  let cyclic = false
  const rankOf = (id: PersonId): number => {
    const known = rank.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) {
      cyclic = true
      return 0
    }
    visiting.add(id)
    const value = (edges.get(id) ?? []).reduce((max, e) => Math.max(max, rankOf(e.parentId) + 1), 0)
    visiting.delete(id)
    rank.set(id, value)
    return value
  }
  for (const id of edges.keys()) rankOf(id)
  if (cyclic) return undefined

  const memo = new Map<string, number>()
  const kinship = (x: PersonId, y: PersonId): number => {
    if (x === y) return 0.5
    const [rx, ry] = [rankOf(x), rankOf(y)]
    const [young, old] = rx > ry || (rx === ry && compareIds(x, y) > 0) ? [x, y] : [y, x]
    const key = `${young}|${old}`
    const known = memo.get(key)
    if (known !== undefined) return known
    let value = 0
    for (const edge of edges.get(young) ?? []) {
      if (edge.weight > 0) value += edge.weight * kinship(edge.parentId, old)
    }
    memo.set(key, value)
    return value
  }

  return 2 * kinship(a, b)
}
