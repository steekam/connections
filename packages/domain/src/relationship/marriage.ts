import { certainlyBefore, toInterval, type DateInterval } from '../dates'
import { otherPartner } from '../graph'
import type { PersonId } from '../ids'
import { birthDate, deathDate } from '../person'
import type { ParentLinkType, Union, UnionKind } from '../records'
import type { TreeIndex } from '../tree'
import { compareIds, type BloodSearch, type BloodTie } from './blood'
import type { Bond, Kinship, PathStep, Route } from './types'

/** A relationship that does not come from shared ancestors. */
export interface Tie {
  kin: Kinship
  route: Route
}

const kinship = (
  type: Kinship['type'],
  up = 0,
  down = 0,
  extra: Partial<Kinship> = {},
): Kinship => ({
  type,
  up,
  down,
  halfness: 'n/a',
  adopted: false,
  unconfirmed: false,
  former: false,
  ...extra,
})

const BOND_OF: Record<UnionKind, Bond> = {
  'marriage-civil': 'marriage',
  'marriage-religious': 'marriage',
  'marriage-customary': 'marriage',
  unknown: 'unknown',
  cohabitation: 'cohabitation',
  engagement: 'engagement',
}

const BOND_ORDER: Bond[] = ['marriage', 'unknown', 'cohabitation', 'engagement']

const isOver = (union: Union): boolean => union.status === 'divorced' || union.status === 'annulled'

const unionsBetween = (index: TreeIndex, a: PersonId, b: PersonId): Union[] =>
  a === b ? [] : index.unionsOf(a).filter((u) => otherPartner(u, a) === b)

/** The union that best describes a couple: a current one over an ended one, marriage first. */
const bestUnion = (index: TreeIndex, a: PersonId, b: PersonId) => {
  const unions = unionsBetween(index, a, b).sort(
    (x, y) =>
      Number(isOver(x)) - Number(isOver(y)) ||
      BOND_ORDER.indexOf(BOND_OF[x.kind]) - BOND_ORDER.indexOf(BOND_OF[y.kind]) ||
      compareIds(x.id, y.id),
  )
  const union = unions[0]
  return union && { union, bond: BOND_OF[union.kind], former: isOver(union) }
}

const partnerIds = (index: TreeIndex, id: PersonId): PersonId[] =>
  [...new Set(index.unionsOf(id).map((u) => otherPartner(u, id)))]
    .filter((p) => p !== id && index.person(p))
    .sort(compareIds)

const parentIdsByType = (index: TreeIndex, id: PersonId): Map<PersonId, ParentLinkType[]> => {
  const out = new Map<PersonId, ParentLinkType[]>()
  for (const link of index.linksOfChild(id)) {
    if (link.parentId === id) continue
    out.set(link.parentId, [...(out.get(link.parentId) ?? []), link.type])
  }
  return new Map([...out].sort(([x], [y]) => compareIds(x, y)))
}

const partnerStep = (personId: PersonId, union: Union): PathStep => ({
  personId,
  step: 'partner',
  unionId: union.id,
})

const parentStep = (personId: PersonId, linkType: ParentLinkType): PathStep => ({
  personId,
  step: 'parent',
  linkType,
})

const childStep = (personId: PersonId, linkType: ParentLinkType): PathStep => ({
  personId,
  step: 'child',
  linkType,
})

const route = (from: PersonId, ...steps: PathStep[]): Route => ({
  ancestors: [],
  path: [{ personId: from }, ...steps],
})

/** The span a union certainly had, from its own dates and its partners' deaths. */
const unionSpan = (index: TreeIndex, union: Union) => {
  const settings = index.state.meta.settings
  const start = union.start && toInterval(union.start, settings)
  const ends = [
    union.end,
    ...[union.partnerA, union.partnerB].map((id) => {
      const person = index.person(id)
      return person && deathDate(person)
    }),
  ]
    .map((date) => date && toInterval(date, settings))
    .filter((i): i is DateInterval => i !== undefined && !i.openEnd)
  return {
    start: start && !start.openStart ? start : undefined,
    end: ends.sort((a, b) => a.latest - b.latest)[0],
  }
}

