/**
 * Chooses who is drawn around the person in focus. The whole family is never drawn: only some
 * generations up and down, the partners of everyone shown, brothers and sisters, co-wives with
 * their children, and whatever the person has opened with a "more" button. A branch is narrower:
 * the person's ancestors and descendants, and the partners of the person and their descendants.
 */
import {
  activeUnions,
  birthDate,
  childrenOf,
  otherPartner,
  parentsOf,
  toInterval,
  type ParentLink,
  type ParentLinkType,
  type PersonId,
  type TreeIndex,
  type TreeState,
  type Union,
} from '@tawi/domain'
import type { Tie } from './types'

export type NeighbourhoodOptions = {
  focusId: PersonId
  up: number
  down: number
  /** Only this person's branch. */
  branch?: boolean
  /** People whose hidden relatives were asked for, in the order asked. */
  expanded?: readonly PersonId[]
  /** The most people drawn at once. */
  limit?: number
}

export type FamilyGroup = {
  id: string
  parents: PersonId[]
  union?: Union
  children: { id: PersonId; links: ParentLink[] }[]
}

export type Neighbourhood = {
  /** Everyone shown, with their generation relative to the focus. */
  people: Map<PersonId, number>
  families: FamilyGroup[]
  capped: boolean
}

export const DEFAULT_LIMIT = 300

const parentIds = (index: TreeIndex, id: PersonId): PersonId[] => [
  ...new Set(parentsOf(index, id).map((entry) => entry.parent.id)),
]

const childIds = (index: TreeIndex, id: PersonId): PersonId[] => [
  ...new Set(childrenOf(index, id).map((entry) => entry.child.id)),
]

/** Partners in the family's own order. `activeUnions` reads every union, so ask only if needed. */
export const unionsInOrder = (state: TreeState, index: TreeIndex, id: PersonId): Union[] => {
  const unions = index
    .unionsOf(id)
    .filter((union) => index.person(otherPartner(union, id)) !== undefined)
  return unions.length > 1 ? activeUnions(state, id) : unions
}

export const tieOf = (types: readonly ParentLinkType[]): Tie => {
  if (types.every((type) => type === 'biological')) return 'solid'
  return types.every((type) => type === 'biological' || type === 'unknown') ? 'dotted' : 'dashed'
}

const pairKey = (a: PersonId, b: PersonId): string => (a < b ? `${a}+${b}` : `${b}+${a}`)

/**
 * The families a child belongs to: one per partnership named by their links, one for two birth
 * parents with no partnership recorded, and one for any other parent on their own.
 */
const familiesOfChild = (
  index: TreeIndex,
  childId: PersonId,
): { key: string; parents: PersonId[]; union?: Union; links: ParentLink[] }[] => {
  const found = new Map<string, { parents: PersonId[]; union?: Union; links: ParentLink[] }>()
  const loose: ParentLink[] = []
  const links = parentsOf(index, childId).map((entry) => entry.link)

  const unionOf = (a: PersonId, b: PersonId): Union | undefined =>
    index.unionsOf(a).find((u) => otherPartner(u, a) === b)

  for (const link of links) {
    const union = link.unionId ? index.union(link.unionId) : undefined
    if (!union) {
      loose.push(link)
      continue
    }
    const parents = [union.partnerA, union.partnerB].filter((id) => index.person(id))
    const family = found.get(union.id) ?? { parents, union, links: [] }
    family.links.push(link)
    found.set(union.id, family)
  }

  // Links that name no partnership pair up when exactly two of them are birth or adoptive ties.
  const descent = loose.filter((l) => l.type !== 'step' && l.type !== 'guardian')
  const paired = descent.length === 2 ? descent : []
  if (paired.length === 2) {
    const [a, b] = [paired[0]!.parentId, paired[1]!.parentId]
    const union = unionOf(a, b)
    const key = union?.id ?? pairKey(a, b)
    const family = found.get(key) ?? { parents: [a, b], links: [], ...(union ? { union } : {}) }
    family.links.push(...paired)
    found.set(key, family)
  }

  for (const link of loose) {
    if (paired.includes(link)) continue
    // A parent already in one of the child's families adds their link to it.
    const joins = [...found.values()].find((family) => family.parents.includes(link.parentId))
    if (joins) {
      joins.links.push(link)
      continue
    }
    const family = found.get(link.parentId) ?? { parents: [link.parentId], links: [] }
    family.links.push(link)
    found.set(link.parentId, family)
  }

  return [...found].map(([key, family]) => ({ key, ...family }))
}

