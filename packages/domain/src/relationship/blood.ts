import type { PersonId, UnionId } from '../ids'
import type { ParentLink, ParentLinkType } from '../records'
import { DESCENT_TYPES, type TreeIndex } from '../tree'
import type { Halfness, PathStep } from './types'

export const MAX_GENERATIONS = 12
/** Paths kept to each ancestor, shortest first: enough to show; `r` does not depend on them. */
export const MAX_PATHS_PER_ANCESTOR = 8
export const MAX_LISTED_PER_TYPE = 100

/** One descent parent of a child, however many links join them. */
export interface ParentEdge {
  parentId: PersonId
  type: ParentLinkType
  /** Share of the child's genes from this parent: 1/2, less when the data names too many. */
  weight: number
  unionId?: UnionId
}

interface UpPath {
  /** From the start person up to the ancestor. */
  nodes: PersonId[]
  edges: ParentEdge[]
  weight: number
  adopted: boolean
  unconfirmed: boolean
  /** The nodes below the ancestor, joined: computed once per path. */
  key: string
}

interface Ancestry {
  paths: Map<PersonId, UpPath[]>
  generations: number
}

export const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const LINK_PRIORITY: Partial<Record<ParentLinkType, number>> = {
  biological: 0,
  adopted: 1,
  unknown: 2,
}

export interface BloodRoute {
  ancestors: PersonId[]
  path: PathStep[]
}

/** One distinct blood relationship: an ancestor or an ancestral couple and the way down. */
export interface BloodTie {
  up: number
  down: number
  halfness: Halfness
  adopted: boolean
  unconfirmed: boolean
  r: number
  route: BloodRoute
}