const neverOverlapped = (index: TreeIndex, first: Union, second: Union): boolean => {
  const a = unionSpan(index, first)
  const b = unionSpan(index, second)
  return (
    (a.end !== undefined && b.start !== undefined && certainlyBefore(a.end, b.start)) ||
    (b.end !== undefined && a.start !== undefined && certainlyBefore(b.end, a.start))
  )
}

/** The couple had parted, or one had died, before the child was born: no step relationship. */
const endedBeforeBirth = (index: TreeIndex, a: PersonId, b: PersonId, child: PersonId) => {
  const person = index.person(child)
  const date = person && birthDate(person)
  const birth = date && toInterval(date, index.state.meta.settings)
  if (!birth || birth.openStart) return false
  return unionsBetween(index, a, b).every((union) => {
    const { end } = unionSpan(index, union)
    return end !== undefined && certainlyBefore(end, birth)
  })
}

const partnerTie = (index: TreeIndex, a: PersonId, b: PersonId): Tie[] => {
  const best = bestUnion(index, a, b)
  if (!best) return []
  return [
    {
      kin: kinship('partner', 0, 0, { bond: best.bond, former: best.former }),
      route: route(a, partnerStep(b, best.union)),
    },
  ]
}

/** Step, foster and guardian links recorded directly between the two. */
const linkTies = (index: TreeIndex, a: PersonId, b: PersonId): Tie[] => {
  const out: Tie[] = []
  for (const type of ['step', 'foster', 'guardian'] as const) {
    if (parentIdsByType(index, a).get(b)?.includes(type)) {
      out.push({ kin: kinship(type, 1, 0), route: route(a, parentStep(b, type)) })
    }
    if (parentIdsByType(index, b).get(a)?.includes(type)) {
      out.push({ kin: kinship(type, 0, 1), route: route(a, childStep(b, type)) })
    }
  }
  return out
}

/**
 * Routes with one marriage at either end: B married to A's relative, or B a relative of A's
 * partner. `blood` holds B's own blood ties to A, so "father's wife" is not reported for A's mother.
 */
const inLawTies = (
  index: TreeIndex,
  search: BloodSearch,
  a: PersonId,
  b: PersonId,
  blood: BloodTie[],
): Tie[] => {
  const out: Tie[] = []
  const seen = new Set<string>()
  const add = (marriage: 'theirs' | 'yours', spouse: PersonId, tie: BloodTie) => {
    const lineal = tie.up === 0 || tie.down === 0
    if (lineal && blood.some((t) => t.up === tie.up && t.down === tie.down)) return
    const end = marriage === 'theirs' ? b : a
    if (tie.route.path.some((s) => s.personId === end)) return
    const best = marriage === 'theirs' ? bestUnion(index, spouse, b) : bestUnion(index, a, spouse)
    if (!best) return
    const isStep =
      marriage === 'theirs'
        ? tie.up === 1 && tie.down === 0 && !endedBeforeBirth(index, spouse, b, a)
        : tie.up === 0 && tie.down === 1 && !endedBeforeBirth(index, a, spouse, b)
    const shape = [marriage, spouse, tie.up, tie.down, tie.halfness, tie.adopted, tie.unconfirmed]
    const key = shape.join()
    if (seen.has(key)) return
    seen.add(key)
    const kin = kinship(isStep ? 'step' : 'in-law', tie.up, tie.down, {
      halfness: isStep ? 'n/a' : tie.halfness,
      adopted: !isStep && tie.adopted,
      unconfirmed: tie.unconfirmed,
      former: best.former,
      bond: best.bond,
      ...(isStep ? {} : { marriage }),
    })
    const path =
      marriage === 'theirs'
        ? [...tie.route.path, partnerStep(b, best.union)]
        : [{ personId: a }, partnerStep(spouse, best.union), ...tie.route.path.slice(1)]
    out.push({ kin, route: { ancestors: tie.route.ancestors, path } })
  }
  for (const spouse of partnerIds(index, b)) {
    if (spouse === a) continue
    for (const tie of search.ties(a, spouse)) add('theirs', spouse, tie)
  }
  for (const spouse of partnerIds(index, a)) {
    if (spouse === b) continue
    for (const tie of search.ties(spouse, b)) add('yours', spouse, tie)
  }
  return out
}