export const neighbourhood = (
  state: TreeState,
  index: TreeIndex,
  options: NeighbourhoodOptions,
): Neighbourhood => {
  const { focusId, up, down, branch = false, expanded = [], limit = DEFAULT_LIMIT } = options
  const people = new Map<PersonId, number>()
  let capped = false

  const add = (id: PersonId, gen: number): boolean => {
    if (people.has(id)) return false
    if (people.size >= limit) {
      capped = true
      return false
    }
    people.set(id, gen)
    return true
  }
  const partnerIds = (id: PersonId): PersonId[] =>
    unionsInOrder(state, index, id).map((union) => otherPartner(union, id))
  const addPartners = (id: PersonId): void => {
    for (const partner of partnerIds(id)) add(partner, people.get(id)!)
  }

  add(focusId, 0)
  const blood: PersonId[] = [focusId]
  addPartners(focusId)

  let generation = [focusId]
  for (let level = 1; level <= up; level += 1) {
    generation = generation.flatMap((id) =>
      parentIds(index, id).filter((parent) => add(parent, -level)),
    )
    if (!branch) blood.push(...generation)
  }

  generation = [focusId]
  for (let level = 1; level <= down; level += 1) {
    generation = generation.flatMap((id) =>
      childIds(index, id).filter((child) => add(child, level)),
    )
    blood.push(...generation)
  }

  // Brothers and sisters, whole and half.
  if (up >= 1 && !branch) {
    for (const parent of parentIds(index, focusId)) {
      for (const sibling of childIds(index, parent)) if (add(sibling, 0)) blood.push(sibling)
    }
  }

  for (const id of blood) addPartners(id)

  // A co-wife's household is shown as fully as one's own.
  for (const partner of branch ? [] : partnerIds(focusId)) {
    if (partnerIds(partner).length < 2) continue
    addPartners(partner)
    for (const child of childIds(index, partner)) add(child, people.get(partner)! + 1)
  }

  // What was opened comes last, since it may belong to someone only the rules above brought in.
  for (const id of expanded) {
    const gen = people.get(id)
    if (gen === undefined) continue
    for (const parent of parentIds(index, id)) add(parent, gen - 1)
    addPartners(id)
    for (const child of childIds(index, id)) {
      add(child, gen + 1)
      for (const other of parentIds(index, child)) add(other, gen)
    }
    for (const parent of parentIds(index, id)) addPartners(parent)
  }

  // The other parent of every child shown, married or not.
  const soFar = Array.from(people.keys())
  for (const id of soFar) {
    const gen = people.get(id)!
    if (!parentIds(index, id).some((parent) => people.has(parent))) continue
    for (const parent of parentIds(index, id)) add(parent, gen - 1)
  }

  const families = new Map<string, FamilyGroup>()
  for (const childId of people.keys()) {
    for (const found of familiesOfChild(index, childId)) {
      const parents = found.parents.filter((parent) => people.has(parent))
      if (parents.length === 0) continue
      const key = parents.length === found.parents.length ? found.key : parents[0]!
      const family = families.get(key) ?? {
        id: key,
        parents,
        children: [],
        ...(found.union && parents.length === 2 ? { union: found.union } : {}),
      }
      family.children.push({ id: childId, links: found.links })
      families.set(key, family)
    }
  }
  // Partnerships with no children.
  for (const id of people.keys()) {
    for (const union of index.unionsOf(id)) {
      const { partnerA, partnerB } = union
      if (families.has(union.id) || !people.has(partnerA) || !people.has(partnerB)) continue
      families.set(union.id, { id: union.id, parents: [partnerA, partnerB], union, children: [] })
    }
  }

  const born = (id: PersonId): number => {
    const date = birthDate(state.persons[id]!)
    return (date && toInterval(date, state.meta.settings)?.earliest) ?? Number.MAX_SAFE_INTEGER
  }
  for (const family of families.values()) {
    family.children.sort((a, b) => born(a.id) - born(b.id) || a.id.localeCompare(b.id))
  }

  return { people, families: [...families.values()], capped }
}