/** Per-query blood search with memoised parents and ancestors. */
export const bloodSearch = (
  index: TreeIndex,
  maxGenerations = MAX_GENERATIONS,
  maxPaths = MAX_PATHS_PER_ANCESTOR,
) => {
  const edgeCache = new Map<PersonId, ParentEdge[]>()
  const ancestryCache = new Map<PersonId, Ancestry>()
  const tieCache = new Map<string, BloodTie[]>()
  const conflicts = new Set<PersonId>()
  const state = { truncated: false }

  const parentEdges = (child: PersonId): ParentEdge[] => {
    const cached = edgeCache.get(child)
    if (cached) return cached
    const best = new Map<PersonId, ParentLink>()
    for (const link of index.linksOfChild(child)) {
      if (!DESCENT_TYPES.has(link.type) || link.parentId === child) continue
      const current = best.get(link.parentId)
      if (!current || (LINK_PRIORITY[link.type] ?? 3) < (LINK_PRIORITY[current.type] ?? 3)) {
        best.set(link.parentId, link)
      }
    }
    const links = [...best.values()].sort((a, b) => compareIds(a.parentId, b.parentId))
    const born = links.filter((l) => l.type === 'biological').length
    const unsure = links.filter((l) => l.type === 'unknown').length
    if (born > 2) conflicts.add(child)
    // A child's two genetic shares go to birth parents first, then to unconfirmed ones.
    const weightOf = (type: ParentLinkType): number => {
      if (type === 'biological') return born > 2 ? 1 / born : 0.5
      if (type === 'unknown') return Math.min(0.5, Math.max(0, 2 - born) / 2 / unsure)
      return 0
    }
    const edges = links.map((link): ParentEdge => ({
      parentId: link.parentId,
      type: link.type,
      weight: weightOf(link.type),
      ...(link.unionId ? { unionId: link.unionId } : {}),
    }))
    edgeCache.set(child, edges)
    return edges
  }

  /** Every upward path from a person, shortest first, so the caps drop the most distant. */
  const ancestry = (start: PersonId): Ancestry => {
    const cached = ancestryCache.get(start)
    if (cached) return cached
    const paths = new Map<PersonId, UpPath[]>()
    let generations = 0
    const queue: UpPath[] = [
      { nodes: [start], edges: [], weight: 1, adopted: false, unconfirmed: false, key: '' },
    ]
    for (let next = 0; next < queue.length; next++) {
      const path = queue[next]!
      const top = path.nodes[path.nodes.length - 1]!
      const list = paths.get(top)
      if (!list) paths.set(top, [path])
      else if (list.length < maxPaths) list.push(path)
      else {
        state.truncated = true
        continue
      }
      generations = Math.max(generations, path.edges.length)
      const edges = parentEdges(top)
      if (path.edges.length >= maxGenerations) {
        if (edges.length > 0) state.truncated = true
        continue
      }
      for (const edge of edges) {
        if (path.nodes.includes(edge.parentId)) continue
        queue.push({
          nodes: [...path.nodes, edge.parentId],
          edges: [...path.edges, edge],
          weight: path.weight * edge.weight,
          adopted: path.adopted || edge.type === 'adopted',
          unconfirmed: path.unconfirmed || edge.type === 'unknown',
          key: `${path.key}${top},`,
        })
      }
    }
    const result = { paths, generations }
    ancestryCache.set(start, result)
    return result
  }

  /** Placeholders come last so paths show a named ancestor when there is one. */
  const apexRank = (id: PersonId): string => {
    const person = index.person(id)
    const sex = person?.sex === 'male' ? 0 : person?.sex === 'female' ? 1 : 2
    return `${person?.isPlaceholder ? 1 : 0}${sex}${id}`
  }

  const otherParentsHalfness = (
    pa: UpPath,
    pb: UpPath,
    apex: PersonId,
  ): Exclude<Halfness, 'n/a'> => {
    const adoptive = [pa, pb].some((p) => p.edges[p.edges.length - 1]?.type === 'adopted')
    const others = (path: UpPath): PersonId[] =>
      parentEdges(path.nodes[path.nodes.length - 2]!)
        .filter((e) => e.parentId !== apex && (adoptive || e.type !== 'adopted'))
        .map((e) => e.parentId)
    const mine = others(pa)
    const theirs = others(pb)
    if (mine.length === 0 || theirs.length === 0) return 'unknown'
    return mine.some((id) => theirs.includes(id)) ? 'unknown' : 'half'
  }

  const toRoute = (apexes: PersonId[], pa: UpPath, pb: UpPath): BloodRoute => {
    const path: PathStep[] = [{ personId: pa.nodes[0]! }]
    pa.edges.forEach((edge) => {
      path.push({ personId: edge.parentId, step: 'parent', linkType: edge.type })
    })
    for (let i = pb.edges.length - 1; i >= 0; i--) {
      path.push({ personId: pb.nodes[i]!, step: 'child', linkType: pb.edges[i]!.type })
    }
    return { ancestors: apexes, path }
  }

  /** Whether the path passes through any of these people before it reaches its ancestor. */
  const meets = (path: UpPath, people: Set<PersonId>): boolean => {
    for (let i = 0; i < path.edges.length; i++) if (people.has(path.nodes[i]!)) return true
    return false
  }

  /** All blood relationships of B to A, one per ancestor or couple and way down. */
  const ties = (a: PersonId, b: PersonId): BloodTie[] => {
    const cacheKey = `${a}|${b}`
    const cached = tieCache.get(cacheKey)
    if (cached) return cached
    const upA = ancestry(a).paths
    const upB = ancestry(b).paths
    // Two paths to an ancestor count when they meet only there. This drops the ancestors above
    // the closest one and keeps separate routes such as double cousins.
    const groups = new Map<string, { apex: PersonId; pa: UpPath; pb: UpPath }[]>()
    for (const [apex, pathsA] of upA) {
      const pathsB = upB.get(apex)
      if (!pathsB) continue
      for (const pa of pathsA) {
        const below = new Set(pa.nodes)
        below.delete(apex)
        for (const pb of pathsB) {
          if (meets(pb, below)) continue
          // Paths identical below the apex lead to two parents of the same two people: a couple.
          const lineal = pa.edges.length === 0 || pb.edges.length === 0
          const key = lineal ? `${pa.key}|${pb.key}|${apex}` : `${pa.key}|${pb.key}`
          const group = groups.get(key)
          if (group) group.push({ apex, pa, pb })
          else groups.set(key, [{ apex, pa, pb }])
        }
      }
    }
    const result = [...groups.values()].map((group): BloodTie => {
      const isAdopted = (m: (typeof group)[number]) => m.pa.adopted || m.pb.adopted
      group.sort(
        (x, y) =>
          Number(isAdopted(x)) - Number(isAdopted(y)) ||
          compareIds(apexRank(x.apex), apexRank(y.apex)),
      )
      const first = group[0]!
      const up = first.pa.edges.length
      const down = first.pb.edges.length
      return {
        up,
        down,
        halfness:
          up === 0 || down === 0
            ? 'n/a'
            : group.length > 1
              ? 'full'
              : otherParentsHalfness(first.pa, first.pb, first.apex),
        adopted: group.every(isAdopted),
        unconfirmed: group.some((m) => m.pa.unconfirmed || m.pb.unconfirmed),
        r: group.reduce((sum, m) => sum + m.pa.weight * m.pb.weight, 0),
        route: toRoute(
          group.map((m) => m.apex).sort((x, y) => compareIds(apexRank(x), apexRank(y))),
          first.pa,
          first.pb,
        ),
      }
    })
    const order = (t: BloodTie) =>
      `${t.route.ancestors.join()}|${t.route.path.map((s) => s.personId)}`
    result.sort(
      (x, y) =>
        x.up + x.down - (y.up + y.down) ||
        Number(x.adopted) - Number(y.adopted) ||
        y.r - x.r ||
        compareIds(order(x), order(y)),
    )
    tieCache.set(cacheKey, result)
    return result
  }

  return { parentEdges, ancestry, ties, conflicts, state }
}

export type BloodSearch = ReturnType<typeof bloodSearch>