/** Co-wives and co-husbands: both partnered with the same person. */
const coSpouseTies = (index: TreeIndex, a: PersonId, b: PersonId): Tie[] => {
  const theirs = new Set(partnerIds(index, b))
  return partnerIds(index, a).flatMap((shared): Tie[] => {
    if (shared === b || !theirs.has(shared)) return []
    const mine = bestUnion(index, a, shared)
    const other = bestUnion(index, shared, b)
    if (!mine || !other) return []
    const sequential = unionsBetween(index, a, shared).every((u) =>
      unionsBetween(index, b, shared).every((v) => neverOverlapped(index, u, v)),
    )
    const bond = BOND_ORDER.indexOf(mine.bond) > BOND_ORDER.indexOf(other.bond) ? mine : other
    return [
      {
        kin: kinship('co-spouse', 0, 0, {
          bond: bond.bond,
          former: mine.former || other.former,
          sequential,
        }),
        route: route(a, partnerStep(shared, mine.union), partnerStep(b, other.union)),
      },
    ]
  })
}

/** Step-siblings: no shared parent, but their parents are a couple or a step link joins them. */
const stepSiblingTies = (
  index: TreeIndex,
  search: BloodSearch,
  a: PersonId,
  b: PersonId,
): Tie[] => {
  const mine = search.parentEdges(a)
  const theirs = search.parentEdges(b)
  if (mine.some((m) => theirs.some((t) => t.parentId === m.parentId))) return []
  const tie = (former: boolean, bond: Bond | undefined, ...steps: PathStep[]): Tie[] => [
    {
      kin: kinship('step', 1, 1, { former, ...(bond ? { bond } : {}) }),
      route: route(a, ...steps),
    },
  ]
  for (const [parent, types] of parentIdsByType(index, a)) {
    const other = theirs.find((t) => t.parentId === parent)
    if (types.includes('step') && other && parent !== b) {
      return tie(false, undefined, parentStep(parent, 'step'), childStep(b, other.type))
    }
  }
  for (const [parent, types] of parentIdsByType(index, b)) {
    const own = mine.find((m) => m.parentId === parent)
    if (types.includes('step') && own && parent !== a) {
      return tie(false, undefined, parentStep(parent, own.type), childStep(b, 'step'))
    }
  }
  const couples = mine.flatMap((m) =>
    theirs.flatMap((t) => {
      const best = bestUnion(index, m.parentId, t.parentId)
      if (!best || m.parentId === b || t.parentId === a) return []
      const apart = [a, b].some((child) => endedBeforeBirth(index, m.parentId, t.parentId, child))
      return apart ? [] : [{ m, t, best }]
    }),
  )
  // The same pick from either end: current unions, then marriages, then by union id.
  const couple = couples.sort(
    (x, y) =>
      Number(x.best.former) - Number(y.best.former) ||
      BOND_ORDER.indexOf(x.best.bond) - BOND_ORDER.indexOf(y.best.bond) ||
      compareIds(x.best.union.id, y.best.union.id),
  )[0]
  if (!couple) return []
  const { m, t, best } = couple
  return tie(
    best.former,
    best.bond,
    parentStep(m.parentId, m.type),
    partnerStep(t.parentId, best.union),
    childStep(b, t.type),
  )
}

