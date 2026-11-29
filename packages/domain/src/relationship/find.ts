import type { PersonId } from '../ids'
import type { Sex } from '../records'
import type { TreeIndex } from '../tree'
import { bloodSearch, compareIds, MAX_LISTED_PER_TYPE, type BloodTie } from './blood'
import { coefficient } from './coefficient'
import { connection, marriageTies, type Tie } from './marriage'
import { englishNamer } from './naming/english'
import type { KinshipNamer, NamingContext } from './naming/namer'
import type {
  FinderOptions,
  KinType,
  Kinship,
  Relationship,
  RelationshipReport,
  Route,
} from './types'

type Unnamed = Omit<Relationship, 'label' | 'distance'>

const TYPE_ORDER: KinType[] = [
  'self',
  'partner',
  'blood',
  'co-spouse',
  'step',
  'foster',
  'guardian',
  'co-parent',
  'in-law',
  'connected',
]

const HALFNESS_ORDER = ['full', 'n/a', 'half', 'unknown']

const bloodKinship = (tie: BloodTie): Kinship => ({
  type: 'blood',
  up: tie.up,
  down: tie.down,
  halfness: tie.halfness,
  adopted: tie.adopted,
  unconfirmed: tie.unconfirmed,
  former: false,
})

/** Merges collateral relationships of the same name through unrelated ancestors ("double"). */
const mergeDoubles = (ties: BloodTie[]): Unnamed[] => {
  const apexKey = (t: BloodTie) => [...t.route.ancestors].sort(compareIds).join()
  const out: (Unnamed & { apexes: Set<PersonId> })[] = []
  const byName = new Map<string, typeof out>()
  for (const tie of [...ties].sort((x, y) => compareIds(apexKey(x), apexKey(y)))) {
    const kin = bloodKinship(tie)
    const key =
      tie.up > 0 && tie.down > 0
        ? [tie.up, tie.down, tie.halfness, tie.adopted, tie.unconfirmed].join()
        : ''
    const named = byName.get(key) ?? []
    const same = key
      ? named.find((o) => !tie.route.ancestors.some((a) => o.apexes.has(a)))
      : undefined
    if (same) {
      same.routes.push(tie.route)
      same.r += tie.r
      tie.route.ancestors.forEach((a) => same.apexes.add(a))
    } else {
      const entry: (typeof out)[number] = {
        kin,
        routes: [tie.route],
        r: tie.r,
        apexes: new Set(tie.route.ancestors),
      }
      out.push(entry)
      named.push(entry)
      byName.set(key, named)
    }
  }
  return out.map(({ kin, routes, r }) => ({ kin, routes, r }))
}

export const namingContext = (
  index: TreeIndex,
  routes: readonly [Route, ...Route[]],
): NamingContext => {
  const { path } = routes[0]
  const sexes = path.map((step): Sex => index.person(step.personId)?.sex ?? 'unknown')
  return { path, sexes, times: routes.length }
}

/** What B is to A in another language than the one the report was made with. */
export const relationshipName = (
  index: TreeIndex,
  relationship: Relationship,
  namer: KinshipNamer = englishNamer,
): string => namer.name(relationship.kin, namingContext(index, relationship.routes))

/** What the two are to each other: "second cousins", "uncle and niece". */
export const pairName = (
  index: TreeIndex,
  relationship: Relationship,
  namer: KinshipNamer = englishNamer,
): string => namer.pair(relationship.kin, namingContext(index, relationship.routes))

const compareRelationships = (x: Relationship, y: Relationship): number => {
  const ids = (rel: Relationship) => rel.routes[0].path.map((s) => s.personId).join()
  return (
    x.distance - y.distance ||
    TYPE_ORDER.indexOf(x.kin.type) - TYPE_ORDER.indexOf(y.kin.type) ||
    Number(x.kin.former) - Number(y.kin.former) ||
    Number(x.kin.adopted) - Number(y.kin.adopted) ||
    Number(x.kin.unconfirmed) - Number(y.kin.unconfirmed) ||
    y.r - x.r ||
    HALFNESS_ORDER.indexOf(x.kin.halfness) - HALFNESS_ORDER.indexOf(y.kin.halfness) ||
    compareIds(ids(x), ids(y))
  )
}

/**
 * Every way B is related to A, blood and marriage together, closest first. Pure and
 * synchronous. An unknown or removed person gives an empty report.
 */
export const findRelationships = (
  index: TreeIndex,
  a: PersonId,
  b: PersonId,
  options: FinderOptions = {},
): RelationshipReport => {
  const namer = options.namer ?? englishNamer
  const maxRelationships = options.maxRelationships ?? MAX_LISTED_PER_TYPE
  const search = bloodSearch(index, options.maxGenerations, options.maxPathsPerAncestor)
  const found: Unnamed[] = []
  let r = 0
  let rUpperBound = 0
  const known = index.person(a) !== undefined && index.person(b) !== undefined

  if (known && a === b) {
    const kin: Kinship = {
      type: 'self',
      up: 0,
      down: 0,
      halfness: 'n/a',
      adopted: false,
      unconfirmed: false,
      former: false,
    }
    found.push({ kin, routes: [{ ancestors: [a], path: [{ personId: a }] }], r: 1 })
    r = rUpperBound = 1
  } else if (known) {
    const blood = search.ties(a, b)
    r =
      coefficient(search, a, b, options.maxGenerations) ??
      blood.reduce((sum, tie) => sum + tie.r, 0)
    rUpperBound = r
    for (const tie of blood) if (tie.halfness === 'unknown') rUpperBound += tie.r
    found.push(...mergeDoubles(blood))
    const fromTie = ({ kin, route }: Tie): Unnamed => ({ kin, routes: [route], r: 0 })
    found.push(...marriageTies(index, search, a, b, blood).map(fromTie))
    if (found.length === 0) {
      const chain = connection(index, a, b)
      if (chain) found.push(fromTie(chain))
    }
  }

  const shown = new Map<KinType, number>()
  const relationships = found
    .map((rel): Relationship => ({
      ...rel,
      label: namer.name(rel.kin, namingContext(index, rel.routes)),
      distance: rel.routes[0].path.length - 1,
    }))
    .sort(compareRelationships)
    .filter((rel) => {
      // Intermarried families can yield thousands of blood and in-law routes.
      const count = (shown.get(rel.kin.type) ?? 0) + 1
      shown.set(rel.kin.type, count)
      if (count <= maxRelationships) return true
      search.state.truncated = true
      return false
    })

  return {
    from: a,
    to: b,
    relationships,
    r: Math.min(1, r),
    rUpperBound: Math.min(1, rUpperBound),
    generations: {
      from: known ? search.ancestry(a).generations : 0,
      to: known ? search.ancestry(b).generations : 0,
    },
    truncated: search.state.truncated,
    conflicts: [...search.conflicts].sort(compareIds),
  }
}
