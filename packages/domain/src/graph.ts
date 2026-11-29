import type { PersonId, UnionId } from './ids'
import type { ParentLink, Person, Union } from './records'
import { DESCENT_TYPES, type TreeIndex } from './tree'

export interface ParentEntry {
  parent: Person
  link: ParentLink
}

export interface ChildEntry {
  child: Person
  link: ParentLink
}

export interface PartnerEntry {
  partner: Person
  union: Union
  /** This person's rank for the partner ("first wife" = 1), if recorded. */
  rank?: number
}

export const otherPartner = (union: Union, id: PersonId): PersonId =>
  union.partnerA === id ? union.partnerB : union.partnerA

const rankFor = (union: Union, id: PersonId): number | undefined =>
  union.partnerA === id ? union.rankForA : union.rankForB

export const parentsOf = (index: TreeIndex, id: PersonId): ParentEntry[] =>
  index.linksOfChild(id).flatMap((link) => {
    const parent = index.person(link.parentId)
    return parent ? [{ parent, link }] : []
  })

export const childrenOf = (index: TreeIndex, id: PersonId): ChildEntry[] =>
  index.linksOfParent(id).flatMap((link) => {
    const child = index.person(link.childId)
    return child ? [{ child, link }] : []
  })

/** Partners in rank order (unranked last, then by union start as stored). */
export const partnersOf = (index: TreeIndex, id: PersonId): PartnerEntry[] => {
  const entries = index.unionsOf(id).flatMap((union): PartnerEntry[] => {
    const partner = index.person(otherPartner(union, id))
    if (!partner) return []
    const rank = rankFor(union, id)
    return [rank === undefined ? { partner, union } : { partner, union, rank }]
  })
  return entries.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
}

/** Parents through descent links (biological, adopted, unknown). */
export const descentParentIds = (index: TreeIndex, id: PersonId): PersonId[] => [
  ...new Set(
    index
      .linksOfChild(id)
      .filter((l) => DESCENT_TYPES.has(l.type))
      .map((l) => l.parentId),
  ),
]

export type SiblingKind = 'full' | 'half' | 'maybe-half' | 'step'

export interface SiblingEntry {
  sibling: Person
  kind: SiblingKind
  /** Parents both share (empty for step-siblings). */
  sharedParents: PersonId[]
}

/**
 * Siblings of a person. Full: two shared parents. Half: one shared parent and a different,
 * known other parent on each side. Maybe-half: one shared parent but an other parent is not
 * recorded, so the app must not claim "half". Step: no shared parent, but a parent of one is
 * the partner of a parent of the other, or a step link joins them.
 */
export const siblingsOf = (index: TreeIndex, id: PersonId): SiblingEntry[] => {
  const myParents = descentParentIds(index, id)
  const result = new Map<PersonId, SiblingEntry>()
  for (const parentId of myParents) {
    for (const link of index.linksOfParent(parentId)) {
      if (!DESCENT_TYPES.has(link.type) || link.childId === id || result.has(link.childId)) continue
      const sibling = index.person(link.childId)
      if (!sibling) continue
      const theirParents = descentParentIds(index, sibling.id)
      const shared = myParents.filter((p) => theirParents.includes(p))
      let kind: SiblingKind
      if (shared.length >= 2) kind = 'full'
      else if (myParents.length >= 2 && theirParents.length >= 2) kind = 'half'
      else kind = 'maybe-half'
      result.set(sibling.id, { sibling, kind, sharedParents: shared })
    }
  }
  const addStep = (siblingId: PersonId): void => {
    if (siblingId === id || result.has(siblingId)) return
    const sibling = index.person(siblingId)
    if (sibling) result.set(siblingId, { sibling, kind: 'step', sharedParents: [] })
  }
  for (const parentId of myParents) {
    for (const union of index.unionsOf(parentId)) {
      for (const { child, link } of childrenOf(index, otherPartner(union, parentId))) {
        if (DESCENT_TYPES.has(link.type)) addStep(child.id)
      }
    }
  }
  for (const link of index.linksOfChild(id)) {
    if (link.type !== 'step') continue
    for (const child of childrenOf(index, link.parentId)) {
      if (DESCENT_TYPES.has(child.link.type)) addStep(child.child.id)
    }
  }
  for (const parentId of myParents) {
    for (const child of childrenOf(index, parentId)) {
      if (child.link.type === 'step') addStep(child.child.id)
    }
  }
  return [...result.values()]
}

export interface Household {
  /** The union the children belong to, when recorded. */
  unionId?: UnionId
  /** The children's other parent, when there is exactly one. */
  otherParent?: Person
  children: ChildEntry[]
}

/**
 * Groups a person's children by their other parent: "Children (with Wambui)",
 * "Children (with Wairimu)". The other parent comes from the link's union, else from the child's
 * single other descent parent. Children with neither form their own group.
 */
export const householdsOf = (index: TreeIndex, id: PersonId): Household[] => {
  const groups = new Map<PersonId | undefined, Household>()
  for (const entry of childrenOf(index, id)) {
    const others = parentsOf(index, entry.child.id).filter(
      (p) => p.parent.id !== id && DESCENT_TYPES.has(p.link.type),
    )
    const union = entry.link.unionId ? index.union(entry.link.unionId) : undefined
    const partner = union
      ? index.person(otherPartner(union, id))
      : others.length === 1
        ? others[0]?.parent
        : undefined
    let group = groups.get(partner?.id)
    if (!group) {
      group = partner ? { otherParent: partner, children: [] } : { children: [] }
      groups.set(partner?.id, group)
    }
    if (union) group.unionId ??= union.id
    group.children.push(entry)
  }
  return [...groups.values()]
}

/** True when `candidate` is `id` or reachable upward from `id` over descent links. */
export const isAncestorOrSelf = (index: TreeIndex, id: PersonId, candidate: PersonId): boolean => {
  const seen = new Set<PersonId>()
  const stack = [id]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined || seen.has(current)) continue
    if (current === candidate) return true
    seen.add(current)
    for (const parentId of descentParentIds(index, current)) stack.push(parentId)
  }
  return false
}

/** Adding parent → child would make the child their own ancestor. */
export const wouldCreateCycle = (
  index: TreeIndex,
  childId: PersonId,
  parentId: PersonId,
): boolean => isAncestorOrSelf(index, parentId, childId)