/** Foster siblings: a shared parent where at least one side is fostered. */
const fosterSiblingTies = (
  index: TreeIndex,
  search: BloodSearch,
  a: PersonId,
  b: PersonId,
): Tie[] => {
  const theirs = parentIdsByType(index, b)
  if (
    search.parentEdges(a).some((m) => search.parentEdges(b).some((t) => t.parentId === m.parentId))
  )
    return []
  const raisedAs = (types: ParentLinkType[]): ParentLinkType | undefined =>
    (['biological', 'adopted', 'unknown', 'foster'] as const).find((t) => types.includes(t))
  for (const [parent, types] of parentIdsByType(index, a)) {
    const mine = raisedAs(types)
    const other = raisedAs(theirs.get(parent) ?? [])
    if (parent === b || !mine || !other || (mine !== 'foster' && other !== 'foster')) continue
    return [
      {
        kin: kinship('foster', 1, 1),
        route: route(a, parentStep(parent, mine), childStep(b, other)),
      },
    ]
  }
  return []
}

/** Two people with a child together and no recorded union. */
const coParentTies = (index: TreeIndex, search: BloodSearch, a: PersonId, b: PersonId): Tie[] => {
  if (unionsBetween(index, a, b).length > 0) return []
  const children = [...new Set(index.linksOfParent(a).map((l) => l.childId))].sort(compareIds)
  for (const child of children) {
    const edges = search.parentEdges(child)
    const mine = edges.find((e) => e.parentId === a && e.weight > 0)
    const theirs = edges.find((e) => e.parentId === b && e.weight > 0)
    if (child === a || child === b || !mine || !theirs) continue
    const unconfirmed = mine.type === 'unknown' || theirs.type === 'unknown'
    return [
      {
        kin: kinship('co-parent', 0, 0, { unconfirmed }),
        route: route(a, childStep(child, mine.type), parentStep(b, theirs.type)),
      },
    ]
  }
  return []
}

export const marriageTies = (
  index: TreeIndex,
  search: BloodSearch,
  a: PersonId,
  b: PersonId,
  blood: BloodTie[],
): Tie[] => {
  const all = [
    ...partnerTie(index, a, b),
    ...linkTies(index, a, b),
    ...coSpouseTies(index, a, b),
    ...inLawTies(index, search, a, b, blood),
    ...stepSiblingTies(index, search, a, b),
    ...fosterSiblingTies(index, search, a, b),
    ...coParentTies(index, search, a, b),
  ]
  // A step relationship recorded as a link and implied by a marriage is one relationship.
  const steps = new Set<string>()
  return all.filter(({ kin }) => {
    if (kin.type !== 'step') return true
    const key = `${kin.up},${kin.down}`
    if (steps.has(key)) return false
    steps.add(key)
    return true
  })
}

/** The shortest chain of family and marriage ties, for people with no named relationship. */
export const connection = (index: TreeIndex, a: PersonId, b: PersonId): Tie | undefined => {
  const reached = new Map<PersonId, { from: PersonId; step: PathStep } | undefined>([
    [a, undefined],
  ])
  const queue = [a]
  for (let next = 0; next < queue.length && !reached.has(b); next++) {
    const id = queue[next]!
    const neighbours: PathStep[] = [
      ...index.linksOfChild(id).map((l) => parentStep(l.parentId, l.type)),
      ...index.linksOfParent(id).map((l) => childStep(l.childId, l.type)),
      ...index.unionsOf(id).map((u) => partnerStep(otherPartner(u, id), u)),
    ]
    // Several links can join the same two people; order them so the answer is stable.
    const order = (s: PathStep) => `${s.personId} ${s.step} ${s.linkType ?? s.unionId}`
    neighbours.sort((x, y) => compareIds(order(x), order(y)))
    for (const step of neighbours) {
      if (reached.has(step.personId) || !index.person(step.personId)) continue
      reached.set(step.personId, { from: id, step })
      queue.push(step.personId)
    }
  }
  const path: PathStep[] = []
  for (let hop = reached.get(b); hop; hop = reached.get(hop.from)) path.unshift(hop.step)
  if (path.length === 0) return undefined
  return { kin: kinship('connected'), route: route(a, ...path) }
}
